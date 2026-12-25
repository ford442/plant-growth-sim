/**
 * Decorative motion that follows the wall clock rather than the simulation (wind sway, the
 * gem turntable, drifting motes), and the eased movement that is only there to look smooth.
 *
 * `still` freezes it at its rest pose, so a screenshot taken through the test hook (`?e2e=1`) is
 * the same every time. `reduced` is the visitor's `prefers-reduced-motion`: the same, plus no
 * camera easing and no sliding chromosomes. The simulation runs either way.
 */
import { wake } from './renderDemand'

const query = typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null

export const motion = { still: false, reduced: query?.matches ?? false }

query?.addEventListener('change', (e) => {
  motion.reduced = e.matches
  wake() // a paused scene has to be drawn again to show it
})

/** Should decoration hold still? */
export const isStill = (): boolean => motion.still || motion.reduced

export const motionTime = (elapsedSeconds: number): number => (isStill() ? 0 : elapsedSeconds)

/** For motion that accumulates. Also capped, so the first frame after an idle spell does not jump. */
export const motionDelta = (dtSeconds: number): number => (isStill() ? 0 : Math.min(dtSeconds, 0.1))
