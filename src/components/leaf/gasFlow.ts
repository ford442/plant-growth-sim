/**
 * The two gases that share the stomata, as dots in the section (pure): water from the vein to the
 * air chamber, out through the pore and away; carbon dioxide in by the same pore and up to a green
 * cell. A dot is a slot on a fixed round trip, shown while its number is under the flux, so — as in
 * the root and stem flow — *density* is the flux and the speed never changes.
 *
 * Nothing is remembered: a picture is a function of how long the flow has run.
 */
import type { LeafSectionLayout } from './anatomy'

/** Dots at a flux of 1 (`transpirationFlux`), and at full photosynthesis. */
export const WATER_DOTS = 150
export const CARBON_DOTS = 60
/** Slots there are: transpiration can pass 1 on a drying wind. */
export const WATER_SLOTS = 220
/** Seconds from one end of the way to the other. */
const TRIP = 6
/** Share of the water's way it goes as liquid; the rest is vapour. */
export const EVAPORATES = 0.5

export interface Dot {
  x: number
  y: number
  /** 0–1: fades in at the start of its way and out at the end, and where the flux only half fills its slot. */
  fade: number
  vapour: boolean
}

const frac = (x: number) => x - Math.floor(x)
/** Low-discrepancy draws, so any number of slots is spread evenly over the way and the stomata. */
const STRIDE = [0.7548776662466927, 0.5698402909980532, 0.6180339887498949, 0.4142135623730951] as const
const draw = (i: number, k: 0 | 1 | 2 | 3) => frac(0.5 + (i + 1) * STRIDE[k])
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Slot `i` of the water after `seconds` of flow, into `out`; false if it is not in use at this flux. */
export function waterDot(leaf: LeafSectionLayout, i: number, seconds: number, flux: number, out: Dot): boolean {
  const used = Math.min(1, flux * WATER_DOTS - i)
  if (used <= 0 || leaf.stomata.length === 0) return false
  const u = frac(seconds / TRIP + draw(i, 0))
  const pore = leaf.stomata[Math.floor(draw(i, 1) * leaf.stomata.length)]
  const [a, b] = [draw(i, 2) - 0.5, draw(i, 3) - 0.5]
  const chamberX = pore + a * 24
  const chamberY = leaf.skin + 14 + b * 12
  if (u < EVAPORATES) {
    // through the cells' walls, from the vein's wood to the wet wall of the air chamber
    const t = u / EVAPORATES
    out.x = mix(leaf.vein.x + a * leaf.vein.r * 0.6, chamberX, t)
    out.y = mix(leaf.vein.y + leaf.vein.r * 0.25, chamberY, t) + Math.sin(t * Math.PI) * b * 34
  } else {
    const t = (u - EVAPORATES) / (1 - EVAPORATES)
    const through = 0.45 // by here it is in the pore
    if (t < through) {
      out.x = mix(chamberX, pore, t / through)
      out.y = mix(chamberY, leaf.skin * 0.4, t / through)
    } else {
      const o = (t - through) / (1 - through)
      out.x = pore + a * 46 * o
      out.y = mix(leaf.skin * 0.4, -46 + b * 8, o)
    }
  }
  out.vapour = u >= EVAPORATES
  out.fade = used * Math.min(1, u * 12, (1 - u) * 5)
  return true
}

/** Slot `i` of the carbon dioxide; `rate` is photosynthesis, 0–1. */
export function carbonDot(leaf: LeafSectionLayout, i: number, seconds: number, rate: number, out: Dot): boolean {
  const used = Math.min(1, rate * CARBON_DOTS - i)
  if (used <= 0 || leaf.stomata.length === 0) return false
  const u = frac(seconds / TRIP + draw(i, 1))
  const pore = leaf.stomata[Math.floor(draw(i, 0) * leaf.stomata.length)]
  const [a, b] = [draw(i, 3) - 0.5, draw(i, 2) - 0.5]
  if (u < 0.35) {
    const t = u / 0.35
    out.x = pore + a * 60 * (1 - t)
    out.y = mix(-44 + b * 12, leaf.skin * 0.4, t)
  } else {
    const t = (u - 0.35) / 0.65
    out.x = pore + a * 70 * t + Math.sin(t * 9 + i) * 3
    out.y = mix(leaf.skin * 0.4, leaf.thickness * (0.62 + 0.4 * b), t)
  }
  out.vapour = true
  out.fade = used * Math.min(1, u * 5, (1 - u) * 8)
  return true
}
