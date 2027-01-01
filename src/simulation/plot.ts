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
import { phenotypeOf, type Phenotype } from './phenotype'
import { followSoil, growthFactors, stepPhysiology, transpiration } from './physiology'
import { rootField, stepSoil, type SoilProfileId, type SoilState } from './SoilField'
import type { SpeciesId } from './species'
import { stepTissue, tissueSeason, type TissueInputs } from './TissueGrowth'
import type { WeatherState } from './weather'
import { climateWeather, seasonOf, stepClimate, type SeasonInput } from './climate'
import { leafArea } from './phenology'
import { createIndividual, type Individual } from './individual'
import { addForcing, airDryness, isDue, PURE_ENGINE, settle, shaded, stepMember, type EcosystemState, type SoilEngine } from './ecosystem/ecosystem'
import { sliceWater } from './ecosystem/section'

export type { Individual }

/** Tissue seed of the first slot: the same as `createTissueState`'s default, so the focus starts as before. */
export const FIRST_SEED = 20260820
/** Nodule seed of a plant's soil slice, if not its own seed: the first slot has always had `createSoilState`'s default. */
export const soilSeedOf = (id: string): number | undefined => (id === 'p0' ? 2024 : undefined)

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

/**
 * The numbers the focused plant lives by, for what reads or steps the top level. A species chosen
 * since the last step is at the top level only, and a plant of another species has none of the old
 * one's differences.
 */
export function focusPhenotype(s: { species: SpeciesId; plot: readonly Individual[]; focusId: string }): Phenotype {
  const ind = s.plot.find((p) => p.id === s.focusId)
  return phenotypeOf(ind?.species === s.species ? ind : { species: s.species })
}

/** A new seedling in `slot`; `season` (null: no climate) decides whether a deciduous one goes in bare. */
export function plantIndividual(
  slot: number,
  species: SpeciesId,
  soilProfile: SoilProfileId = 'loam',
  season: SeasonInput | null = null,
): Individual {
  const { x, z } = BED_LAYOUT[slot % BED_LAYOUT.length]
  const id = `p${slot}`
  return createIndividual({ id, species, seed: slotSeed(slot), x, z, soilSeed: soilSeedOf(id) }, soilProfile, season)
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
  const { physiology, roots, tissue } = phenotypeOf(ind)
  const grown = stepPhysiology(physiology, ind, weather, days, season)
  const { temperature, rate } = growthFactors(physiology, weather, ind.waterStatus, ind.nutrientStatus, ind.phenology, ind.stomata)
  const soil = stepSoil(
    ind.soil,
    soilProfile,
    weather,
    { root: roots, biomass: ind.biomass, growth: rate, activity: temperature * ind.waterStatus, transpiration: transpiration(physiology, weather, ind.stomata, leafArea(ind.phenology)) },
    days,
  )
  const plant = followSoil(physiology, grown, soil, days)
  return {
    ...ind,
    ...plant,
    age: ind.age + days,
    soil,
    tissue: stepTissue(
      ind.tissue,
      tissue,
      { temperature: weather.temperature, light: weather.light, water: ind.waterStatus, season: tissueSeason(season, ind.phenology) },
      days,
    ),
  }
}

/** The fields an individual shares with the top-level (focused) plant. */
export type FocusFields = Pick<
  PlantSnapshot,
  'species' | 'age' | 'height' | 'biomass' | 'waterStatus' | 'nutrientStatus' | 'stomata' | 'growthRate' | 'lsystemProgress' | 'lsystemIterations' | 'phenology' | 'tissue' | 'soil'
>

export function focusFields(ind: Individual): FocusFields {
  return {
    species: ind.species,
    age: ind.age,
    height: ind.height,
    biomass: ind.biomass,
    waterStatus: ind.waterStatus,
    nutrientStatus: ind.nutrientStatus,
    stomata: ind.stomata,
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
    stomata: f.stomata,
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
  /**
   * The shared soil, canopy, seeds and census (`ecosystem/`). Null or absent: six plants that
   * never meet, each on its own slice, as the bed was before there was an ecosystem.
   */
  ecosystem?: EcosystemState | null | undefined
}

/** How {@link stepGarden} runs an ecosystem. The defaults are pure and complete. */
export interface GardenOptions {
  /** Who steps the shared soil. */
  engine?: SoilEngine | undefined
  /**
   * Also step what only the pictures need: every plant's stem tissue and the focused plant's soil
   * slice. Nothing in the population depends on them, so a long headless run can leave them out.
   */
  portraits?: boolean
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
 *
 * With an ecosystem the bed is stepped by {@link stepEcosystem} instead.
 */
export function stepGarden(s: GardenSnapshot, days: number = PLANT_STEP_DAYS, options: GardenOptions = {}): GardenSnapshot {
  const climate = s.climate && stepClimate(s.climate, days)
  if (climate !== s.climate) s = { ...s, climate, weather: climateWeather(climate!, days) }
  const season = seasonOf(climate)
  if (s.ecosystem) return stepEcosystem(s as GardenSnapshot & { ecosystem: EcosystemState }, days, season, options)
  const next = stepPlant(s, days, season, focusPhenotype(s))
  // one pass over the bed: the focus takes the fields `stepPlant` just advanced, the rest step on their own
  const plot = s.plot.map((ind) =>
    ind.id === s.focusId ? withFocusFields(ind, next) : stepIndividual(ind, s.weather, s.soilProfile, days, season),
  )
  return { ...next, plot, focusId: s.focusId }
}

/** The living plant nearest to where `id` stood (or stands), other than it: where the focus goes when it dies. */
export function nearestTo(plot: readonly Individual[], id: string, among: readonly Individual[]): Individual {
  const from = plot.find((p) => p.id === id) ?? among[0]
  const away = (p: Individual) => Math.hypot(p.x - from.x, p.z - from.z) + (p.phenology.stage === 'dead' ? 100 : 0)
  return among.reduce((best, p) => (away(p) < away(best) ? p : best))
}

/**
 * One fixed step of a bed whose plants share their soil and light. Every plant is stepped alike,
 * so the focus changes nothing but which one is also shown in detail; if it dies, the focus
 * moves to its nearest neighbour.
 */
function stepEcosystem(
  s: GardenSnapshot & { ecosystem: EcosystemState },
  days: number,
  season: SeasonInput | null,
  { engine = PURE_ENGINE, portraits = true }: GardenOptions,
): GardenSnapshot {
  // (an input since the last step may have changed the focused plant at the top level only)
  let g = { ...s, plot: syncFocus(s.plot, s.focusId, s) }
  const settling = isDue(g.ecosystem)
  g = settle(g, season, engine)
  const { weather, soilProfile } = g
  const dryness = airDryness(weather)
  const focusId = g.plot.some((p) => p.id === s.focusId) ? s.focusId : nearestTo(s.plot, s.focusId, g.plot).id

  const plot = g.plot.map((ind) => {
    const next = stepMember(ind, weather, season, days)
    if (!portraits) return next
    const own = shaded(weather, ind.eco)
    const air: TissueInputs = { temperature: weather.temperature, light: own.light, water: ind.waterStatus, season: tissueSeason(season, ind.phenology) }
    next.tissue = stepTissue(ind.tissue, phenotypeOf(ind).tissue, air, days)
    if (ind.id === focusId) next.soil = stepSlice(ind, g.ecosystem, own, soilProfile, days, settling || focusId !== s.focusId)
    return next
  })
  const ecosystem = { ...g.ecosystem, tick: g.ecosystem.tick + 1, forcing: addForcing(g.ecosystem.forcing, weather, dryness, days) }
  return { ...g, ...focusFields(plot.find((p) => p.id === focusId)!), time: s.time + days, plot, focusId, ecosystem }
}

/**
 * The focused plant's own slice in an ecosystem: the picture of its root zone. Its water is read
 * out of the shared volume whenever that has moved, its roots are as deep as the plant's, and its
 * two answers (`supply`, `nutrient`) are the shared soil's. Only the slow minerals are its own.
 */
function stepSlice(ind: Individual, eco: EcosystemState, weather: WeatherState, profile: SoilProfileId, days: number, moved: boolean) {
  const { rootDepth, supply, nutrient } = ind.eco!
  const { physiology, roots } = phenotypeOf(ind)
  const before = moved ? sliceNow(ind, eco) : { ...ind.soil, rootDepth }
  const { temperature, rate } = growthFactors(physiology, weather, ind.waterStatus, ind.nutrientStatus, ind.phenology, ind.stomata)
  const plant = { root: roots, biomass: ind.biomass, growth: rate, activity: temperature * ind.waterStatus, transpiration: transpiration(physiology, weather, ind.stomata, leafArea(ind.phenology)) }
  return { ...stepSoil(before, profile, weather, plant, days), supply, nutrient }
}

/** A plant's slice brought up to date with the shared soil and its own roots: what focusing it shows at once. */
export function sliceNow(ind: Individual, eco: EcosystemState): SoilState {
  const { rootDepth, supply, nutrient } = ind.eco!
  const { roots, fronts, reach, blockedAt } = rootField(phenotypeOf(ind).roots, rootDepth, ind.soil.cementSilica, ind.soil.cementCalcite, ind.soil.rootReach)
  return { ...ind.soil, rootDepth, supply, nutrient, water: sliceWater(eco, ind, ind.soil), roots, rootFront: fronts, rootReach: reach, blockedAt }
}
