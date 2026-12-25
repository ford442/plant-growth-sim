/**
 * What being one of many adds to a plant (pure): its share of the light and the water, its carbon
 * reserve, its age, and the table of how each species lives, seeds and dies ({@link SPECIES_ECOLOGY}).
 */
import { DAYS_PER_YEAR } from '../solar'
import { ROOT_SPEED, SEEDLING_ROOT_DEPTH, rootSystem } from '../SoilField'
import { hash01 } from '../LSystem'
import type { SpeciesId } from '../species'
import type { PhenoStage } from '../phenology'

export interface EcoPlant {
  /** Share of the light above the canopy that reaches its leaves now, 0–1, and its running mean over a few days. */
  light: number
  lightMean: number
  /** What its roots deliver: water ÷ demand, and calcium ÷ need, 0–1. Held between soil steps. */
  supply: number
  nutrient: number
  /** Litres a day its roots could draw at the last soil step (0: not known yet). */
  reach: number
  /** Litres it has asked the soil for since the last soil step. */
  demand: number
  /** Depth of its root front, m. */
  rootDepth: number
  /** Stored carbon, 0–1. At 0 it starves. */
  reserve: number
  /** Days it will live if nothing else happens (annuals go by their phenology instead). */
  lifespan: number
  /** Has it bloomed since it last shed seed? */
  ripe: boolean
  /** Offspring sent out so far: the ordinal its next one's seed is drawn from. */
  offspring: number
  parent: string | null
  /** 0 for the plants of the first bed. */
  generation: number
}

export type Dispersal = 'gravity' | 'wind' | 'animal' | 'rhizome'

export interface SpeciesEcology {
  /**
   * Upkeep in days of ideal growth per day, at 15 °C. Below the light where growth covers it the
   * reserve runs down: shade-tolerant species ask for little.
   */
  respiration: number
  /** Mean life, years; null for an annual, which dies when its phenology says so. */
  lifespanYears: number | null
  /** Seeds (or runners) per unit of biomass a year, from what size, and at most how many. */
  seedsPerBiomass: number
  maturity: number
  maxSeeds: number
  dispersal: Dispersal
  /** Typical distance they travel, m (wind also scales it with the height they fall from). */
  distance: number
  /** Day of the year they leave the plant; null = when its bloom is over. */
  releaseDay: number | null
  /** Chance that a seed in moist, open ground becomes a seedling in one spring. */
  vigour: number
  /** Share of full light at which a seedling establishes half as well as in the open. */
  seedlingLight: number
  /** Years a seed stays alive in the ground. */
  seedYears: number
}

/** Plausible and distinct rather than measured, and tuned so a bed neither empties nor becomes a monoculture in a few years. */
export const SPECIES_ECOLOGY: Record<SpeciesId, SpeciesEcology> = {
  // lives one summer; heavy seed lands at its feet, and only takes in full sun
  sunflower: {
    respiration: 0.02,
    lifespanYears: null,
    seedsPerBiomass: 5,
    maturity: 0.6,
    maxSeeds: 14,
    dispersal: 'gravity',
    distance: 1.1,
    releaseDay: null,
    vigour: 0.3,
    seedlingLight: 0.6,
    seedYears: 3,
  },
  // slow to bear, long to live; jays bury the acorns metres away
  oak: {
    respiration: 0.05,
    lifespanYears: 90,
    seedsPerBiomass: 0.35,
    maturity: 14,
    maxSeeds: 8,
    dispersal: 'animal',
    distance: 3.2,
    releaseDay: 285,
    vigour: 0.09,
    seedlingLight: 0.35,
    seedYears: 1,
  },
  // birds carry the hips
  rose: {
    respiration: 0.045,
    lifespanYears: 11,
    seedsPerBiomass: 0.9,
    maturity: 3,
    maxSeeds: 9,
    dispersal: 'animal',
    distance: 2.4,
    releaseDay: 300,
    vigour: 0.13,
    seedlingLight: 0.45,
    seedYears: 2,
  },
  // spores on the wind: many, far, and few that take
  fern: {
    respiration: 0.035,
    lifespanYears: 13,
    seedsPerBiomass: 1.4,
    maturity: 3,
    maxSeeds: 18,
    dispersal: 'wind',
    distance: 1.6,
    releaseDay: 215,
    vigour: 0.055,
    seedlingLight: 0.12,
    seedYears: 1,
  },
  // no seed in anyone's lifetime: it walks, a runner at a time
  bamboo: {
    respiration: 0.03,
    lifespanYears: 14,
    seedsPerBiomass: 0.45,
    maturity: 2.5,
    maxSeeds: 3,
    dispersal: 'rhizome',
    distance: 1,
    releaseDay: 125,
    vigour: 0.3,
    seedlingLight: 0.4,
    seedYears: 1,
  },
  // berries in late winter, for birds; puts up with deep shade
  ivy: {
    respiration: 0.04,
    lifespanYears: 16,
    seedsPerBiomass: 0.5,
    maturity: 6,
    maxSeeds: 7,
    dispersal: 'animal',
    distance: 2.2,
    releaseDay: null,
    vigour: 0.07,
    seedlingLight: 0.15,
    seedYears: 1,
  },
}

/** Days of ideal growth a full reserve is worth. */
export const RESERVE_DAYS = 14

/** The reserve after `days` of growing at `rate` (0–1) in air at `temperature`. */
export function stepReserve(reserve: number, species: SpeciesId, rate: number, temperature: number, stage: PhenoStage, days: number): number {
  const upkeep = SPECIES_ECOLOGY[species].respiration * Math.pow(2, (temperature - 15) / 10) * (stage === 'dormant' ? 0.3 : 1)
  return Math.max(0, Math.min(1, reserve + ((rate - upkeep) * days) / RESERVE_DAYS))
}

/** The root front after `days` of growing at `rate`: the slice's law, without its hardpans. */
export function deepenRoots(rootDepth: number, species: SpeciesId, rate: number, days: number): number {
  const { maxDepth } = rootSystem(species)
  return Math.min(maxDepth, rootDepth + ROOT_SPEED * rate * (1 - rootDepth / (maxDepth + 0.05)) * days)
}

/** How a plant enters an ecosystem. Its lifespan is drawn from its seed. */
export function createMember(species: SpeciesId, seed: number, over: Partial<EcoPlant> = {}): EcoPlant {
  const years = SPECIES_ECOLOGY[species].lifespanYears
  return {
    light: 1,
    lightMean: 1,
    supply: 1,
    nutrient: 1,
    reach: 0,
    demand: 0,
    rootDepth: SEEDLING_ROOT_DEPTH,
    reserve: 0.6,
    // (an annual that never gets to flower still does not outlive its second winter)
    lifespan: (years ?? 1.5) * (0.7 + 0.6 * hash01(seed ^ 0x51f15e)) * DAYS_PER_YEAR,
    ripe: false,
    offspring: 0,
    parent: null,
    generation: 0,
    ...over,
  }
}
