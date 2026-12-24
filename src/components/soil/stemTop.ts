import type { SpeciesId } from '../../simulation/species'
import { displayHeight } from '../plant/heroScale'

/** The camera frames about 2 m above the ground; water that rises further than that is out of view anyway. */
const MAX_STEM = 2

/**
 * How high the Roots view's water rises: the top of the plant as the architecture view
 * draws it, so the handoff to the canopy happens at the real top of the stem.
 */
export function stemTopOf(species: SpeciesId, height: number): number {
  return Math.min(MAX_STEM, Math.max(0.05, displayHeight(species, height)))
}
