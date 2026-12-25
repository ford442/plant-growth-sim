import { clampFrame } from '../simulation/clock'
import { useGemStore } from './gemStore'
import { useModeStore, type SimMode } from './modeStore'
import { useSimStore } from './simStore'

/**
 * The one thing that turns wall-clock time into simulation ticks.
 *
 * It lives outside the R3F `<Canvas>`: a canvas can remount (GPU loss, backend
 * switch) or be absent entirely, and the clock must neither fork nor stop when
 * it does. `startSimClock` is reference-counted, so however many components ask
 * for it (StrictMode mounts twice, a future second canvas) exactly one
 * `requestAnimationFrame` loop runs.
 *
 * Each frame's real `dt` goes to the stores, which clamp it, accumulate it and
 * run fixed steps (`simulation/clock.ts`). Play / pause / speed stay in
 * `timeStore`; a paused sim simply gets steps of zero while the views keep
 * rendering.
 */

/**
 * A per-mode simulation that only runs while its mode is showing. It gets the *clamped* frame
 * (`clampFrame`), because such stores run their own fixed step (`parasite/fixedStep.ts`) sized for
 * a frame of at most MAX_FRAME_SECONDS.
 */
export type ModeTicker = (clampedDtSeconds: number) => void

const modeTickers = new Map<SimMode, ModeTicker>()

/**
 * Give `mode` a ticker. Called by the mode's own (lazily loaded) module when it is evaluated, so
 * this file never imports the mode's stores — importing them statically would put the whole mode's
 * simulation back in the first load. Until the mode's chunk has loaded there is nothing to tick,
 * and no view showing it. Registering again replaces the previous ticker.
 */
export function registerModeTicker(mode: SimMode, ticker: ModeTicker): void {
  modeTickers.set(mode, ticker)
}

/**
 * Advance every simulation by one frame of real time.
 *
 * The plant and gem stores always tick (each on its own constant step, `simStore.tick` /
 * `gemStore.tick`). Any other mode's simulation ticks only while its mode is showing, through the
 * ticker it registered, so an idle agent swarm costs nothing.
 */
export function tickSimulations(dtSeconds: number): void {
  useSimStore.getState().tick(dtSeconds)
  useGemStore.getState().tick(dtSeconds)
  modeTickers.get(useModeStore.getState().mode)?.(clampFrame(dtSeconds))
}

/** Smoothed wall time the simulations take per frame, ms (the `?debug=1` panel reads it). */
export const tickStats = { ms: 0 }

/** The bits of the browser the driver needs, injectable so it can be tested without one. */
export interface ClockEnv {
  requestFrame: (cb: (nowMs: number) => void) => number
  cancelFrame: (handle: number) => void
}

const browserEnv = (): ClockEnv => ({
  requestFrame: (cb) => requestAnimationFrame(cb),
  cancelFrame: (h) => cancelAnimationFrame(h),
})

let users = 0
let handle = 0
let env: ClockEnv | null = null
let lastMs: number | null = null

function frame(nowMs: number): void {
  if (!env) return
  handle = env.requestFrame(frame)
  // the first frame after (re)starting has no predecessor; a backgrounded tab's
  // first frame back has a huge one — `tick` clamps it
  const dt = lastMs === null ? 0 : (nowMs - lastMs) / 1000
  lastMs = nowMs
  const before = performance.now()
  tickSimulations(dt)
  tickStats.ms += (performance.now() - before - tickStats.ms) * 0.1
}

/** Number of components currently holding the clock (for tests / diagnostics). */
export const clockUsers = (): number => users

/** Drop elapsed wall time across a renderer context loss or restoration. */
export function resetClockBaseline(): void {
  lastMs = null
}

/**
 * Start (or join) the shared clock. Returns a function that releases it; the
 * loop stops when the last holder lets go.
 */
export function startSimClock(clockEnv: ClockEnv = browserEnv()): () => void {
  if (users === 0) {
    env = clockEnv
    lastMs = null
    handle = clockEnv.requestFrame(frame)
  }
  users++
  let released = false
  return () => {
    if (released) return
    released = true
    users--
    if (users === 0 && env) {
      env.cancelFrame(handle)
      env = null
      lastMs = null
    }
  }
}
