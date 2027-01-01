/**
 * The page's side of the sim worker: a {@link PlantRemote} for `simStore`.
 *
 * `clockDriver` still owns real time. Each animation frame it calls `simStore.tick(dt)`, which
 * comes here: whatever the worker has sent since the last one goes into the store, once, and then
 * the time since the last tick goes out. The answer is drawn one frame later.
 *
 * An input shows at once: it is applied to the mirror here as well as sent, and re-applied on top
 * of every frame that does not contain it yet (`ack`), so nothing flickers back.
 */
import { applyPlantEvent, journalEvent, type PlantEvent, type PlantJournal, type ReplayProgress } from '../simulation/plantSession'
import type { PlantRemote, PlantRun } from '../stores/simStore'
import { readFrame, withSide, type Wants } from './frame'
import type { FrameMessage, FromWorker, SharedFrames, ToWorker } from './protocol'
import type { SoilBackendId } from '../simulation/ecosystem/soilKernel'
import type { GardenField } from '../simulation/ecosystem/overlay'
import type { UndoTop } from '../simulation/undoStack'
import type { SoilChoice } from './soilBackend'

/** The part of `Worker` this uses. */
export interface WorkerPort {
  postMessage(message: ToWorker, transfer?: Transferable[]): void
  onmessage: ((e: MessageEvent<FromWorker>) => void) | null
  onerror: ((e: ErrorEvent) => void) | null
  onmessageerror: ((e: MessageEvent) => void) | null
  terminate(): void
}

export interface SimClientOptions {
  soil: SoilChoice
  gpu: boolean
  shared: SharedFrames | null
  /** The session to hand over when the worker is ready. */
  current: () => PlantRun
  /** Put the mirror in the store. */
  show: (run: PlantRun) => void
  wants: () => Wants
  onField: (field: GardenField) => void
  /** What {@link SimClient.undo} would take back now. */
  onUndo: (top: UndoTop | null) => void
  onReady: (soil: SoilBackendId) => void
  onSoil: (soil: SoilBackendId) => void
  /** The worker is gone. `run` is the last whole session it saved, or null: carry on from the store. */
  onFail: (message: string, savedPlant: string | null) => void
}

interface Request {
  resolve: (m: FromWorker) => void
  reject: (e: Error) => void
  progress?: ((p: ReplayProgress) => void) | undefined
}

export class SimClient implements PlantRemote {
  private state: 'starting' | 'running' | 'closed' = 'starting'
  private epoch = 0
  /** The session as the worker last told it, without the inputs it has not seen. */
  private base: PlantRun | null = null
  private pending: { seq: number; event: PlantEvent }[] = []
  private seq = 0
  /** Undos the worker has not answered, oldest first. */
  private undos: { seq: number; done?: ((step: number) => void) | undefined }[] = []
  /** What the worker would have taken back as of its last frame. */
  private top: UndoTop | null = null
  private inbox: FrameMessage[] = []
  private spent: ArrayBuffer[] = []
  private readonly shared: Float64Array[] | null
  private waiting = false
  private owed = 0
  private asked = ''
  private requests = new Map<number, Request>()
  private nextId = 1
  /** The plant section of the last autosave, for {@link lastSaved} and in case the worker dies. */
  private saved: string | null = null

  constructor(
    private readonly port: WorkerPort,
    private readonly options: SimClientOptions,
  ) {
    const { soil, gpu, shared } = options
    this.shared = shared && shared.map((b) => new Float64Array(b))
    port.onmessage = (e) => this.receive(e.data)
    port.onerror = (e) => this.fail(e.message || 'the worker stopped')
    port.onmessageerror = () => this.fail('a message from the worker could not be read')
    port.postMessage({ type: 'init', soil, gpu, shared })
  }

  /** Is the worker running the session? */
  get running(): boolean {
    return this.state === 'running'
  }

  // --- PlantRemote -----------------------------------------------------------------

  tick(dt: number, speed: number, playing: boolean): void {
    if (this.state !== 'running') return // time starts with the worker, a moment after the page
    this.flush()
    const wants = this.options.wants()
    const key = JSON.stringify(wants)
    const running = playing && speed > 0
    this.owed = running ? this.owed + dt : 0
    if (this.waiting || (!running && key === this.asked)) return
    this.post({ type: 'tick', epoch: this.epoch, dt: this.owed, speed, playing, wants, spent: this.spent }, this.spent)
    this.spent = []
    this.asked = key
    this.owed = 0
    this.waiting = true
  }

  input(event: PlantEvent, stroke: number): boolean {
    if (this.state !== 'running' || !this.base) return false
    const seq = ++this.seq
    this.pending.push({ seq, event })
    this.post({ type: 'input', epoch: this.epoch, seq, event, stroke })
    this.show()
    return true
  }

  /** Only the worker has the session of back then, so this shows when it answers. */
  undo(done?: (step: number) => void): boolean {
    if (this.state !== 'running' || !this.base) return false
    const seq = ++this.seq
    this.undos.push({ seq, done })
    this.post({ type: 'undo', epoch: this.epoch, seq })
    return true
  }

  get undoing(): boolean {
    return this.undos.length > 0
  }

  load(run: PlantRun): void {
    if (this.state !== 'running') return // the hand-over takes what the store holds then
    this.epoch++
    this.base = run
    this.pending = []
    this.undos = []
    this.top = null
    this.saved = null
    this.asked = ''
    this.options.onUndo(null)
    this.post({ type: 'load', epoch: this.epoch, run })
  }

  // --- whole sessions --------------------------------------------------------------

  /** Bring the store's copy fully up to date: every tissue, slice and the soil volume. */
  async pull(): Promise<void> {
    if (this.state !== 'running') return
    const m = await this.request((id) => ({ type: 'pull', id }))
    if (m.type !== 'state' || m.epoch !== this.epoch) return // (another session was loaded meanwhile, whole)
    this.flush()
    this.base = m.run
    this.settle(m.ack)
    this.show()
  }

  /** The plant section of a save, as text, from the session as it is now. Null if another one was loaded meanwhile. */
  async save(): Promise<string | null> {
    const m = await this.request((id) => ({ type: 'save', id }))
    if (m.type !== 'saved' || m.epoch !== this.epoch) return null
    return (this.saved = m.text)
  }

  /** The last {@link save} of the session that is running (for a page that is about to go). */
  get lastSaved(): string | null {
    return this.saved
  }

  /** Re-grow a share link's bed in the worker. */
  async replay(journal: PlantJournal, steps: number, progress?: (p: ReplayProgress) => void, signal?: AbortSignal): Promise<PlantRun> {
    let id = 0
    const cancel = () => this.post({ type: 'cancel', id })
    try {
      const answer = this.request((n) => ({ type: 'replay', id: (id = n), journal, steps }), progress)
      signal?.addEventListener('abort', cancel)
      const m = await answer
      if (m.type !== 'replayed') throw new Error('the worker answered something else')
      return m.run
    } finally {
      signal?.removeEventListener('abort', cancel)
    }
  }

  /** Stop using the worker, without a fuss (tests). */
  close(): void {
    this.state = 'closed'
    this.port.terminate()
    for (const r of this.requests.values()) r.reject(new Error('the worker was stopped'))
    this.requests.clear()
  }

  // --- messages ---------------------------------------------------------------------

  private post(m: ToWorker, transfer?: Transferable[]): void {
    this.port.postMessage(m, transfer)
  }

  private request(make: (id: number) => ToWorker, progress?: Request['progress']): Promise<FromWorker> {
    if (this.state === 'closed') return Promise.reject(new Error('the worker was stopped'))
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.requests.set(id, { resolve, reject, progress })
      this.post(make(id))
    })
  }

  private receive(m: FromWorker): void {
    if (this.state === 'closed') return
    switch (m.type) {
      case 'ready':
        this.state = 'running'
        this.load(this.options.current())
        return this.options.onReady(m.soil)
      case 'soil':
        return this.options.onSoil(m.soil)
      case 'frame':
        if (m.tick) this.waiting = false
        // it waits for the next animation frame: the store changes once a frame, in step with the clock
        this.inbox.push(m)
        return
      case 'progress':
        return this.requests.get(m.id)?.progress?.(m.progress)
      case 'failed':
        return this.fail(m.message)
      default: {
        const r = this.requests.get(m.id)
        this.requests.delete(m.id)
        if (m.type === 'refused') r?.reject(new Error(m.message))
        else r?.resolve(m)
      }
    }
  }

  /** Read every frame that has come in, in order (each holds only what is new), and show the result. */
  private flush(): void {
    if (this.inbox.length === 0) return
    const frames = this.inbox
    this.inbox = []
    let changed = false
    for (const m of frames) {
      const { data, side } = m
      if (m.epoch === this.epoch && this.base) {
        if (side?.field) this.options.onField(side.field)
        const numbers = data === null ? null : data instanceof ArrayBuffer ? new Float64Array(data) : this.shared![data]
        const next = numbers ? readFrame(this.base, numbers, side) : side ? withSide(this.base, side) : this.base
        changed ||= next !== this.base
        this.base = next
        this.settle(m.ack)
        // every input and undo has a frame of its own, so the frame before told what this one took back
        if (this.undos.length > 0 && this.undos[0].seq <= m.ack) {
          const { done } = this.undos.shift()!
          if (this.top) done?.(this.top.step)
        }
        this.top = m.undo
        this.options.onUndo(m.undo)
      }
      if (data instanceof ArrayBuffer) this.spent.push(data)
    }
    if (changed) this.show()
  }

  private settle(ack: number): void {
    if (this.pending.length > 0) this.pending = this.pending.filter((p) => p.seq > ack)
  }

  private show(): void {
    let run = this.base!
    for (const { event } of this.pending) {
      const next = applyPlantEvent(run, event, true)
      if (next !== run) run = { ...next, journal: journalEvent(run.journal, event, run.steps) }
    }
    this.options.show(run)
  }

  private fail(message: string): void {
    if (this.state === 'closed') return
    if (this.state === 'running') this.flush()
    this.close()
    this.options.onFail(message, this.saved)
  }
}
