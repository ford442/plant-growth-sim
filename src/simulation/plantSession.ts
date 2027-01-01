/**
 * The plant session as a function of its inputs (pure — no Three.js, no store imports).
 *
 * Everything that changes the bed is one of a handful of inputs: the weather, the climate, the
 * species picker, the focus, a replant, the soil profile and the garden tools (sowing, watering,
 * felling), plus `reset`, which starts a new run from an *origin*. The store does each of them through
 * {@link applyPlantEvent} and writes it down in a {@link PlantJournal}, stamped with
 * the step count it happened at. The clock is a constant step
 * ({@link PLANT_STEP_DAYS}, see `clock.ts`), so `origin + journal + step count`
 * rebuilds the session bit for bit: {@link replayPlant} applies each event before
 * the step it was stamped with, exactly as the store did between two frames.
 * That is what a share link carries when the full state would not fit in a URL.
 *
 * The session also keeps a per-day **history** of the focused plant
 * ({@link HistoryRecord}, a ring buffer of {@link HISTORY_CAPACITY} days). It is
 * written inside the step ({@link stepSession}), keyed to the step count rather than
 * to frames, so a replay rebuilds the same history too. The timeline scrubber, the growth
 * charts, the data export and the GLB time-lapse read it; nothing in the simulation does.
 *
 * What a record says of the day itself (growth, weather, what held growth back) is averaged
 * over the day's steps in a {@link DayTally}: a day completes at midnight, when it is always dark
 * and nothing grows, so a reading taken at that moment would say the same of every day.
 */
import { createSeedling, PLANT_STEP_DAYS, type PlantFields } from './clock'
import { createPlot, focusFields, focusPhenotype, nearestTo, sliceNow, soilSeedOf, stepGarden, syncFocus, type GardenOptions, type GardenSnapshot, type Individual } from './plot'
import { inGarden, pour, sow, sowProblem } from './ecosystem/gardening'
import { createEcosystem, joinEcosystem, leaveEcosystem, removeMember, shaded, type EcosystemState } from './ecosystem/ecosystem'
import { createMember } from './ecosystem/member'
import type { SoilGrid } from './ecosystem/soilKernel'
import { createVolume } from './ecosystem/volume'
import { createIndividual } from './individual'
import { createSoilState, type SoilProfileId } from './SoilField'
import type { SpeciesId } from './species'
import { climateWeather, MANUAL_CLIMATE, seasonOf, type ClimateSettings, type ClimateState } from './climate'
import { IN_LEAF, plantedPhenology, type PhenologyState } from './phenology'
import { phenotypeOf } from './phenotype'
import { growthFactors, type LimitingFactor } from './physiology'
// type-only (erased at build time)
import type { WeatherState } from './weather'

/** Fixed steps per simulated day (48: the step is half an hour). */
export const STEPS_PER_DAY = Math.round(1 / PLANT_STEP_DAYS)

/** Days of focused-plant history kept; older days fall off the front. */
export const HISTORY_CAPACITY = 365

/** The focused plant at the end of one simulated day: enough to re-pose and re-colour it. */
export interface HistoryRecord {
  /** Whole simulated days since the run started (step count / {@link STEPS_PER_DAY}). */
  day: number
  /** The individual that was focused (`Individual.id`), its species and seed. */
  id: string
  species: SpeciesId
  seed: number
  lsystemProgress: number
  height: number
  waterStatus: number
  /** As it stood when the day ended, like `height`. Null for days saved before format v5. */
  biomass: number | null
  nutrientStatus: number | null
  /**
   * The day's mean weather (`precipitation` is mm/h, so × 24 is the day's rain). Null, like the two
   * below, where there is no day to speak of: day 0, and days saved before format v4.
   */
  weather: WeatherState | null
  /** The day's mean growth rate, biomass per day. */
  growth: number | null
  /** What held growth back in the day's brightest half hour. */
  limiting: LimitingFactor | null
  /** Leaves, colour and flowers that day. Absent in a save from before the seasons: in full leaf. */
  phenology?: PhenologyState
}

/**
 * The day in progress, as running means. The weather is the bed's; the rest is the focused
 * plant's, and starts over when another plant is focused or planted, so that plant's first
 * record covers only the part of the day it was watched.
 */
export interface DayTally {
  /** Steps of this day so far. */
  steps: number
  weather: WeatherState
  /** Steps of it with this plant in focus. */
  plantSteps: number
  /** Mean growth rate over those, biomass per day. */
  growth: number
  /** The most light the plant had in one of those steps (−1 before the first), and what limited its growth then. */
  brightest: number
  limiting: LimitingFactor
}

/** Midnight: nothing has happened yet. */
export const NEW_DAY: DayTally = {
  steps: 0,
  weather: { temperature: 0, humidity: 0, light: 0, precipitation: 0, wind: 0 },
  plantSteps: 0,
  growth: 0,
  brightest: -1,
  limiting: 'none',
}

/** What a run starts from: `reset` (or the first load) with these. */
export interface PlantOrigin {
  species: SpeciesId
  soilProfile: SoilProfileId
  weather: WeatherState
  /** The climate it starts in. Absent (a link from before there was one) = hand-set weather. */
  climate?: ClimateState
  /** Start as an ecosystem: shared soil and light, births and deaths (`ecosystem/`). Absent = six plants that never meet. */
  ecosystem?: boolean | undefined
}

/** One input to the bed. Applied between steps, never inside one. */
export type PlantEvent =
  | { kind: 'weather'; weather: WeatherState }
  | { kind: 'climate'; settings: ClimateSettings }
  | { kind: 'species'; species: SpeciesId }
  | { kind: 'focus'; id: string }
  | { kind: 'replant'; species: SpeciesId }
  | { kind: 'soil'; soilProfile: SoilProfileId }
  | { kind: 'ecosystem'; on: boolean }
  | { kind: 'remove'; id: string }
  /** A seed put in the ground by hand (metres from the middle of the bed). */
  | { kind: 'sow'; species: SpeciesId; x: number; z: number }
  /** So many pours of a watering can (`ecosystem/gardening.ts`). */
  | { kind: 'water'; x: number; z: number; pours: number }

/** An event stamped with the step count at which it was applied (before that step ran). */
export type JournalEntry = PlantEvent & { step: number }

export interface PlantJournal {
  origin: PlantOrigin
  /** In application order; `step` never decreases. */
  events: JournalEntry[]
}

/** Everything one session step reads and writes: the bed, plus the step count and the history. */
export interface PlantSession extends GardenSnapshot {
  /** Fixed steps since the run started. Exact, unlike `time` (a float sum of 1/48s). */
  steps: number
  history: HistoryRecord[]
  /** What the day in progress has come to; it becomes the next history record. */
  today: DayTally
  /** The calendar and the weather generator (`climate.ts`); `manual` when the weather is set by hand. */
  climate: ClimateState
  ecosystem: EcosystemState | null
}

/** The same day with another plant in focus: the weather stands, the plant's part starts over. */
const watchAnother = (t: DayTally): DayTally => ({ ...NEW_DAY, steps: t.steps, weather: t.weather })

/** The running mean `m` of n − 1 values, with an nth (exact while they are all the same). */
const meanWith = (m: number, v: number, n: number) => m + (v - m) / n

/** `t` with the step that ended in `s` added. */
function tally(t: DayTally, s: GardenSnapshot): DayTally {
  const { weather } = s
  const steps = t.steps + 1
  const plantSteps = t.plantSteps + 1
  // the plant's own light, as it grew by: in an ecosystem its neighbours take some
  const own = s.ecosystem ? shaded(weather, s.plot.find((p) => p.id === s.focusId)?.eco) : weather
  const brighter = own.light >= t.brightest
  return {
    steps,
    weather: {
      temperature: meanWith(t.weather.temperature, weather.temperature, steps),
      humidity: meanWith(t.weather.humidity, weather.humidity, steps),
      light: meanWith(t.weather.light, weather.light, steps),
      precipitation: meanWith(t.weather.precipitation, weather.precipitation, steps),
      wind: meanWith(t.weather.wind, weather.wind, steps),
    },
    plantSteps,
    growth: meanWith(t.growth, s.growthRate, plantSteps),
    brightest: brighter ? own.light : t.brightest,
    limiting: brighter ? growthFactors(focusPhenotype(s).physiology, own, s.waterStatus, s.nutrientStatus, s.phenology, s.stomata).limiting : t.limiting,
  }
}

/** The focused plant now, as a history record for `day`, which came to `t` (null: no day has passed). */
export function historyRecord(s: PlantSession | GardenSnapshot, day: number, t: DayTally | null): HistoryRecord {
  const focus = s.plot.find((p) => p.id === s.focusId) ?? s.plot[0]
  return {
    day,
    id: s.focusId,
    species: s.species,
    seed: focus.seed,
    lsystemProgress: s.lsystemProgress,
    height: s.height,
    waterStatus: s.waterStatus,
    biomass: s.biomass,
    nutrientStatus: s.nutrientStatus,
    weather: t && t.weather,
    growth: t && t.growth,
    limiting: t && t.limiting,
    phenology: s.phenology,
  }
}

/** Append to the ring buffer (a new array; the oldest day is dropped past `capacity`). */
export function appendHistory(history: readonly HistoryRecord[], record: HistoryRecord, capacity = HISTORY_CAPACITY): HistoryRecord[] {
  const keep = history.length >= capacity ? history.slice(history.length - capacity + 1) : history.slice()
  keep.push(record)
  return keep
}

/**
 * The focused plant's own run at the end of the history: from where it was last focused or
 * planted (another plant's days come before that) to the newest record.
 */
export function currentRun(history: readonly HistoryRecord[]): HistoryRecord[] {
  let start = history.length - 1
  const last = history[start]
  while (start > 0) {
    const h = history[start - 1]
    if (h.id !== last.id || h.seed !== last.seed || h.species !== last.species || h.lsystemProgress > history[start].lsystemProgress) break
    start--
  }
  return history.slice(Math.max(0, start))
}

/**
 * A fresh run: what the first load and `reset` give. Slot 0 is the focus; its
 * tissue and soil are the slot's own objects.
 */
export function createPlantSession(origin: PlantOrigin, grid?: SoilGrid): PlantSession & PlantFields {
  const { species, soilProfile, climate = MANUAL_CLIMATE } = origin
  const weather = climate.manual ? origin.weather : climateWeather(climate)
  const plot = createPlot(species, soilProfile, seasonOf(climate))
  const base = {
    ...createSeedling(species, soilProfile),
    species,
    soilProfile,
    weather,
    climate,
    plot,
    focusId: plot[0].id,
    phenology: plot[0].phenology,
    tissue: plot[0].tissue,
    soil: plot[0].soil,
    steps: 0,
    history: [] as HistoryRecord[],
    today: NEW_DAY,
    ecosystem: null,
  }
  const run = origin.ecosystem ? setEcosystem(base, true, grid) : base
  return { ...run, history: [historyRecord(run, 0, null)] }
}

/** Turn the bed into an ecosystem (its soil new, its plants as they are), or back into plants that never meet. */
function setEcosystem<S extends GardenSnapshot>(s: S, on: boolean, grid?: SoilGrid): S {
  if (Boolean(s.ecosystem) === on) return s
  const plot = syncFocus(s.plot, s.focusId, s)
  if (!on) return withFocus({ ...s, ecosystem: null, plot: leaveEcosystem(plot) }, s.focusId)
  // the climate's seed is the root of everything that is left to chance
  return withFocus({ ...s, ecosystem: createEcosystem(plot, s.soilProfile, (s.climate ?? MANUAL_CLIMATE).seed, grid), plot: joinEcosystem(plot) }, s.focusId)
}

/** Focus a plant of the bed (whose slots are in sync): its fields go to the top level, its slice is brought up to date. */
function withFocus<S extends GardenSnapshot>(s: S, id: string): S {
  let target = s.plot.find((p) => p.id === id)!
  let { plot } = s
  if (s.ecosystem) {
    target = { ...target, soil: sliceNow(target, s.ecosystem) }
    plot = plot.map((p) => (p.id === id ? target : p))
  }
  return { ...s, plot, focusId: id, ...focusFields(target) }
}

/** Every plant in the bed (and the focus at the top level) with a new phenology. */
function rephase<S extends GardenSnapshot>(s: S, of: (p: Individual) => PhenologyState): S {
  const plot = syncFocus(s.plot, s.focusId, s).map((p) => ({ ...p, phenology: of(p) }))
  return { ...s, plot, phenology: plot.find((p) => p.id === s.focusId)?.phenology ?? s.phenology }
}

const sameSettings = (a: ClimateSettings, b: ClimateSettings) =>
  a.manual === b.manual &&
  a.preset === b.preset &&
  (Object.keys(a.offsets) as (keyof ClimateSettings['offsets'])[]).every((k) => a.offsets[k] === b.offsets[k])

/**
 * Change the climate's settings. Switching to manual weather stops the calendar and puts every
 * plant back in full leaf (there are no seasons to be dormant in), keeping the weather of that
 * moment as the starting point for the sliders. Switching back resumes the same day and seed,
 * with each plant as one planted that day would be.
 */
function setClimate<S extends GardenSnapshot>(s: S, settings: ClimateSettings): S {
  const before = s.climate ?? MANUAL_CLIMATE
  if (sameSettings(before, settings)) return s
  const { manual, preset, offsets } = settings
  const climate: ClimateState = { ...before, manual, preset, offsets: { ...offsets } }
  if (manual) return before.manual ? { ...s, climate } : rephase({ ...s, climate }, () => IN_LEAF)
  const next = { ...s, climate, weather: climateWeather(climate) }
  if (!before.manual) return next
  const season = seasonOf(climate)
  return rephase(next, (p) => plantedPhenology(phenotypeOf(p).physiology.phenology, season))
}

/**
 * Apply one input. Returns the same object when it changes nothing (focusing the
 * plant already focused, or an id that is not in the bed). Pure.
 *
 * `mirror`: `s` is the page's copy of a session the sim worker runs. Its soil volume lags behind, so
 * watering leaves it alone (and answers with a new object all the same: whether the ground takes the
 * water is for the worker to say).
 */
export function applyPlantEvent<S extends PlantSession>(s: S, ev: PlantEvent, mirror = false): S {
  const next = applyToBed(s, ev, mirror)
  const another = next !== s && (ev.kind === 'species' || ev.kind === 'replant' || next.focusId !== s.focusId)
  return another ? { ...next, today: watchAnother(next.today) } : next
}

/** The date a life event is noted under. */
const dayOf = (s: GardenSnapshot) => (s.climate && !s.climate.manual ? s.climate.day : s.time)

function applyToBed<S extends GardenSnapshot>(s: S, ev: PlantEvent, mirror: boolean): S {
  switch (ev.kind) {
    case 'weather': {
      // weather set by hand takes over from the generator, which would overwrite it on the next step
      const manual = s.climate && !s.climate.manual ? setClimate(s, { ...s.climate, manual: true }) : s
      return { ...manual, weather: { ...ev.weather } }
    }
    case 'climate':
      return setClimate(s, ev.settings)
    case 'species': {
      if (s.species === ev.species) return s
      // the stepper reads `species` from the state it steps, so this is also the swap of every number it lives by
      // (and, in a climate, of its year: an evergreen has no use for an oak's dormancy)
      const { physiology, ecology } = phenotypeOf(ev)
      const next = { ...s, species: ev.species, phenology: plantedPhenology(physiology.phenology, seasonOf(s.climate)) }
      if (!s.ecosystem) return next
      // …and of how long it lives
      const plot = s.plot.map((p) => (p.id === s.focusId ? { ...p, eco: { ...p.eco!, lifespan: createMember(ecology, p.seed).lifespan, ripe: false } } : p))
      return { ...next, plot }
    }
    case 'focus': {
      if (ev.id === s.focusId) return s
      const plot = syncFocus(s.plot, s.focusId, s)
      return plot.some((p) => p.id === ev.id) ? withFocus({ ...s, plot }, ev.id) : s
    }
    case 'replant': {
      const old = s.plot.find((p) => p.id === s.focusId)
      if (!old) return s
      // the same spot and the same seed: replanting gives the same leaves back
      const { id, seed, x, z } = old
      const fresh: Individual = createIndividual({ id, species: ev.species, seed, x, z, soilSeed: soilSeedOf(id) }, s.soilProfile, seasonOf(s.climate))
      if (s.ecosystem) fresh.eco = createMember(phenotypeOf(ev).ecology, seed)
      return withFocus({ ...s, plot: s.plot.map((p) => (p === old ? fresh : p)) }, id)
    }
    case 'soil': {
      const plot = syncFocus(s.plot, s.focusId, s).map((ind) => ({ ...ind, soil: createSoilState(ev.soilProfile, phenotypeOf(ind).roots, soilSeedOf(ind.id) ?? ind.seed) }))
      const { ecosystem: eco, focusId } = s
      const ecosystem = eco && { ...eco, fields: createVolume(eco.grid, ev.soilProfile, eco.seed) }
      return withFocus({ ...s, soilProfile: ev.soilProfile, plot, ecosystem }, focusId)
    }
    case 'ecosystem':
      return setEcosystem(s, ev.on)
    case 'remove': {
      // (only an ecosystem has a bed that can lose a plant, and never its last one)
      if (!s.ecosystem || s.plot.length < 2 || !s.plot.some((p) => p.id === ev.id)) return s
      const garden = { ...s, plot: syncFocus(s.plot, s.focusId, s), ecosystem: s.ecosystem }
      const next = removeMember(garden, ev.id, 'felled', dayOf(s))
      return withFocus(next, ev.id === s.focusId ? nearestTo(garden.plot, ev.id, next.plot).id : s.focusId)
    }
    case 'sow': {
      // (its seed comes from the ecosystem's counters; six plants that never meet have none)
      if (!s.ecosystem || sowProblem(s.plot, ev.x, ev.z)) return s
      return sow({ ...s, ecosystem: s.ecosystem }, ev.species, ev.x, ev.z, seasonOf(s.climate), dayOf(s))
    }
    case 'water': {
      const { ecosystem: eco } = s
      if (!eco || !inGarden(ev.x, ev.z)) return s
      if (mirror) return { ...s }
      const fields = pour(eco.grid, s.soilProfile, eco.seed, eco.fields, ev.x, ev.z, ev.pours)
      // a new `fields` object is also what tells a kernel that keeps the soil elsewhere to fetch it again
      return fields === eco.fields ? s : { ...s, ecosystem: { ...eco, fields } }
    }
  }
}

/** Does applying `ev` to `s` change anything? (What the store journals.) */
export const changes = <S extends PlantSession>(s: S, ev: PlantEvent): boolean => applyPlantEvent(s, ev) !== s

/**
 * `last` and `ev`, made at the same step, as one input, or null: two weather (or two climate) inputs
 * are the later one (dragging a slider between two steps is one input), and two pours on one spot are
 * one of as much water.
 */
function merged(last: PlantEvent, ev: PlantEvent): PlantEvent | null {
  if ((ev.kind === 'weather' || ev.kind === 'climate') && last.kind === ev.kind) return ev
  if (ev.kind === 'water' && last.kind === 'water' && last.x === ev.x && last.z === ev.z) return { ...ev, pours: last.pours + ev.pours }
  return null
}

/**
 * Write `ev` down at `step`. What can be said as one input is ({@link merged}), so the journal grows
 * with the number of steps at which something changed, not with pointer events.
 */
export function journalEvent(journal: PlantJournal, ev: PlantEvent, step: number): PlantJournal {
  const last = journal.events[journal.events.length - 1]
  const both = last && last.step === step ? merged(last, ev) : null
  const entry = { ...(both ?? ev), step } as JournalEntry
  return { origin: journal.origin, events: [...(both ? journal.events.slice(0, -1) : journal.events), entry] }
}

/**
 * One fixed step of the session: the bed (`stepGarden`), the step count, the day's tally, and
 * a history record of it whenever the count completes a day. Pure.
 */
export function stepSession<S extends PlantSession>(s: S, days: number = PLANT_STEP_DAYS, options?: GardenOptions): S {
  const next = stepGarden(s, days, options)
  const steps = s.steps + 1
  // (in an ecosystem the focus moves on by itself when its plant dies)
  const today = tally(next.focusId === s.focusId ? s.today : watchAnother(s.today), next)
  if (steps % STEPS_PER_DAY !== 0) return { ...s, ...next, steps, today }
  return { ...s, ...next, steps, history: appendHistory(s.history, historyRecord(next, steps / STEPS_PER_DAY, today)), today: NEW_DAY }
}

export interface ReplayProgress {
  done: number
  total: number
}

/**
 * Rebuild a session from its journal, `steps` steps in, as a generator: each `yield`
 * hands back progress after `chunk` steps, so a caller can draw a progress bar
 * between chunks; the return value is the session. Each event is applied before the
 * step it is stamped with, which is when the store applied it. Pure (nothing outside
 * the generator is touched).
 */
export function* replayPlantSteps(
  journal: PlantJournal,
  steps: number,
  chunk = STEPS_PER_DAY * 5,
  options?: GardenOptions,
): Generator<ReplayProgress, PlantSession & PlantFields, void> {
  let s = createPlantSession(journal.origin)
  const events = journal.events
  let e = 0
  for (let i = 0; i <= steps; i++) {
    while (e < events.length && events[e].step === i) s = applyPlantEvent(s, events[e++])
    if (i === steps) break
    s = stepSession(s, PLANT_STEP_DAYS, options)
    if ((i + 1) % chunk === 0) yield { done: i + 1, total: steps }
  }
  return s
}

/** {@link replayPlantSteps} run to the end in one go. */
export function replayPlant(journal: PlantJournal, steps: number, options?: GardenOptions): PlantSession & PlantFields {
  const it = replayPlantSteps(journal, steps, Number.MAX_SAFE_INTEGER, options)
  for (;;) {
    const r = it.next()
    if (r.done) return r.value
  }
}
