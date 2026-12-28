import { hash01 } from '../../../simulation/LSystem'

/**
 * Falling rain as a function of time (pure, no three.js, no state).
 *
 * Every drop falls down its own column again and again; where it is, and whether it has just
 * splashed, follows from the clock alone. How many of the drops are drawn is the rain rate, so a
 * storm thickens and thins without a drop ever appearing in mid-air out of order.
 *
 * Unit space: a disc of radius 1 on the ground, drops starting `RAIN_HEIGHT` up. The layer
 * scales it to the plant it falls on.
 */
export const MAX_DROPS = 700
export const RAIN_HEIGHT = 1.5
/** Fall speed, unit heights per second, and how long a splash shows. */
const SPEED = 2.6
export const SPLASH_SECONDS = 0.28

export interface Drop {
  x: number
  y: number
  z: number
  /** 0–1 through its splash, or −1: still falling. */
  splash: number
}

/** Drops drawn at `rate` mm/h: a drizzle is a few, and a downpour does not need them all. */
export function dropCount(rate: number): number {
  if (!(rate > 0.01)) return 0
  return Math.round(MAX_DROPS * (1 - Math.exp(-(rate + 0.25) / 3.2)))
}

/** Drop `i` at time `t`; `lean` is how far the wind carries it sideways (along +x) per unit fallen. */
export function dropAt(i: number, t: number, lean: number, out: Drop): Drop {
  // √ of a uniform draw spreads them evenly over the disc
  const r = Math.sqrt(hash01(i * 3 + 1))
  const a = hash01(i * 3 + 2) * 2 * Math.PI
  const speed = SPEED * (0.85 + 0.3 * hash01(i * 3 + 3))
  const fall = RAIN_HEIGHT / speed
  const cycle = fall + SPLASH_SECONDS
  const age = (t + hash01(i * 5 + 4) * cycle) % cycle
  const falling = age < fall
  out.y = falling ? RAIN_HEIGHT - age * speed : 0
  out.x = r * Math.cos(a) - lean * out.y
  out.z = r * Math.sin(a)
  out.splash = falling ? -1 : (age - fall) / SPLASH_SECONDS
  return out
}

/** Seconds the rain on screen takes to come and to go: at time-lapse speed a storm is over in half a second. */
const RISE = 0.12
const FADE = 0.9

/** Move the shown rain rate towards the real one. Frame time, like the wetness of the leaves. */
export function easeRain(shown: number, rate: number, dt: number): number {
  const next = shown + (rate - shown) * (1 - Math.exp(-Math.max(0, dt) / (rate > shown ? RISE : FADE)))
  return next < 0.02 && rate === 0 ? 0 : next
}
