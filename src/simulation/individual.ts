/** One plant of the bed, and how a new one starts (pure). `plot.ts` steps them. */
import type { SeasonInput } from './climate'
import type { EcoPlant } from './ecosystem/member'
import { plantedPhenology } from './phenology'
import { phenotypeOf } from './phenotype'
import { createPhysiology, type PhysiologyState } from './physiology'
import { createSoilState, type SoilProfileId, type SoilState } from './SoilField'
import type { SpeciesId } from './species'
import { createTissueState, type TissueState } from './TissueGrowth'

export interface Individual extends PhysiologyState {
  id: string
  seed: number
  /** Position in the bed, metres (macro view units). */
  x: number
  z: number
  /** Rotation about the stem, radians (from the seed). */
  yaw: number
  age: number // days since it was planted
  tissue: TissueState
  /**
   * Its own soil slice. In an ecosystem (`GardenSnapshot.ecosystem`) the bed's soil is one shared
   * volume and only the focused plant's slice is stepped, as the picture the Roots view draws.
   */
  soil: SoilState
  /** Its share of the light, the water and the years; only in an ecosystem. */
  eco?: EcoPlant
}

export interface Planting {
  id: string
  species: SpeciesId
  seed: number
  x: number
  z: number
  /** Seed of its soil slice's nodules, if not the plant's own. */
  soilSeed?: number | undefined
}

/** A new seedling; `season` (null: no climate) decides whether a deciduous one goes in bare. */
export function createIndividual(p: Planting, soilProfile: SoilProfileId, season: SeasonInput | null = null): Individual {
  const { id, seed, x, z } = p
  const { physiology, roots, tissue } = phenotypeOf(p)
  return {
    ...createPhysiology(physiology),
    phenology: plantedPhenology(physiology.phenology, season),
    id,
    seed,
    x,
    z,
    yaw: ((seed % 3600) / 3600) * Math.PI * 2,
    age: 0,
    tissue: createTissueState(tissue, seed),
    soil: createSoilState(soilProfile, roots, p.soilSeed ?? seed),
  }
}
