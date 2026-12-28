import type { LeafReading } from './reading'

/** The leaf on screen this frame: the reading, eased, and how long its flows have run. `LeafView` writes it. */
export interface ShownLeaf {
  current: LeafReading
  /** Seconds of play the dots have been moving for. */
  seconds: number
}

/** Seconds the picture takes to close most of the gap to a new reading. */
const TAU = 0.35

/** Ease every number of `shown` towards `to`; `dt` = 0 goes there at once. */
export function easeReading(shown: LeafReading, to: LeafReading, dt: number): void {
  const k = dt > 0 ? 1 - Math.exp(-dt / TAU) : 1
  for (const key of Object.keys(to) as (keyof LeafReading)[]) {
    if (key === 'midday') shown.midday = to.midday
    else shown[key] += (to[key] - shown[key]) * k
  }
}
