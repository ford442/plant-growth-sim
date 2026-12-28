/**
 * Framing one plant (pure): how far back a camera has to stand to hold a plant's box, and
 * how it gets there without jumping.
 */

/** Air around the plant, as a fraction of the fitted distance, which also covers the easing while growth speeds up. */
export const FIT_MARGIN = 1.2
/** Seconds the camera takes to close most (63 %) of the gap to a new framing. */
export const FIT_TAU = 0.6

/**
 * Distance from the middle of an upright cylinder (`height`, `radius`) at which all of it is
 * in the picture, looking down at it from `elevation` radians above the horizon.
 * Exact for the cylinder: the binding point is on one of its rims.
 */
export function fitDistance(height: number, radius: number, fovDeg: number, aspect: number, elevation: number): number {
  const tanV = Math.tan((fovDeg * Math.PI) / 360)
  const tanH = tanV * aspect
  const c = Math.cos(elevation)
  const s = Math.sin(elevation)
  const h = height / 2
  let d = radius * Math.sqrt(1 / (tanH * tanH) + c * c) + h * Math.abs(s) // a side of the top rim
  for (const y of [-h, h]) {
    for (const w of [-radius, radius]) {
      // w towards the camera, y up: how far off the view axis, and how much nearer than the middle
      d = Math.max(d, Math.abs(y * c - w * s) / tanV + w * c + y * s)
    }
  }
  return d
}

/** Fraction of the remaining gap to close in `dt` seconds, frame-rate independent. */
export function easeFraction(dt: number, tau = FIT_TAU): number {
  return 1 - Math.exp(-Math.max(0, dt) / tau)
}

/**
 * A value that eases after another without trailing behind its growth.
 *
 * Plain easing lags a moving target by `rate × tau`; bamboo at top speed grows some 40 % a
 * second, which put its tip out of the picture for as long as it was growing. So the
 * target's rate is eased too and aimed ahead by, which cancels that lag. A jump (another
 * plant, a day picked on the timeline) counts as at most `maxRate`, so it is eased, not chased.
 */
export class Follower {
  value: number
  private last: number
  private rate = 0

  constructor(start: number) {
    this.value = this.last = start
  }

  /** Go to `target` at once and forget the rate; returns how far `value` moved. */
  jump(target: number): number {
    const move = target - this.value
    this.value = this.last = target
    this.rate = 0
    return move
  }

  /** Follow `target` for `dt` seconds; returns how far `value` moved. */
  step(target: number, dt: number, maxRate: number): number {
    if (dt <= 0) return 0
    const k = easeFraction(dt)
    const seen = Math.min(maxRate, Math.max(-maxRate, (target - this.last) / dt))
    this.last = target
    this.rate += (seen - this.rate) * k
    const move = (target + this.rate * FIT_TAU - this.value) * k
    this.value += move
    return move
  }
}

/** Growth faster than this (fraction of the size a second) is taken for a jump. */
const MAX_GROWTH_RATE = 0.8

/** The eased framing of one plant: where the camera looks and how far back it stands. */
export class Framing {
  /** What the last `step` did: multiply the camera's distance by `zoom`, move it by `pan`. */
  zoom = 1
  readonly pan: [number, number, number] = [0, 0, 0]
  private readonly logDistance: Follower
  private readonly at: [Follower, Follower, Follower]

  constructor(distance: number, x: number, y: number, z: number) {
    this.logDistance = new Follower(Math.log(distance)) // in proportion, so as smooth from 0.3 m as from 6 m
    this.at = [new Follower(x), new Follower(y), new Follower(z)]
  }

  /** {@link step} without the easing, for a visitor who asked for less motion. */
  snap(distance: number, x: number, y: number, z: number): void {
    this.zoom = Math.exp(this.logDistance.jump(Math.log(distance)))
    this.pan[0] = this.at[0].jump(x)
    this.pan[1] = this.at[1].jump(y)
    this.pan[2] = this.at[2].jump(z)
  }

  step(distance: number, x: number, y: number, z: number, dt: number): void {
    this.zoom = Math.exp(this.logDistance.step(Math.log(distance), dt, MAX_GROWTH_RATE))
    const rate = MAX_GROWTH_RATE * distance
    this.pan[0] = this.at[0].step(x, dt, rate)
    this.pan[1] = this.at[1].step(y, dt, rate)
    this.pan[2] = this.at[2].step(z, dt, rate)
  }
}
