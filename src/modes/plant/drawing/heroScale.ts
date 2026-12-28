import type { SpeciesId } from '../../../simulation/species'

/**
 * How big a plant is drawn: the one source, read by the architecture and roots views, the
 * bed, the water flow and the GLB export.
 *
 * An L-system has no size of its own. `F → FF` doubles every internode, so an oak is 3
 * units tall at stage 2 and 114 at stage 7 while the simulation has it at 0.15 m and a few
 * metres. The drawn plant is therefore **normalised**: whatever height its geometry has
 * right now (`MorphedPlant.top`) is scaled to the simulated `height`, times the species'
 * display factor. Growing geometry then reads as what it is — the same stem divided into
 * more internodes — and only `height` makes the plant taller.
 */

/**
 * Display metres per simulated metre. The bed is about 7 m across with three rows, so the
 * two species that outgrow it are drawn at a reduced scale and the smallest one enlarged.
 */
export const SPECIES_DISPLAY: Record<SpeciesId, number> = {
  sunflower: 1,
  oak: 0.6,
  rose: 1.1,
  fern: 1.3,
  bamboo: 0.75,
  ivy: 0.8,
}

/** The height a plant is drawn at, in scene units. */
export function displayHeight(species: SpeciesId, height: number): number {
  return SPECIES_DISPLAY[species] * height
}

/** Scene units per plant unit for geometry whose highest branch point is `top` units up. */
export function heroScale(species: SpeciesId, height: number, top: number): number {
  return top > 0 ? displayHeight(species, height) / top : 1
}

/**
 * The bed is seen from 15 m away, where a 15 cm seedling is a speck. Every bed plant gets
 * this much height added in quadrature: a seedling reads as a young plant, a grown one is
 * barely changed, and there is no height at which growth stops showing.
 */
const BED_FLOOR = 0.5

/** Extra scale of an individual in the bed, on top of its {@link heroScale}. */
export function bedMagnification(height: number): number {
  return Math.hypot(height, BED_FLOOR) / Math.max(1e-3, height)
}

/** Geometry shorter than this (a stage 2 seedling) carries its leaves at their own size. */
const FOLIAGE_REFERENCE_TOP = 2
const FOLIAGE_GROWTH = 0.6

/**
 * How much larger than the turtle's own size the leaves are drawn on geometry `top` units
 * tall. Leaves have a fixed size in plant units, so under a normalised height they would
 * shrink every time the stem's internodes double, about 30-fold over an oak's life, and
 * leave a bare tree. This keeps a blade's drawn length close to constant while the plant
 * develops (a little less than proportional, because the leaves also multiply).
 */
export function foliageScale(top: number): number {
  return Math.pow(Math.max(1, top / FOLIAGE_REFERENCE_TOP), FOLIAGE_GROWTH)
}
