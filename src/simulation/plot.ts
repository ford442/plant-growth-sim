/**
 * The bed: several individuals under one weather state and one clock (pure).
 *
 * Each individual has its own species, seed and physiology. One of them is the
 * *focus*: its fields are mirrored at the top level of the sim store (so every
 * existing view — architecture, cellular, roots — reads the focused plant
 * unchanged), and it is stepped by `stepPlant` together with its soil and tissue.
 * The others are stepped here with the same kernel (`stepPhysiology` → `followSoil`)
 * and their own soil and stem tissue, once per individual per fixed step.
 *
 * Each slot owns a soil slice under its crown. Weather and the soil profile are
 * shared, but uptake and moisture are local; selecting a plant only changes
 * which slice is shown. Lateral exchange between slots is not modelled.
 */
import { PLANT_STEP_DAYS, stepPlant, type PlantSnapshot } from './clock'
import { stageOf } from './LSystemMorph'
import { SPECIES_PHYSIOLOGY, createPhysiology, followSoil, growthFactors, stepPhysiology, type PhysiologyState } from './physiology'
import { createSoilState, stepSoil, type SoilProfileId, type SoilState } from './SoilField'
import type { SpeciesId } from './species'
import { createTissueState, stepTissue, tissueSeason, type TissueState } from './TissueGrowth'
import type { WeatherState } from '../stores/simStore'
import { climateWeather, seasonOf, stepClimate, type SeasonInput } from './climate'
import { leafArea, plantedPhenology } from './phenology'

/** Tissue seed of the first slot: the same as `createTissueState`'s default, so the focus starts as before. */
export const FIRST_SEED = 20260820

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
  soil: SoilState
}

/** Fixed bed layout: mixed species, stable positions. Slot 0 is the default focus. */
export const BED_LAYOUT: readonly { species: SpeciesId; x: number; z: number }[] = [
  { species: 'sunflower', x: 0, z: 1.2 },
  { species: 'oak', x: -3.2, z: -1.6 },
  { species: 'rose', x: 2.6, z: 1.0 },
  { species: 'fern', x: -2.4, z: 1.6 },
  { species: 'bamboo', x: 3.4, z: -1.8 },
  { species: 'ivy', x: 0.2, z: -2.2 },
]

/** Stable seed per slot (Weyl sequence, never 0). */
export function slotSeed(slot: number): number {
  return slot === 0 ? FIRST_SEED : (FIRST_SEED + Math.imul(slot, 0x9e3779b9)) >>> 0 || 1
}

/**
 * Seed of the focused individual — the one whose fields are the store's top level.
 * The architecture and roots views draw from it, so they show the same plant the
 * bed does. A selector: stable until the focus or a replant changes it.
 */
export function focusSeed(s: { plot: readonly Individual[]; focusId: string }): number {
  return (s.plot.find((p) => p.id === s.focusId) ?? s.plot[0]).seed
}

/** A new seedling in `slot`; `season` (null: no climate) decides whether a deciduous one goes in bare. */
export function plantIndividual(
  slot: number,
  species: SpeciesId,
  soilProfile: SoilProfileId = 'loam',
  season: SeasonInput | null = null,
): Individual {
  const { x, z } = BED_LAYOUT[slot % BED_LAYOUT.length]
  const seed = slotSeed(slot)
  return {
    ...createPhysiology(species),
    phenology: plantedPhenology(SPECIES_PHYSIOLOGY[species].phenology, season),
    id: `p${slot}`,
    seed,
    x,
    z,
    yaw: ((seed % 3600) / 3600) * Math.PI * 2,
    age: 0,
    tissue: createTissueState(species, seed),
    soil: createSoilState(soilProfile, species, slot === 0 ? undefined : seed),
  }
}

/** A fresh bed; `focusSpecies` replaces slot 0's species (the species picker). */
export function createPlot(
  focusSpecies: SpeciesId = BED_LAYOUT[0].species,
  soilProfile: SoilProfileId = 'loam',
  season: SeasonInput | null = null,
): Individual[] {
  return BED_LAYOUT.map((b, i) => plantIndividual(i, i === 0 ? focusSpecies : b.species, soilProfile, season))
}

/**
 * Advance a non-focus individual by one step, the same way `stepPlant` does the
 * focus (the clock passes {@link PLANT_STEP_DAYS}; there is no subdividing, so
 * any other `days` is one coarser Euler step). An invalid duration hands the same
 * individual back.
 */
export function stepIndividual(
  ind: Individual,
  weather: WeatherState,
  soilProfile: SoilProfileId,
  days: number = PLANT_STEP_DAYS,
  season: SeasonInput | null = null,
): Individual {
  if (!(days > 0) || !Number.isFinite(days)) return ind
  const grown = stepPhysiology(ind, weather, days, season)
  const { temperature, rate } = growthFactors(ind.species, weather, ind.waterStatus, ind.nutrientStatus, ind.phenology)
  const soil = stepSoil(
    ind.soil,
    soilProfile,
    weather,
    { species: ind.species, biomass: ind.biomass, growth: rate, activity: temperature * ind.waterStatus, canopy: leafArea(ind.phenology) },
    days,
  )
  const plant = followSoil(grown, soil, days)
  return {
    ...ind,
    ...plant,
    age: ind.age + days,
    soil,
    tissue: stepTissue(
      ind.tissue,
      ind.species,
      { temperature: weather.temperature, light: weather.light, water: ind.waterStatus, season: tissueSeason(season, ind.phenology) },
      days,
    ),
  }
}

/** The fields an individual shares with the top-level (focused) plant. */
export type FocusFields = Pick<
  PlantSnapshot,
  'species' | 'age' | 'height' | 'biomass' | 'waterStatus' | 'nutrientStatus' | 'growthRate' | 'lsystemProgress' | 'lsystemIterations' | 'phenology' | 'tissue' | 'soil'
>

export function focusFields(ind: Individual): FocusFields {
  return {
    species: ind.species,
    age: ind.age,
    height: ind.height,
    biomass: ind.biomass,
    waterStatus: ind.waterStatus,
    nutrientStatus: ind.nutrientStatus,
    growthRate: ind.growthRate,
    lsystemProgress: ind.lsystemProgress,
    lsystemIterations: stageOf(ind.lsystemProgress),
    phenology: ind.phenology,
    tissue: ind.tissue,
    soil: ind.soil,
  }
}

/** An individual with the top-level (focused) plant's fields copied into it. */
function withFocusFields(ind: Individual, f: FocusFields): Individual {
  return {
    ...ind,
    species: f.species,
    age: f.age,
    height: f.height,
    biomass: f.biomass,
    waterStatus: f.waterStatus,
    nutrientStatus: f.nutrientStatus,
    growthRate: f.growthRate,
    lsystemProgress: f.lsystemProgress,
    phenology: f.phenology,
    tissue: f.tissue,
    soil: f.soil,
  }
}

/** Copy the top-level plant back into its slot (new array; the input is untouched). */
export function syncFocus(plot: readonly Individual[], focusId: string, f: FocusFields): Individual[] {
  return plot.map((ind) => (ind.id !== focusId ? ind : withFocusFields(ind, f)))
}

/** Everything one bed step reads and writes. */
export interface GardenSnapshot extends PlantSnapshot {
  plot: Individual[]
  focusId: string
}

/**
 * One fixed step of the whole bed. The focus (with its soil and tissue) goes
 * through `stepPlant`; every other individual through {@link stepIndividual}
 * against its own root zone. (The crystal is not part of the bed: it lives
 * in `gemStore` and runs on the same clock with its own step, `advanceCrystal`.) Selecting another plant does not change growth
 * or water consumption anywhere in the bed. Pure.
 *
 * A running climate moves on first, once for the whole bed, and its weather is what every
 * plant then steps under. With manual weather (or none) `weather` is left as the user set it.
 */
export function stepGarden(s: GardenSnapshot, days: number = PLANT_STEP_DAYS): GardenSnapshot {
  const climate = s.climate && stepClimate(s.climate, days)
  if (climate !== s.climate) s = { ...s, climate, weather: climateWeather(climate!, days) }
  const season = seasonOf(climate)
  const next = stepPlant(s, days, season)
  // one pass over the bed: the focus takes the fields `stepPlant` just advanced, the rest step on their own
  const plot = s.plot.map((ind) =>
    ind.id === s.focusId ? withFocusFields(ind, next) : stepIndividual(ind, s.weather, s.soilProfile, days, season),
  )
  return { ...next, plot, focusId: s.focusId }
}
