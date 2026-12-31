/**
 * Moves the plant session into the sim worker, or keeps it on the page where that is not possible.
 *
 *   ?worker=off            run on the page
 *   ?soil=js|wasm|webgpu   name the soil kernel (default: a real GPU if the page runs with
 *                          `?renderer=webgpu`, else wasm if it was built, else js)
 *
 * The session is restored on the page first (`bootSession`), so the first frame is already right;
 * the worker takes it over when it is ready. If it never is, or stops later, the page goes on by
 * itself from the last whole copy it has.
 */
import { decode } from '../persistence/codec'
import { preparePlant } from '../persistence/plantData'
import { parseRendererPreference } from '../rendering/rendererPreference'
import { currentWants, receiveGardenField, setMirrored } from '../stores/simInterest'
import { mirrorUndo, runOf, setLocalSoilEngine, setPlantRemote, useSimStore } from '../stores/simStore'
import { useSimStatusStore } from '../stores/simStatusStore'
import { toastError } from '../stores/toastStore'
import { POPULATION_CAP } from '../simulation/ecosystem/population'
import { frameLength } from './frame'
import { createSharedFrames } from './protocol'
import { SimClient, type WorkerPort } from './simClient'
import type { SoilChoice } from './soilBackend'
import { m } from '../i18n'

/** A worker that has not said a word by now is not going to. */
export const READY_MS = 8000

let client: SimClient | null = null
/** The worker's client while it runs the session, else null. */
export const simWorker = (): SimClient | null => (client?.running ? client : null)

let settle: () => void = () => {}
let started: Promise<void> = Promise.resolve()
/** {@link simWorker}, once it is known whether there is one. */
export const simWorkerReady = (): Promise<SimClient | null> => started.then(simWorker)

export function parseSoilChoice(params: URLSearchParams): SoilChoice {
  const v = params.get('soil')
  return v === 'js' || v === 'wasm' || v === 'webgpu' ? v : 'auto'
}

const defaultWorker = (): WorkerPort => new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module', name: 'sim' })

export function startSimWorker(search: string = window.location.search, create: () => WorkerPort = defaultWorker): void {
  const params = new URLSearchParams(search)
  const soil = parseSoilChoice(params)
  if (params.get('worker') === 'off') return onPage(soil, null)

  // Shared memory needs a cross-origin isolated page, so COOP / COEP response headers. GitHub Pages
  // cannot send them: on the published site this is never taken and every frame is transferred. It is
  // kept for a host that can, and runs only in `simWorker.test.ts` (docs/design/sim-worker.md §3)
  const shared = globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined' ? createSharedFrames(frameLength(POPULATION_CAP)) : null
  useSimStatusStore.setState({ where: 'starting', shared: shared !== null, note: null })
  started = new Promise((resolve) => (settle = resolve))
  let timer: ReturnType<typeof setTimeout> | undefined = undefined
  const fail = (message: string, saved: string | null) => {
    clearTimeout(timer)
    const wasRunning = useSimStatusStore.getState().where === 'worker'
    client = null
    setPlantRemote(null)
    setMirrored(false)
    if (wasRunning) {
      mirrorUndo(null) // it went with the worker
      const back = saved !== null && goBackTo(saved)
      toastError(m.session.workerStopped(message, back))
    }
    onPage(soil, message)
    settle()
  }
  try {
    client = new SimClient(create(), {
      soil,
      gpu: parseRendererPreference(search) === 'webgpu',
      shared,
      current: () => runOf(useSimStore.getState()),
      show: (run) => useSimStore.setState(run),
      wants: currentWants,
      onField: receiveGardenField,
      onUndo: mirrorUndo,
      onReady: (kernel) => {
        clearTimeout(timer)
        setMirrored(true)
        useSimStatusStore.setState({ where: 'worker', soil: kernel })
        settle()
      },
      onSoil: (kernel) => useSimStatusStore.setState({ soil: kernel }),
      onFail: fail,
    })
  } catch (e) {
    return fail(e instanceof Error ? e.message : String(e), null) // no `Worker` here, or a policy against it
  }
  setPlantRemote(client)
  const starting = client
  timer = setTimeout(() => {
    if (starting.running) return
    starting.close()
    fail('it did not start', null)
  }, READY_MS)
}

/** The mirror's soil lags behind, the last autosave is whole. A save that does not read leaves the mirror, which runs too. */
function goBackTo(saved: string): boolean {
  try {
    useSimStore.getState().load(preparePlant(decode(JSON.parse(saved), 'plant')))
    return true
  } catch {
    return false
  }
}

/** The page steps the session itself, with the fastest CPU kernel it can load. */
function onPage(choice: SoilChoice, note: string | null): void {
  useSimStatusStore.setState({ where: 'page', soil: 'js', shared: false, note })
  void import('./soilBackend')
    .then(({ cpuBackend }) => cpuBackend(choice === 'webgpu' ? 'auto' : choice))
    .then((soil) => {
      setLocalSoilEngine(soil.engine)
      useSimStatusStore.setState({ soil: soil.id })
    })
}
