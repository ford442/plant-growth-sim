/** Places in the bed (pure): where a hand aims, and where there is room beside a plant. */
import { sowProblem } from '../../../simulation/ecosystem/gardening'
import { STEM_SPACING } from '../../../simulation/ecosystem/population'
import type { Individual } from '../../../simulation/individual'

export interface Spot {
  x: number
  z: number
}

type Bed = readonly Pick<Individual, 'id' | 'x' | 'z'>[]

/** A place to the centimetre: as fine as a hand aims, and short in a share link. */
export const toCentimetre = ({ x, z }: Spot): Spot => ({ x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100 })

/** This close to a stem, metres, the ground stands for the plant: a seedling is a small thing to hit. */
const FOOT = 0.35

/** The plant whose foot this spot is, or null. */
export function footOf(plot: Bed, { x, z }: Spot): string | null {
  let best = FOOT
  let found: string | null = null
  for (const p of plot) {
    const away = Math.hypot(p.x - x, p.z - z)
    if (away <= best) [best, found] = [away, p.id]
  }
  return found
}

const DIRECTIONS = 16

/** The nearest free spot to sow on round `beside`, looking towards the middle of the bed first. Null when there is none. */
export function roomBeside(plot: Bed, beside: Spot): Spot | null {
  const inward = Math.atan2(-beside.z, -beside.x)
  for (let r = STEM_SPACING + 0.05; r < 12; r += 0.15) {
    for (let i = 0; i < DIRECTIONS; i++) {
      // 0, +1, −1, +2, −2… steps away from inward
      const turn = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ((2 * Math.PI) / DIRECTIONS)
      const spot = toCentimetre({ x: beside.x + r * Math.cos(inward + turn), z: beside.z + r * Math.sin(inward + turn) })
      if (!sowProblem(plot, spot.x, spot.z)) return spot
    }
  }
  return null
}
