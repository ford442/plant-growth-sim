/**
 * The simulation clock (pure — no Three.js, no store imports).
 *
 * Real frames arrive at whatever interval the browser feels like: 60 Hz, 144 Hz,
 * a slow phone, a tab that just woke up after ten minutes. If the model were
 * integrated once per frame with that `dt`, growth would depend on the device
 * and a single hitch would apply its whole gap as growth in one step. Instead:
 *
 *  1. a frame is **clamped** to {@link MAX_FRAME_SECONDS} of real time — the
 *     excess is dropped, not queued, so a stall plays as a brief slow-motion
 *     rather than a jump (or a burst of catch-up work afterwards);
 *  2. what is left goes into an **accumulator** and is spent as identical
 *     **fixed steps** of {@link FIXED_STEP_SECONDS}; the leftover (a fraction of
 *     a step, in [0, 1)) is carried to the next frame.
 *  3. each plant/garden step is further split at {@link MAX_PLANT_STEP_DAYS},
 *     including its soil, tissue and crystal, when the chosen speed requires it.
 *
 * So the plant after N seconds of play is a function of N and the speed, not of
 * how those seconds were cut into frames.
 *
 * `advanceClock` is generic over the state it steps — the plant uses
 * {@link advancePlant}; a gem or parasite sim can hand it its own
 * `(state, days) => state` and get the same shape back. Play / pause / speed
 * live in `timeStore` and arrive here as plain inputs.
 */
import { stepCrystal, type CrystalState } from './CrystalGrowth'
import type { GemstoneId, GeologyState } from './GemstonePresets'
import { stageOf } from './LSystemMorph'
import { createPhysiology, followSoil, growthFactors, stepPhysiology } from './physiology'
import { createSoilState, stepSoil, type SoilProfileId, type SoilState } from './SoilField'
import { createTissueState, stepTissue, type TissueState } from './TissueGrowth'
// type-only (erased at build time): the species / weather vocabulary lives with the store
import type { SpeciesId } from './species'
import type { WeatherState } from '../stores/simStore'

/** Longest real-time frame the sim will integrate. A longer one is cut to this. */
export const MAX_FRAME_SECONDS = 0.1
/** Real seconds per simulation step (at speed 1 = 1 simulated day per second ÷ 30). */
export const FIXED_STEP_SECONDS = 1 / 30
/** Maximum simulated days per plant, soil, tissue and crystal integration step. */
export const MAX_PLANT_STEP_DAYS = 0.05

/** Absorbs float error so 0.1 s ÷ (1/30 s) is exactly 3 steps, not 2.9999999999999996. */
const STEP_EPSILON = 1e-9

/** A usable frame time: finite and ≥ 0, cut to {@link MAX_FRAME_SECONDS}. */
export function clampFrame(dtSeconds: number): number {
  if (!(dtSeconds > 0) || !Number.isFinite(dtSeconds)) return 0
  return Math.min(dtSeconds, MAX_FRAME_SECONDS)
}

/** What the shared time controls say for this frame. */
export interface ClockInput {
  /** Real seconds since the previous frame (clamped inside). */
  dt: number
  /** Simulated days per real second (`timeStore.speed`). */
  speed: number
  /** `timeStore.isPlaying`. Paused: nothing advances, nothing accumulates. */
  playing: boolean
}

export interface ClockResult<T> {
  state: T
  /** Part of a step still owed, in [0, 1). Pass it back in next frame. */
  accumulator: number
  /** Fixed steps run this frame. */
  steps: number
}

/**
 * Spend one frame of real time as whole fixed steps. `step(state, days)` must be
 * pure; it is called once per step with `FIXED_STEP_SECONDS × speed` days.
 *
 * When nothing runs (paused, zero speed, or less than a step owed) the *same*
 * `state` object comes back, so a caller can skip a store write by identity.
 */
export function advanceClock<T>(
  state: T,
  step: (state: T, days: number) => T,
  accumulator: number,
  input: ClockInput,
): ClockResult<T> {
  const { speed, playing } = input
  if (!playing || !(speed > 0) || !Number.isFinite(speed)) return { state, accumulator, steps: 0 }

  const owed = accumulator + clampFrame(input.dt) / FIXED_STEP_SECONDS
  const whole = Math.floor(owed + STEP_EPSILON)
  const remainder = Math.max(0, owed - whole)
  if (whole === 0) return { state, accumulator: remainder, steps: 0 }

  const days = FIXED_STEP_SECONDS * speed
  let s = state
  for (let i = 0; i < whole; i++) s = step(s, days)
  return { state: s, accumulator: remainder, steps: whole }
}

/** Subdivide a simulated interval without discarding its final fractional step. */
export function stepInDays<T>(state: T, days: number, step: (state: T, days: number) => T): T {
  if (!(days > 0) || !Number.isFinite(days)) return state
  const nearest = Math.round(days / MAX_PLANT_STEP_DAYS)
  const isExact = nearest > 0 && Math.abs(days - nearest * MAX_PLANT_STEP_DAYS) <= Number.EPSILON * Math.max(days, MAX_PLANT_STEP_DAYS)
  const whole = isExact ? nearest : Math.floor(days / MAX_PLANT_STEP_DAYS)
  let next = state
  for (let i = 0; i < whole; i++) next = step(next, MAX_PLANT_STEP_DAYS)
  const remainder = isExact ? 0 : days - whole * MAX_PLANT_STEP_DAYS
  if (remainder > 0) next = step(next, remainder)
  return next
}

// ---------------------------------------------------------------------------
// The plant (and its gem / soil / tissue companions) on this clock
// ---------------------------------------------------------------------------

/** Everything one plant step reads and writes. The store's state is a superset. */
export interface PlantSnapshot {
  species: SpeciesId
  soilProfile: SoilProfileId
  gemstone: GemstoneId
  geology: GeologyState
  weather: WeatherState

  time: number // simulation days
  age: number // days
  height: number // m
  biomass: number // relative
  waterStatus: number // 0-1 (wilting to turgid); follows root water uptake from the soil field
  nutrientStatus: number // 0-1 calcium nutrition from the root zone; scales growth
  growthRate: number // current relative growth rate

  /** Continuous L-system stage; `lsystemIterations` is its whole part (see `stageOf`). */
  lsystemProgress: number
  lsystemIterations: number

  tissue: TissueState
  soil: SoilState
  crystal: CrystalState
}

/** The fields a fresh seedling resets (weather, soil choice and crystal are the user's, not the plant's). */
export type PlantFields = Pick<
  PlantSnapshot,
  | 'time'
  | 'age'
  | 'height'
  | 'biomass'
  | 'waterStatus'
  | 'nutrientStatus'
  | 'growthRate'
  | 'lsystemProgress'
  | 'lsystemIterations'
  | 'tissue'
  | 'soil'
>

/** The documented seedling: day 0, the species' seedling height, iteration 2, 85 % turgid, full calcium, fresh tissue and soil. */
export function createSeedling(species: SpeciesId, soilProfile: SoilProfileId): PlantFields {
  const plant = createPhysiology(species)
  return {
    time: 0,
    age: 0,
    height: plant.height,
    biomass: plant.biomass,
    waterStatus: plant.waterStatus,
    nutrientStatus: plant.nutrientStatus,
    growthRate: plant.growthRate,
    lsystemProgress: plant.lsystemProgress,
    lsystemIterations: stageOf(plant.lsystemProgress),
    tissue: createTissueState(species),
    soil: createSoilState(soilProfile, species),
  }
}

/**
 * Advance `days` simulated days in steps of at most 0.05 days. Pure: the input is not mutated.
 * (The steps it composes — physiology, soil, tissue, crystal — are pure too.)
 *
 * The growth law itself is `physiology.ts`; this only sequences it with the
 * soil: the kernel grows the plant, the roots draw on the soil at that growth
 * rate, and plant water then follows what the soil delivered.
 *
 * The iteration count is *derived* here: `lsystemIterations = stageOf(progress)`,
 * and `progress` advances with the weather-driven growth rate, so architecture
 * develops in lockstep with biomass and height. Nothing sets it from outside.
 */
export function stepPlant(s: PlantSnapshot, days: number): PlantSnapshot {
  return stepInDays(s, days, stepPlantOnce)
}

function stepPlantOnce(s: PlantSnapshot, days: number): PlantSnapshot {
  const { species, weather, waterStatus, gemstone, geology, soilProfile } = s

  const grown = stepPhysiology(s, weather, days)
  const { temperature: tempFactor, rate } = growthFactors(species, weather, waterStatus, s.nutrientStatus)

  // roots draw on the soil; the soil decides how much of the demand they meet
  const soil = stepSoil(
    s.soil,
    soilProfile,
    weather,
    { species, biomass: s.biomass, growth: rate, activity: tempFactor * waterStatus },
    days,
  )
  const plant = followSoil(grown, soil, days)

  return {
    ...s,
    time: s.time + days,
    age: s.age + days,
    height: plant.height,
    biomass: plant.biomass,
    waterStatus: plant.waterStatus,
    nutrientStatus: plant.nutrientStatus,
    growthRate: plant.growthRate,
    lsystemProgress: plant.lsystemProgress,
    lsystemIterations: stageOf(plant.lsystemProgress),
    soil,
    // cambium divides on the same clock, driven by the same weather and turgor
    tissue: stepTissue(
      s.tissue,
      species,
      { temperature: weather.temperature, light: weather.light, water: waterStatus },
      days,
    ),
    // crystals share the same clock (days), so plant and gem modes coexist
    crystal: stepCrystal(s.crystal, gemstone, geology, days),
  }
}

/** One frame of the plant on the shared clock: clamp, accumulate, fixed steps. */
export function advancePlant(
  snapshot: PlantSnapshot,
  accumulator: number,
  input: ClockInput,
): ClockResult<PlantSnapshot> {
  return advanceClock(snapshot, stepPlant, accumulator, input)
}
