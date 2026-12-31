/**
 * The worker's side: owns the plant session and runs it (see `protocol.ts`).
 *
 * It knows nothing of being in a worker — it is handed messages and a way to post — so the tests
 * run it in the page's own thread behind a fake one. Messages are handled strictly in order, also
 * when one has to wait for a GPU.
 */
import { advanceClock, PLANT_STEP_DAYS } from '../simulation/clock'
import { POPULATION_CAP } from '../simulation/ecosystem/population'
import { applyPlantEvent, journalEvent, replayPlantSteps, STEPS_PER_DAY, stepSession } from '../simulation/plantSession'
import { syncFocus } from '../simulation/plot'
import { detached, isToolEvent, UndoStack } from '../simulation/undoStack'
import { encode } from '../persistence/codec'
import { capturePlant } from '../persistence/plantData'
import type { PlantRun } from '../stores/simStore'
import { frameLength, NO_WANTS, SideTracker, writeFrame, type Wants } from './frame'
import type { FromWorker, Post, ToWorker } from './protocol'
import { cpuBackend, createSoilBackend, type SoilBackend } from './soilBackend'

export interface SimHost {
  /** Resolves when the message has been dealt with (tests wait for it; the worker does not). */
  handle(message: ToWorker): Promise<void>
}

/** Steps re-grown between two progress messages of a replay. */
const REPLAY_CHUNK = STEPS_PER_DAY
/** How old the volume may get here while a GPU steps it, ms: the focused plant's slice is cut from it. */
const SYNC_MS = 250

export function createSimHost(post: Post<FromWorker>, now: () => number = () => performance.now()): SimHost {
  let soil: SoilBackend | null = null
  let shared: Float64Array[] | null = null
  let slot: 0 | 1 = 0
  let run: PlantRun | null = null
  let sides: SideTracker | null = null
  let epoch = 0
  let ack = 0
  let wants: Wants = NO_WANTS
  let syncedAt = -Infinity
  const past = new UndoStack<PlantRun>()
  const pool: ArrayBuffer[] = []
  const cancelled = new Set<number>()

  async function step(from: PlantRun): Promise<PlantRun> {
    const { ecosystem } = from
    if (soil!.before && ecosystem) {
      const id = soil!.id
      await soil!.before({ ...from, ecosystem, plot: syncFocus(from.plot, from.focusId, from) })
      if (soil!.id !== id) post({ type: 'soil', soil: soil!.id })
    }
    return stepSession(from, PLANT_STEP_DAYS, { engine: soil!.engine })
  }

  /** Bring the volume up to date with the backend, if it keeps it elsewhere. */
  async function syncSoil(): Promise<void> {
    const ecosystem = run?.ecosystem
    syncedAt = now()
    if (run && ecosystem) await soil!.sync?.({ ...run, ecosystem })
  }

  async function sendFrame(moved: boolean, tick: boolean): Promise<void> {
    if (!run || !sides) return post({ type: 'frame', undo: past.top, epoch, ack, tick, data: null, side: null })
    if (now() - syncedAt >= SYNC_MS || sides.wantsField(run, wants, now())) await syncSoil()
    const state = run
    const side = sides.next(state, wants, now())
    if (!moved && !side) return post({ type: 'frame', undo: past.top, epoch, ack, tick, data: null, side: null })
    const attached = side?.field ? [side.field.cells.buffer] : []
    if (!moved) return post({ type: 'frame', undo: past.top, epoch, ack, tick, data: null, side }, attached)
    if (shared && tick) {
      slot = slot === 0 ? 1 : 0
      writeFrame(shared[slot], state)
      return post({ type: 'frame', undo: past.top, epoch, ack, tick, data: slot, side }, attached)
    }
    const bytes = frameLength(POPULATION_CAP) * 8
    const buffer = pool.pop() ?? new ArrayBuffer(bytes)
    writeFrame(new Float64Array(buffer), state)
    post({ type: 'frame', undo: past.top, epoch, ack, tick, data: buffer, side }, [buffer, ...attached])
  }

  async function handle(m: ToWorker): Promise<void> {
    switch (m.type) {
      case 'init':
        soil = await createSoilBackend(m.soil, m.gpu)
        shared = m.shared && m.shared.map((b) => new Float64Array(b))
        return post({ type: 'ready', soil: soil.id })
      case 'load':
        ;({ epoch, run } = m)
        ack = 0
        past.clear()
        sides = new SideTracker(run)
        return
      case 'input': {
        if (!run || m.epoch !== epoch) return
        const { event, stroke } = m
        // a pour is made on the soil as it is, and undo goes back to it: a GPU may have a newer one
        if (isToolEvent(event)) await syncSoil()
        const next = applyPlantEvent(run, event)
        if (next !== run) {
          if (isToolEvent(event)) past.push(run, event, stroke)
          // the journal is stamped here, with the step the input really came before
          run = { ...next, journal: journalEvent(run.journal, event, run.steps) }
        }
        ack = m.seq
        return sendFrame(true, false)
      }
      case 'undo':
        if (!run || m.epoch !== epoch) return
        run = past.pop() ?? run
        ack = m.seq
        return sendFrame(true, false)
      case 'tick': {
        for (const b of m.spent) if (pool.length < 3) pool.push(b)
        wants = m.wants
        if (!run || m.epoch !== epoch) return sendFrame(false, true)
        // the clock only counts here: a step may have to be awaited
        const clock = advanceClock(0, (n) => n + 1, run.clockAccumulator, m)
        for (let i = 0; i < clock.steps; i++) run = await step(run)
        const moved = clock.steps > 0
        if (clock.accumulator !== run.clockAccumulator) run = { ...run, clockAccumulator: clock.accumulator }
        return sendFrame(moved, true)
      }
      case 'pull':
        if (!run) return post({ type: 'refused', id: m.id, message: 'no session is loaded' })
        await syncSoil()
        return post({ type: 'state', id: m.id, epoch, ack, run: detached(run) })
      case 'save':
        if (!run) return post({ type: 'refused', id: m.id, message: 'no session is loaded' })
        await syncSoil()
        return post({ type: 'saved', id: m.id, epoch, text: JSON.stringify(encode(capturePlant(run))) })
      case 'replay': {
        // on the CPU, whatever the session runs on: a link must open to the same garden everywhere.
        // It has the wasm heap to itself, or it would write over the session's soil.
        const cpu = await cpuBackend()
        const it = replayPlantSteps(m.journal, m.steps, REPLAY_CHUNK, { engine: cpu.engine })
        for (;;) {
          const r = it.next()
          if (r.done) return post({ type: 'replayed', id: m.id, run: detached({ ...r.value, journal: m.journal, clockAccumulator: 0 }) })
          post({ type: 'progress', id: m.id, progress: r.value })
          await new Promise<void>((resolve) => setTimeout(resolve, 0)) // let a `cancel` in
          if (cancelled.delete(m.id)) return post({ type: 'refused', id: m.id, message: 'replay cancelled' })
        }
      }
      case 'cancel':
        return
    }
  }

  let queue = Promise.resolve()
  return {
    handle(m) {
      if (m.type === 'cancel') cancelled.add(m.id) // at once: the replay it stops is what the queue is waiting for
      queue = queue.then(() => handle(m)).catch((e: unknown) => {
        const message = e instanceof Error ? e.message : String(e)
        if (m.type === 'pull' || m.type === 'save' || m.type === 'replay') post({ type: 'refused', id: m.id, message })
        else post({ type: 'failed', message })
      })
      return queue
    },
  }
}
