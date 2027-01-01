/**
 * What a gardener does to the bed by hand (pure): sow a seed on a chosen spot, and water a patch.
 * (Felling is `removeMember` in `ecosystem.ts`.)
 *
 * Both are inputs (`PlantEvent`) and replay bit for bit: a sown plant's seed is drawn from the
 * ecosystem's own counters, and a pour is a fixed amount of water, so holding the can is a number
 * of pours rather than a length of time.
 */
import type { SeasonInput } from '../climate'
import { createIndividual, type Individual } from '../individual'
import { phenotypeOf } from '../phenotype'
import { SPECIES_PHYSIOLOGY } from '../physiology'
import { rootSpread, rootSystem, SOIL_PROFILES, type SoilProfileId } from '../SoilField'
import type { SpeciesId } from '../species'
import { crownOf } from './canopy'
import { ECO_STEPS, note, type EcoGarden } from './ecosystem'
import { createMember } from './member'
import { childSeed, POPULATION_CAP, STEM_SPACING } from './population'
import { soakLayers, type SoilGrid } from './soilKernel'
import { cellWidth, GARDEN_RADIUS, GARDEN_WIDTH, gridColumn, layerHeight, porosityField, type VolumeFields } from './volume'

/** Is this spot part of the bed? */
export const inGarden = (x: number, z: number): boolean => Math.hypot(x, z) <= GARDEN_RADIUS

// ---------------------------------------------------------------------------
// Sowing
// ---------------------------------------------------------------------------

/** Why nothing can be sown on a spot. */
export type SowProblem = 'outside' | 'close' | 'full'

/** What stands in the way of sowing at (x, z), or null. The tool's ghost and the event itself both ask this. */
export function sowProblem(plot: readonly Pick<Individual, 'x' | 'z'>[], x: number, z: number): SowProblem | null {
  if (!inGarden(x, z)) return 'outside'
  if (plot.length >= POPULATION_CAP) return 'full'
  return plot.every((p) => Math.hypot(p.x - x, p.z - z) >= STEM_SPACING) ? null : 'close'
}

/** Keeps sown seeds apart from the children of the bed's plants, whose seeds are drawn the same way. */
const SOWN = 0x50e1

/** `g` with a seedling of `species` at (x, z), where {@link sowProblem} finds nothing. */
export function sow<T extends EcoGarden>(g: T, species: SpeciesId, x: number, z: number, season: SeasonInput | null, day: number): T {
  const { ecosystem: eco, soilProfile } = g
  const id = `p${eco.nextId}`
  const seed = childSeed(eco.seed ^ SOWN, eco.nextId)
  const plant = { ...createIndividual({ id, species, seed, x, z }, soilProfile, season), eco: createMember(phenotypeOf({ species }).ecology, seed) }
  return {
    ...g,
    plot: [...g.plot, plant],
    ecosystem: { ...eco, nextId: eco.nextId + 1, births: eco.births + 1, log: note(eco.log, { day, id, species, what: 'sown' }) },
  }
}

/** How far a grown plant of this species reaches from its stem, m: its roots, and its crown. */
export function grownReach(species: SpeciesId): { roots: number; crown: number } {
  const roots = rootSystem(species)
  const { heightMax, maxIterations } = SPECIES_PHYSIOLOGY[species]
  return { roots: rootSpread(roots, roots.maxDepth), crown: crownOf(species, maxIterations).radius * heightMax }
}

// ---------------------------------------------------------------------------
// Watering
// ---------------------------------------------------------------------------

/** Radius of the patch one pour wets, m. */
export const POUR_RADIUS = 0.5
/** Water in one pour, mm over the patch (about 5 litres). */
export const POUR_MM = 6
/** A held can pours once every so many plant steps: as often as the soil lets water sink. */
export const POUR_STEPS = ECO_STEPS

/** The columns of the grid a pour at (x, z) falls on: every one whose middle is within reach, and the one right under it. */
function patch(grid: SoilGrid, x: number, z: number): number[] {
  const [w, d] = [cellWidth(grid), GARDEN_WIDTH / grid.nz]
  const [i0, k0] = [gridColumn(x, grid.nx), gridColumn(z, grid.nz)]
  const columns: number[] = []
  for (let k = gridColumn(z - POUR_RADIUS, grid.nz); k <= gridColumn(z + POUR_RADIUS, grid.nz); k++) {
    for (let i = gridColumn(x - POUR_RADIUS, grid.nx); i <= gridColumn(x + POUR_RADIUS, grid.nx); i++) {
      const away = Math.hypot((i + 0.5) * w - GARDEN_WIDTH / 2 - x, (k + 0.5) * d - GARDEN_WIDTH / 2 - z)
      if (away <= POUR_RADIUS || (i === i0 && k === k0)) columns.push(k * grid.nx + i)
    }
  }
  return columns
}

/**
 * The soil after `pours` pours at (x, z): like rain on the patch alone, each fills the pores of the
 * top layers in turn, and what finds no room runs off. From there the kernel lets it sink, so no
 * kernel knows that anyone waters. The same object when the ground takes nothing more.
 *
 * `n` pours at once are `n` pours one after another, to the bit: the journal merges them.
 */
export function pour(grid: SoilGrid, profile: SoilProfileId, seed: number, fields: VolumeFields, x: number, z: number, pours: number): VolumeFields {
  const pore = porosityField(grid, profile, seed)
  const water = fields.water.slice()
  const columns = patch(grid, x, z)
  const layer = grid.nx * grid.nz
  const layers = soakLayers(grid)
  const amount = POUR_MM / (SOIL_PROFILES[profile].porosity * layerHeight(grid) * 1000)
  let any = false
  for (let n = 0; n < pours; n++) {
    let took = false
    for (const c of columns) {
      let left = amount
      for (let i = c; i < layers * layer && left > 0; i += layer) {
        const was = water[i]
        const take = Math.min(left, Math.max(0, pore[i] - was))
        water[i] = was + take // (rounds to f32, and never past `pore`, which is one)
        left -= take
        took ||= water[i] !== was
      }
    }
    if (!took) break // full to the brim: any further pour would run off as well
    any = true
  }
  return any ? { ...fields, water } : fields
}
