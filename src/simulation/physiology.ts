/**
 * Species physiology (pure — no Three.js, no store imports).
 *
 * One table of plain numbers per species ({@link SPECIES_PHYSIOLOGY}) and a few
 * pure functions over it. Everything that used to be a magic constant in the
 * plant step lives here: the cardinal-temperature response, light compensation
 * and saturation, the drought floor, wind lodging, the height ceiling, how often
 * the architecture takes another L-system iteration, and how fast plant water
 * follows the soil, and how its leaves' pores behave (`stomata.ts`).
 *
 * The model is one **relative growth rate** `rate ∈ [0, 1]` — the product of
 * 0–1 limits (temperature × light × water × stomata × wind × nutrition). Height,
 * biomass and architecture all advance by it, so they cannot drift apart. It is
 * deliberately not an FSPM: no organ pools, no allometry, no nitrogen.
 *
 * Rain is *not* an input here. Water reaches the plant only through the soil
 * field (`SoilField.ts`): `waterStatus` relaxes towards the soil's `supply`
 * ({@link followSoil}), with a per-species lag. The sim does not add a direct
 * rain → water shortcut. Humidity has one way in as well: through the stomata, which
 * close in dry air. They set both what the plant asks of the soil ({@link transpiration})
 * and what closing costs it (`GrowthFactors.stomatal`).
 *
 * Time flows one way: `clock.ts` calls {@link stepPhysiology} on the fixed step.
 */
import { SPECIES_LSYSTEMS, architectureCap } from './LSystem'
import { MAX_ITERATIONS, MIN_ITERATIONS, advanceDevelopment } from './LSystemMorph'
import { IN_LEAF, seasonalGrowth, stepPhenology, type PhenologySpec, type PhenologyState } from './phenology'
import type { SeasonInput } from './climate'
import type { SpeciesId } from './species'
import {
  STOMATA_START,
  carbonSupply,
  dryAirClosure,
  leafWaterStatus,
  lightOpening,
  relaxStomata,
  thirstClosure,
  transpirationFlux,
  vapourPressureDeficit,
  type StomatalSpec,
} from './stomata'
// type-only (erased at build time): the weather vocabulary lives with the store
import type { WeatherState } from '../stores/simStore'

export interface SpeciesPhysiology {
  id: SpeciesId
  /** Height of a seedling, m. */
  height0: number
  /** Height the species levels off at, m (logistic ceiling). */
  heightMax: number
  /** Relative height growth per day at rate 1, 1/day (logistic r). */
  heightRate: number

  /** Air temperature below which nothing grows, °C. */
  tMin: number
  /** Air temperature of fastest growth, °C. */
  tOpt: number
  /** Air temperature above which nothing grows, °C. */
  tMax: number

  /** PAR (relative 0–1) at which photosynthesis just pays for respiration: no growth at or below it. */
  lightCompensation: number
  /** PAR (relative 0–1) at which the light response saturates: more light adds nothing. */
  lightSaturation: number

  /** Plant water status (0–1) at which growth stops; it rises linearly to full growth at 1. A high floor = thirsty. */
  droughtFloor: number
  /** Days for plant water to follow the soil's supply (hydraulic buffering: a tall tree holds water longer). */
  waterLagDays: number

  /** Its leaves' pores: when they open, what closes them, how quickly (`stomata.ts`). */
  stomata: StomatalSpec

  /** Fraction of growth lost at {@link LODGING_WIND} (m/s) and above; scales with wind speed squared. */
  windLodging: number

  /** Days of ideal growth (rate 1) per added L-system iteration. */
  iterationEveryDays: number
  /** Last iteration the sim develops; also clamped by the architecture segment budget (see {@link iterationCeiling}). */
  maxIterations: number

  /** Its year: when it buds, blooms, turns and rests (`phenology.ts`). Used only while a climate runs. */
  phenology: PhenologySpec
}

/** Wind speed (m/s) at which {@link SpeciesPhysiology.windLodging} is fully applied. */
export const LODGING_WIND = 15
/** Biomass gained per day at rate 1 (relative units). */
export const BIOMASS_PER_DAY = 0.08
/** Days for nutrition to follow the soil's calcium availability. */
export const NUTRIENT_LAG_DAYS = 3
/** Plant water never reads below this (a wilted plant is still alive). */
export const MIN_WATER_STATUS = 0.05
/** Every limit at or above this counts as "not limiting". */
export const LIMIT_THRESHOLD = 0.9

/**
 * The six presets. Numbers are tuned to read plausibly and to diverge visibly, not
 * calibrated against field data — keep them here, never inline.
 */
export const SPECIES_PHYSIOLOGY: Record<SpeciesId, SpeciesPhysiology> = {
  // fast annual: warm, sun-hungry, thirsty, a tall stem that lodges in gales
  sunflower: {
    id: 'sunflower',
    height0: 0.15,
    heightMax: 2.5,
    heightRate: 0.09,
    tMin: 6,
    tOpt: 24,
    tMax: 38,
    lightCompensation: 0.12,
    lightSaturation: 0.85,
    droughtFloor: 0.35,
    waterLagDays: 1,
    // spends water freely while the sun shines, and is quick about it
    stomata: {
      conductance: 1.15,
      leak: 0.03,
      lightSaturation: 0.75,
      co2Closure: 0.5,
      vpdComfort: 1.1,
      vpdHalf: 2,
      waterOpen: 0.8,
      waterShut: 0.2,
      boundary: 2.2,
      xylemCapacity: 0.55,
      openMinutes: 25,
      closeMinutes: 20,
    },
    windLodging: 0.35,
    iterationEveryDays: 3,
    maxIterations: 7,
    // an annual: blooms on warmth alone, then withers and dies on the stalk
    phenology: {
      habit: 'annual',
      baseTemperature: 6,
      chillDays: 0,
      budbreakGdd: 0,
      leafOutDays: 8,
      flowering: { trigger: 'neutral', criticalHours: 0, minGdd: 620, days: 32 },
      senescence: { photoperiodBelow: 11, days: 24, dropDays: 40, dropped: 0.3 },
    },
  },
  // slow, cool-temperate, huge in the end, holds water in its wood
  oak: {
    id: 'oak',
    height0: 0.15,
    heightMax: 7,
    heightRate: 0.03,
    tMin: 3,
    tOpt: 18,
    tMax: 34,
    lightCompensation: 0.1,
    lightSaturation: 0.7,
    droughtFloor: 0.12,
    waterLagDays: 4,
    // deep-rooted and unhurried: tolerates dry air, but a tall stem delivers slowly
    stomata: {
      conductance: 0.9,
      leak: 0.02,
      lightSaturation: 0.65,
      co2Closure: 0.5,
      vpdComfort: 1,
      vpdHalf: 2.2,
      waterOpen: 0.65,
      waterShut: 0.12,
      boundary: 2.6,
      xylemCapacity: 0.5,
      openMinutes: 45,
      closeMinutes: 40,
    },
    windLodging: 0.1,
    iterationEveryDays: 6,
    maxIterations: 7,
    // catkins with the young leaves, colour in October, bare until the winter has been long enough
    phenology: {
      habit: 'deciduous',
      baseTemperature: 5,
      chillDays: 32,
      budbreakGdd: 75,
      leafOutDays: 16,
      flowering: { trigger: 'long-day', criticalHours: 13, minGdd: 40, days: 16 },
      senescence: { photoperiodBelow: 11.7, days: 26, dropDays: 26, dropped: 1 },
    },
  },
  // moderate shrub: flowering-range temperatures, a wind-sensitive stem
  rose: {
    id: 'rose',
    height0: 0.15,
    heightMax: 1.8,
    heightRate: 0.055,
    tMin: 5,
    tOpt: 21,
    tMax: 32,
    lightCompensation: 0.15,
    lightSaturation: 0.75,
    droughtFloor: 0.25,
    waterLagDays: 1.5,
    // middling in everything
    stomata: {
      conductance: 1,
      leak: 0.03,
      lightSaturation: 0.65,
      co2Closure: 0.5,
      vpdComfort: 0.9,
      vpdHalf: 1.5,
      waterOpen: 0.75,
      waterShut: 0.25,
      boundary: 3,
      xylemCapacity: 0.5,
      openMinutes: 35,
      closeMinutes: 30,
    },
    windLodging: 0.5,
    iterationEveryDays: 4,
    maxIterations: 6,
    // long days bring the bloom; it keeps its leaves a little later than the oak
    phenology: {
      habit: 'deciduous',
      baseTemperature: 5,
      chillDays: 20,
      budbreakGdd: 45,
      leafOutDays: 14,
      flowering: { trigger: 'long-day', criticalHours: 14.5, minGdd: 220, days: 42 },
      senescence: { photoperiodBelow: 11, days: 24, dropDays: 24, dropped: 1 },
    },
  },
  // understory: saturates in dim light, needs humid air, prefers cool
  fern: {
    id: 'fern',
    height0: 0.1,
    heightMax: 1.2,
    heightRate: 0.045,
    tMin: 4,
    tOpt: 17,
    tMax: 28,
    lightCompensation: 0.04,
    lightSaturation: 0.4,
    droughtFloor: 0.3,
    waterLagDays: 2,
    // made for the damp: closes at the first dry air, and slowly, so it is caught out by it
    stomata: {
      conductance: 0.85,
      leak: 0.06,
      lightSaturation: 0.35,
      co2Closure: 0.4,
      vpdComfort: 0.4,
      vpdHalf: 0.7,
      waterOpen: 0.8,
      waterShut: 0.35,
      boundary: 3.4,
      xylemCapacity: 0.35,
      openMinutes: 80,
      closeMinutes: 70,
    },
    windLodging: 0.3,
    iterationEveryDays: 4,
    maxIterations: 6,
    // evergreen, and no flowers: it makes spores
    phenology: {
      habit: 'evergreen',
      baseTemperature: 4,
      chillDays: 0,
      budbreakGdd: 0,
      leafOutDays: 14,
      flowering: null,
      senescence: null,
    },
  },
  // very fast vertical; its architecture is the most expensive, so the budget clamps it
  bamboo: {
    id: 'bamboo',
    height0: 0.15,
    heightMax: 5,
    heightRate: 0.14,
    tMin: 8,
    tOpt: 27,
    tMax: 38,
    lightCompensation: 0.15,
    lightSaturation: 0.9,
    droughtFloor: 0.3,
    waterLagDays: 1.5,
    // a grass: narrow blades, dumb-bell guard cells, the fastest of the six
    stomata: {
      conductance: 1.05,
      leak: 0.02,
      lightSaturation: 0.8,
      co2Closure: 0.5,
      vpdComfort: 0.9,
      vpdHalf: 1.6,
      waterOpen: 0.75,
      waterShut: 0.3,
      boundary: 3.4,
      xylemCapacity: 0.55,
      openMinutes: 15,
      closeMinutes: 12,
    },
    windLodging: 0.2,
    iterationEveryDays: 2,
    maxIterations: 7,
    // evergreen; a grove flowers once in several decades, so here it does not
    phenology: {
      habit: 'evergreen',
      baseTemperature: 8,
      chillDays: 0,
      budbreakGdd: 0,
      leafOutDays: 14,
      flowering: null,
      senescence: null,
    },
  },
  // slow climber: tolerates deep shade, little wind lodging (it clings)
  ivy: {
    id: 'ivy',
    height0: 0.1,
    heightMax: 3,
    heightRate: 0.035,
    tMin: 3,
    tOpt: 19,
    tMax: 33,
    lightCompensation: 0.03,
    lightSaturation: 0.5,
    droughtFloor: 0.2,
    waterLagDays: 2,
    // thick, waxy leaves that shut early and leak little
    stomata: {
      conductance: 0.8,
      leak: 0.015,
      lightSaturation: 0.45,
      co2Closure: 0.5,
      vpdComfort: 0.8,
      vpdHalf: 1.4,
      waterOpen: 0.75,
      waterShut: 0.3,
      boundary: 2.4,
      xylemCapacity: 0.35,
      openMinutes: 50,
      closeMinutes: 30,
    },
    windLodging: 0.05,
    iterationEveryDays: 5,
    maxIterations: 7,
    // evergreen, and one of the last things to bloom: the shortening days of autumn are its signal
    phenology: {
      habit: 'evergreen',
      baseTemperature: 4,
      chillDays: 0,
      budbreakGdd: 0,
      leafOutDays: 14,
      flowering: { trigger: 'short-day', criticalHours: 12.4, minGdd: 700, days: 40 },
      senescence: null,
    },
  },
}

/**
 * The last iteration the sim develops for a species: its own `maxIterations`,
 * the global ceiling, and the architecture's segment budget — whichever is
 * lowest. The budget wins, so a bamboo cannot schedule a 78 k-segment string.
 */
const ceilings = new Map<SpeciesId, number>()
export function iterationCeiling(species: SpeciesId): number {
  let n = ceilings.get(species)
  if (n === undefined) {
    n = Math.min(
      SPECIES_PHYSIOLOGY[species].maxIterations,
      MAX_ITERATIONS,
      architectureCap(SPECIES_LSYSTEMS[species], MAX_ITERATIONS),
    )
    n = Math.max(MIN_ITERATIONS, n)
    ceilings.set(species, n)
  }
  return n
}

// ---------------------------------------------------------------------------
// Responses (each 0–1)
// ---------------------------------------------------------------------------

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/**
 * Cardinal-temperature (beta) response: 0 at and beyond `tMin` / `tMax`, exactly
 * 1 at `tOpt`, skewed so the fall-off past the optimum is as steep as the
 * species' `tMax − tOpt` makes it (Yan & Hunt 1999).
 */
export function temperatureResponse(t: number, p: Pick<SpeciesPhysiology, 'tMin' | 'tOpt' | 'tMax'>): number {
  if (!(t > p.tMin) || !(t < p.tMax)) return 0
  const a = (p.tOpt - p.tMin) / (p.tMax - p.tOpt)
  return clamp01(((p.tMax - t) / (p.tMax - p.tOpt)) * ((t - p.tMin) / (p.tOpt - p.tMin)) ** a)
}

/** Light response: 0 at the compensation point, concave, 1 from the saturation point up. */
export function lightResponse(par: number, p: Pick<SpeciesPhysiology, 'lightCompensation' | 'lightSaturation'>): number {
  const x = clamp01((par - p.lightCompensation) / (p.lightSaturation - p.lightCompensation))
  return 1 - (1 - x) * (1 - x)
}

/** Water response: 0 at the drought floor, linear to 1 at a fully turgid plant. */
export function waterResponse(water: number, p: Pick<SpeciesPhysiology, 'droughtFloor'>): number {
  return clamp01((water - p.droughtFloor) / (1 - p.droughtFloor))
}

/** Wind response: 1 in still air, `1 − windLodging` at {@link LODGING_WIND}; drag grows with speed². */
export function windResponse(wind: number, p: Pick<SpeciesPhysiology, 'windLodging'>): number {
  const x = clamp01(wind / LODGING_WIND)
  return 1 - p.windLodging * x * x
}

export const LIMITING_FACTORS = ['cold', 'heat', 'dark', 'drought', 'stomatal', 'wind', 'nutrient', 'dormant', 'none'] as const
export type LimitingFactor = (typeof LIMITING_FACTORS)[number]

export interface GrowthFactors {
  temperature: number
  light: number
  /** Turgor: what the soil has let the plant keep. */
  water: number
  /** CO₂ through the stomata, of what the light could use: below 1 when dry air or a thirsty leaf has shut them. */
  stomatal: number
  wind: number
  nutrient: number
  /** What its stage of the year allows ({@link seasonalGrowth}): 0 dormant or dead, 1 in full leaf. */
  season: number
  /** The product of the above: relative growth rate, 0–1. */
  rate: number
  /** The smallest factor, if it is below {@link LIMIT_THRESHOLD}; otherwise `'none'`. */
  limiting: LimitingFactor
}

/** What the plant reads each step. Units follow {@link WeatherState}. */
export type PhysiologyWeather = Pick<WeatherState, 'temperature' | 'humidity' | 'light' | 'wind'>

/** The plant fields the kernel reads and writes (the store's state is a superset). */
export interface PhysiologyState {
  species: SpeciesId
  height: number // m
  biomass: number // relative
  waterStatus: number // 0–1 (wilted → turgid)
  nutrientStatus: number // 0–1
  /** How far its stomata are open, 0–1. A state: they follow the weather and the leaf's water with a lag. */
  stomata: number
  growthRate: number // biomass per day (relative)
  lsystemProgress: number // continuous L-system stage
  /** Where it is in its year; {@link IN_LEAF} without a climate. */
  phenology: PhenologyState
}

/** What the leaves are doing, and why ({@link leafState}). */
export interface LeafState {
  /** Pull of the air on water, kPa. */
  vpd: number
  /** How far the light and the leaf's use of CO₂ ask the pores to open, 0–1. */
  opening: number
  /** What dry air, and what a leaf short of water, leave of that, 0–1. */
  dryAir: number
  thirst: number
  /** Water lost per unit of leaf at the aperture given (about 1 at its briskest). */
  flux: number
  /** Water in the leaves, 0–1: below the plant's `waterStatus` when they lose it faster than the stem brings it. */
  water: number
  /** Where the stomata are heading, 0–1. */
  target: number
}

/** The leaves of a plant with `waterStatus` whose stomata are `stomata` open, in this weather. Pure. */
export function leafState(species: SpeciesId, weather: PhysiologyWeather, waterStatus: number, stomata: number): LeafState {
  const row = SPECIES_PHYSIOLOGY[species]
  const p = row.stomata
  const vpd = vapourPressureDeficit(weather.temperature, weather.humidity)
  const opening = weather.light > 0 ? lightOpening(weather.light, temperatureResponse(weather.temperature, row), p) : 0
  const flux = transpirationFlux(stomata, vpd, weather.wind, p)
  const water = leafWaterStatus(waterStatus, flux, p)
  const dryAir = dryAirClosure(vpd, p)
  const thirst = thirstClosure(water, p)
  return { vpd, opening, dryAir, thirst, flux, water, target: p.leak + (1 - p.leak) * opening * dryAir * thirst }
}

/**
 * Where the stomata would come to rest in this weather, 0–1. Opening costs the leaf water and so
 * argues against itself: this is the one aperture that asks for exactly what it is.
 */
export function settledStomata(species: SpeciesId, weather: PhysiologyWeather, waterStatus: number): number {
  let lo = 0
  let hi = 1
  // `target` only falls as the aperture rises, so there is one crossing
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (leafState(species, weather, waterStatus, mid).target > mid) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
}

/** The stomata `days` later. */
export function stepStomata(species: SpeciesId, weather: PhysiologyWeather, waterStatus: number, stomata: number, days: number): number {
  return relaxStomata(stomata, leafState(species, weather, waterStatus, stomata).target, days, SPECIES_PHYSIOLOGY[species].stomata)
}

/**
 * What the plant asks of the soil: water lost per unit of leaf × its working leaf area `leaves`
 * (0–1, `leafArea`). The soil turns it into millimetres by the plant's size.
 */
export function transpiration(species: SpeciesId, weather: PhysiologyWeather, stomata: number, leaves: number): number {
  const vpd = vapourPressureDeficit(weather.temperature, weather.humidity)
  return transpirationFlux(stomata, vpd, weather.wind, SPECIES_PHYSIOLOGY[species].stomata) * leaves
}

/**
 * The limits on growth right now, and which one binds. Pure; the UI calls it too, so it stays live
 * while paused. Without `stomata` they are taken to have settled in this weather.
 */
export function growthFactors(
  species: SpeciesId,
  weather: PhysiologyWeather,
  waterStatus: number,
  nutrientStatus: number,
  phenology: PhenologyState = IN_LEAF,
  stomata: number = settledStomata(species, weather, waterStatus),
): GrowthFactors {
  const p = SPECIES_PHYSIOLOGY[species]
  const temperature = temperatureResponse(weather.temperature, p)
  const light = lightResponse(weather.light, p)
  const water = waterResponse(waterStatus, p)
  const stomatal = carbonSupply(stomata, lightOpening(weather.light, temperature, p.stomata))
  const wind = windResponse(weather.wind, p)
  const nutrient = clamp01(nutrientStatus)
  const season = seasonalGrowth(phenology)
  const rate = temperature * light * water * stomatal * wind * nutrient * season

  const candidates: [number, LimitingFactor][] = [
    [temperature, weather.temperature < p.tOpt ? 'cold' : 'heat'],
    [light, 'dark'],
    [water, 'drought'],
    [stomatal, 'stomatal'],
    [wind, 'wind'],
    [nutrient, 'nutrient'],
    [season, 'dormant'],
  ]
  let [lowest, limiting] = candidates[0]
  for (const [v, name] of candidates) if (v < lowest) [lowest, limiting] = [v, name]
  if (season === 0) limiting = 'dormant' // whatever the weather is doing, nothing can grow
  return { temperature, light, water, stomatal, wind, nutrient, season, rate, limiting: lowest >= LIMIT_THRESHOLD ? 'none' : limiting }
}

// ---------------------------------------------------------------------------
// The step
// ---------------------------------------------------------------------------

/** A fresh seedling's plant fields: day 0, the species' seedling height, iteration 2, 85 % turgid, full calcium. */
export function createPhysiology(species: SpeciesId): PhysiologyState {
  return {
    species,
    height: SPECIES_PHYSIOLOGY[species].height0,
    biomass: 0.1,
    waterStatus: 0.85,
    nutrientStatus: 1,
    stomata: STOMATA_START,
    growthRate: 0,
    lsystemProgress: MIN_ITERATIONS,
    phenology: IN_LEAF,
  }
}

/**
 * One integration step of `days` simulated days. Pure: the input is not mutated.
 *
 * Grows height (logistic towards `heightMax`), biomass and the architecture's
 * development stage by the same relative rate. The plant's water and nutrition
 * are left as they were; {@link followSoil} moves them once the soil has been
 * stepped with this step's `rate` (see `GrowthFactors.rate`).
 *
 * The stomata move towards what this step's weather and water ask of them.
 *
 * With a `season` (a climate is running) the plant's year moves on too; without one
 * `phenology` stays as it is.
 */
export function stepPhysiology(
  plant: PhysiologyState,
  weather: PhysiologyWeather,
  days: number,
  season: SeasonInput | null = null,
): PhysiologyState {
  const { species, waterStatus, stomata } = plant
  const { rate } = growthFactors(species, weather, waterStatus, plant.nutrientStatus, plant.phenology, stomata)
  return growBy(plant, weather, rate, days, season)
}

/** {@link stepPhysiology} at a growth rate the caller has already worked out. */
export function growBy(
  plant: PhysiologyState,
  weather: PhysiologyWeather,
  rate: number,
  days: number,
  season: SeasonInput | null,
): PhysiologyState {
  const p = SPECIES_PHYSIOLOGY[plant.species]
  const growth = days * BIOMASS_PER_DAY * rate
  const h = plant.height
  const height = Math.min(p.heightMax, Math.max(h, h + days * rate * p.heightRate * h * (1 - h / p.heightMax)))
  return {
    ...plant,
    height,
    biomass: plant.biomass + growth,
    stomata: stepStomata(plant.species, weather, plant.waterStatus, plant.stomata, days),
    growthRate: growth / Math.max(days, 0.001),
    lsystemProgress: advanceDevelopment(
      plant.lsystemProgress,
      days,
      rate,
      p.iterationEveryDays,
      iterationCeiling(plant.species),
    ),
    phenology: season ? stepPhenology(plant.phenology, p.phenology, season, weather.temperature, days) : plant.phenology,
  }
}

/**
 * Let plant water and nutrition relax towards what the root zone delivers
 * (`soil.supply`, `soil.nutrient`, both 0–1) over `days`. Under drought the
 * supply drops and the plant follows within `waterLagDays`; under rain it
 * recovers the same way. This is the only way water gets into the plant.
 */
export function followSoil(
  plant: PhysiologyState,
  soil: { supply: number; nutrient: number },
  days: number,
): PhysiologyState {
  const p = SPECIES_PHYSIOLOGY[plant.species]
  const water = plant.waterStatus + (soil.supply - plant.waterStatus) * (1 - Math.exp(-days / p.waterLagDays))
  const nutrient = plant.nutrientStatus + (soil.nutrient - plant.nutrientStatus) * (1 - Math.exp(-days / NUTRIENT_LAG_DAYS))
  return {
    ...plant,
    waterStatus: Math.max(MIN_WATER_STATUS, Math.min(1, water)),
    nutrientStatus: Math.min(1, nutrient),
  }
}
