/**
 * Decorative motion that follows the wall clock rather than the simulation (wind sway, the
 * gem turntable, drifting motes). `still` freezes it at its rest pose, so a screenshot taken
 * through the test hook (`?e2e=1`) is the same every time.
 */
export const motion = { still: false }

export const motionTime = (elapsedSeconds: number): number => (motion.still ? 0 : elapsedSeconds)

/** For motion that accumulates. Also capped, so the first frame after an idle spell does not jump. */
export const motionDelta = (dtSeconds: number): number => (motion.still ? 0 : Math.min(dtSeconds, 0.1))
