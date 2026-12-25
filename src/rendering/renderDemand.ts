/**
 * When a paused scene may stop rendering.
 *
 * The canvas renders every frame while the shared clock runs, and for {@link SETTLE_MS} after
 * anything woke it (a store change, the camera moving, a pointer over the viewport, a resize),
 * which is time for the views' easing to finish. Then `frameloop` drops to `'demand'` and a
 * paused, untouched scene draws nothing at all. The simulation clock is not involved: it lives
 * outside the Canvas (`SimClock`) and keeps its own loop.
 */
import { create } from 'zustand'

export const SETTLE_MS = 3000

export const useRenderDemand = create<{ awake: boolean }>(() => ({ awake: true }))

let wokeAt = 0
let timer: ReturnType<typeof setTimeout> | null = null

function check(): void {
  const left = wokeAt + SETTLE_MS - Date.now()
  if (left > 0) timer = setTimeout(check, left)
  else {
    timer = null
    useRenderDemand.setState({ awake: false })
  }
}

/** Something on screen may have changed: render for at least {@link SETTLE_MS} from now. */
export function wake(): void {
  wokeAt = Date.now()
  // one timer, re-armed when it fires, so this is cheap enough for every pointer move
  timer ??= setTimeout(check, SETTLE_MS)
  if (!useRenderDemand.getState().awake) useRenderDemand.setState({ awake: true })
}

interface Subscribable {
  subscribe: (listener: () => void) => () => void
}

/**
 * Wake on every change of these stores. A lazy mode calls it for its own from its chunk
 * (`modes/parasite/runtime.ts`), so nothing here imports them. Returns the unsubscribe.
 */
export function wakeOnChange(...stores: Subscribable[]): () => void {
  const off = stores.map((store) => store.subscribe(wake))
  return () => off.forEach((f) => f())
}
