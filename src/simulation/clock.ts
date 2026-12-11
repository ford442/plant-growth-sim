/**
 * The simulation clock (pure — no Three.js, no store imports).
 *
 * Real frames arrive at whatever interval the browser feels like: 60 Hz, 144 Hz,
 * a slow phone, a tab that just woke up after ten minutes. If the model were
 * integrated once per frame with that `dt`, growth would depend on the device
 * and a single hitch would apply its whole gap as growth in one step. And if
 * the step were `dt × speed` days, the numerical answer would depend on the
 * speed slider (the model is explicit Euler, so a bigger step is a different
 * result). So the step is a **constant in simulated days**, and the frame only
 * decides how many of them to run:
 *
 *  1. a frame is **clamped** to {@link MAX_FRAME_SECONDS} of real time — the
 *     excess is dropped, not queued, so a stall plays as a brief slow-motion
 *     rather than a jump (or a burst of catch-up work afterwards);
 *  2. what is left, × the speed (simulated days per real second), is the
 *     simulated time owed this frame; it goes into an **accumulator** counted
 *     in steps and is spent as identical **fixed steps** of {@link PLANT_STEP_DAYS};
 *     the leftover (a fraction of a step, in [0, 1)) is carried to the next frame;
 *  3. at most {@link MAX_PLANT_STEPS_PER_FRAME} steps run in one frame; whole
 *     steps beyond that are dropped, as the frame clamp drops time.
 *
 * So a plant that has run N steps is the same plant whatever the slider said
 * and however the frames were cut: same seed + step count = bit-identical state.
 * (Parasite mode makes the same promise with `advanceFixed`.)
 *
 * `advanceClock` is generic over the state it steps — the plant uses
 * {@link advancePlant}; a gem or parasite sim can hand it its own
 * `(state, days) => state` and get the same shape back. Play / pause / speed
 * live in `timeStore` and arrive here as plain inputs.
 *
 * The crystal is not stepped here: it reads nothing from the plant or the soil,
 * so it runs on its own, coarser cadence ({@link advanceCrystal}).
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
/**
 * Simulated days per plant step: 1/48 d = 30 min, whatever the speed. Small enough
 * for a diurnal cycle later, large enough that one step is one soil sub-step.
 */
export const PLANT_STEP_DAYS = 1 / 48
/**
 * Most steps one frame may run. A full clamped frame (0.1 s) at the fastest slider
 * speed (3 d/s) owes 14.4, so this only bites for speeds above ~3.3 d/s.
 */
export const MAX_PLANT_STEPS_PER_FRAME = 16

/** The crystal's own step, simulated days (it reads no plant or soil state, so it needs no finer one). */
export const CRYSTAL_STEP_DAYS = 0.25
/** Plant steps per crystal step (12). */
export const PLANT_STEPS_PER_CRYSTAL_STEP = Math.round(CRYSTAL_STEP_DAYS / PLANT_STEP_DAYS)

/** Absorbs float error so an exact number of steps owed is not read as one fewer (2.9999999999999996). */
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

/** How a clock turns frames into steps; the plant uses the defaults. */
export interface ClockOptions {
  /** Simulated days per step (default {@link PLANT_STEP_DAYS}). */
  stepDays?: number
  /** Whole steps allowed in one frame (default {@link MAX_PLANT_STEPS_PER_FRAME}); the rest are dropped. */
  maxSteps?: number
}

/**
 * Spend one frame of real time as whole fixed steps. `step(state, days)` must be
 * pure; it is called once per step and always with the same `days`
 * ({@link PLANT_STEP_DAYS}) — the speed changes how many steps run, never their size.
 *
 * When nothing runs (paused, zero speed, or less than a step owed) the *same*
 * `state` object comes back, so a caller can skip a store write by identity.
 */
export function advanceClock<T>(
  state: T,
  step: (state: T, days: number) => T,
  accumulator: number,
  input: ClockInput,
  { stepDays = PLANT_STEP_DAYS, maxSteps = MAX_PLANT_STEPS_PER_FRAME }: ClockOptions = {},
): ClockResult<T> {
  const { speed, playing } = input
  if (!playing || !(speed > 0) || !Number.isFinite(speed)) return { state, accumulator, steps: 0 }

  // simulated days owed this frame, in steps
  const owed = accumulator + (clampFrame(input.dt) * speed) / stepDays
  const floor = Math.floor(owed + STEP_EPSILON)
  const remainder = Math.max(0, owed - floor)
  const whole = Math.min(floor, maxSteps) // beyond the cap the excess is dropped, not carried
  if (whole === 0) return { state, accumulator: remainder, steps: 0 }

  let s = state
  for (let i = 0; i < whole; i++) s = step(s, stepDays)
  return { state: s, accumulator: remainder, steps: whole }
}

// ---------------------------------------------------------------------------
// The plant (and its gem / soil / tissue companions) on this clock
// ---------------------------------------------------------------------------

/** Everything one plant step reads and writes. The store's state is a superset. */
export interface PlantSnapshot {
  species: SpeciesId
  soilProfile: SoilProfileId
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
 * One plant step of `days` simulated days (the clock always passes
 * {@link PLANT_STEP_DAYS}; any other value is one coarser Euler step, there is no
 * subdividing). Pure: the input is not mutated, and an invalid duration hands the
 * same snapshot back.
 *
 * The growth law itself is `physiology.ts`; this only sequences it with the
 * soil: the kernel grows the plant, the roots draw on the soil at that growth
 * rate, and plant water then follows what the soil delivered.
 *
 * The iteration count is *derived* here: `lsystemIterations = stageOf(progress)`,
 * and `progress` advances with the weather-driven growth rate, so architecture
 * develops in lockstep with biomass and height. Nothing sets it from outside.
 */
export function stepPlant(s: PlantSnapshot, days: number = PLANT_STEP_DAYS): PlantSnapshot {
  if (!(days > 0) || !Number.isFinite(days)) return s
  const { species, weather, waterStatus, soilProfile } = s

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

// ---------------------------------------------------------------------------
// The crystal: its own cadence
// ---------------------------------------------------------------------------

export interface CrystalAdvance {
  crystal: CrystalState
  /** Plant steps run since the last crystal step, in [0, {@link PLANT_STEPS_PER_CRYSTAL_STEP}). Pass it back in. */
  owed: number
  /** Crystal steps taken. */
  steps: number
}

/**
 * Advance the crystal for `plantSteps` plant steps that just ran. Every
 * {@link PLANT_STEPS_PER_CRYSTAL_STEP} of them is one `stepCrystal` of
 * {@link CRYSTAL_STEP_DAYS}, with the geology as it is now. Counting whole plant
 * steps keeps it as exact as the plant clock: the same number of plant steps
 * gives the same crystal, however they were split across frames. When no crystal
 * step is due the same `crystal` object comes back.
 */
export function advanceCrystal(
  crystal: CrystalState,
  gemstone: GemstoneId,
  geology: GeologyState,
  owed: number,
  plantSteps: number,
): CrystalAdvance {
  let pending = owed + plantSteps
  let steps = 0
  let next = crystal
  while (pending >= PLANT_STEPS_PER_CRYSTAL_STEP) {
    next = stepCrystal(next, gemstone, geology, CRYSTAL_STEP_DAYS)
    pending -= PLANT_STEPS_PER_CRYSTAL_STEP
    steps++
  }
  return { crystal: next, owed: pending, steps }
}
