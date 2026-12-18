/**
 * The plant session as a function of its inputs (pure — no Three.js, no store imports).
 *
 * Everything that changes the bed is one of a handful of inputs: the weather, the
 * species picker, the focus, a replant and the soil profile, plus `reset`, which
 * starts a new run from an *origin*. The store does each of them through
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
 * to frames, so a replay rebuilds the same history too. The timeline scrubber and the
 * GLB time-lapse read it; nothing in the simulation does.
 */
import { createSeedling, PLANT_STEP_DAYS, type PlantFields } from './clock'
import { createPlot, focusFields, plantIndividual, stepGarden, syncFocus, type GardenSnapshot } from './plot'
import { createSoilState, type SoilProfileId } from './SoilField'
import type { SpeciesId } from './species'
// type-only (erased at build time)
import type { WeatherState } from '../stores/simStore'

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
  weather: WeatherState
}

/** What a run starts from: `reset` (or the first load) with these. */
export interface PlantOrigin {
  species: SpeciesId
  soilProfile: SoilProfileId
  weather: WeatherState
}

/** One input to the bed. Applied between steps, never inside one. */
export type PlantEvent =
  | { kind: 'weather'; weather: WeatherState }
  | { kind: 'species'; species: SpeciesId }
  | { kind: 'focus'; id: string }
  | { kind: 'replant'; species: SpeciesId }
  | { kind: 'soil'; soilProfile: SoilProfileId }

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
}

/** The focused plant now, as a history record for `day`. */
export function historyRecord(s: PlantSession | GardenSnapshot, day: number): HistoryRecord {
  const focus = s.plot.find((p) => p.id === s.focusId) ?? s.plot[0]
  return {
    day,
    id: s.focusId,
    species: s.species,
    seed: focus.seed,
    lsystemProgress: s.lsystemProgress,
    height: s.height,
    waterStatus: s.waterStatus,
    weather: s.weather,
  }
}

/** Append to the ring buffer (a new array; the oldest day is dropped past `capacity`). */
export function appendHistory(history: readonly HistoryRecord[], record: HistoryRecord, capacity = HISTORY_CAPACITY): HistoryRecord[] {
  const keep = history.length >= capacity ? history.slice(history.length - capacity + 1) : history.slice()
  keep.push(record)
  return keep
}

/**
 * A fresh run: what the first load and `reset` give. Slot 0 is the focus; its
 * tissue and soil are the slot's own objects.
 */
export function createPlantSession(origin: PlantOrigin): PlantSession & PlantFields {
  const { species, soilProfile, weather } = origin
  const plot = createPlot(species, soilProfile)
  const base = {
    ...createSeedling(species, soilProfile),
    species,
    soilProfile,
    weather,
    plot,
    focusId: plot[0].id,
    tissue: plot[0].tissue,
    soil: plot[0].soil,
    steps: 0,
    history: [] as HistoryRecord[],
  }
  return { ...base, history: [historyRecord(base, 0)] }
}

/**
 * Apply one input. Returns the same object when it changes nothing (focusing the
 * plant already focused, or an id that is not in the bed). Pure.
 */
export function applyPlantEvent<S extends GardenSnapshot>(s: S, ev: PlantEvent): S {
  switch (ev.kind) {
    case 'weather':
      return { ...s, weather: { ...ev.weather } }
    case 'species':
      // the stepper reads `species` from the state it steps, so this is also the swap of the physiology table
      return s.species === ev.species ? s : { ...s, species: ev.species }
    case 'focus': {
      if (ev.id === s.focusId) return s
      const plot = syncFocus(s.plot, s.focusId, s)
      const target = plot.find((p) => p.id === ev.id)
      if (!target) return s
      return { ...s, plot, focusId: ev.id, ...focusFields(target) }
    }
    case 'replant': {
      const slot = s.plot.findIndex((p) => p.id === s.focusId)
      if (slot < 0) return s
      const fresh = plantIndividual(slot, ev.species, s.soilProfile)
      return { ...s, plot: s.plot.map((p, i) => (i === slot ? fresh : p)), ...focusFields(fresh) }
    }
    case 'soil': {
      const plot = syncFocus(s.plot, s.focusId, s).map((ind, slot) => ({
        ...ind,
        soil: createSoilState(ev.soilProfile, ind.species, slot === 0 ? undefined : ind.seed),
      }))
      return { ...s, soilProfile: ev.soilProfile, plot, soil: plot.find((ind) => ind.id === s.focusId)!.soil }
    }
  }
}

/** Does applying `ev` to `s` change anything? (What the store journals.) */
export const changes = <S extends GardenSnapshot>(s: S, ev: PlantEvent): boolean => applyPlantEvent(s, ev) !== s

/**
 * Write `ev` down at `step`. Two weather inputs at the same step collapse into the
 * later one (dragging a slider between two steps is one input), so the journal grows
 * with the number of steps at which something changed, not with pointer events.
 */
export function journalEvent(journal: PlantJournal, ev: PlantEvent, step: number): PlantJournal {
  const entry = { ...ev, step } as JournalEntry
  const last = journal.events[journal.events.length - 1]
  const events =
    last && last.kind === 'weather' && ev.kind === 'weather' && last.step === step
      ? [...journal.events.slice(0, -1), entry]
      : [...journal.events, entry]
  return { origin: journal.origin, events }
}

/**
 * One fixed step of the session: the bed (`stepGarden`), the step count, and a
 * history record whenever the count completes a day. Pure.
 */
export function stepSession<S extends PlantSession>(s: S, days: number = PLANT_STEP_DAYS): S {
  const next = stepGarden(s, days)
  const steps = s.steps + 1
  const history = steps % STEPS_PER_DAY === 0 ? appendHistory(s.history, historyRecord(next, steps / STEPS_PER_DAY)) : s.history
  return { ...s, ...next, steps, history }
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
): Generator<ReplayProgress, PlantSession & PlantFields, void> {
  let s = createPlantSession(journal.origin)
  const events = journal.events
  let e = 0
  for (let i = 0; i <= steps; i++) {
    while (e < events.length && events[e].step === i) s = applyPlantEvent(s, events[e++])
    if (i === steps) break
    s = stepSession(s)
    if ((i + 1) % chunk === 0) yield { done: i + 1, total: steps }
  }
  return s
}

/** {@link replayPlantSteps} run to the end in one go. */
export function replayPlant(journal: PlantJournal, steps: number): PlantSession & PlantFields {
  const it = replayPlantSteps(journal, steps, Number.MAX_SAFE_INTEGER)
  for (;;) {
    const r = it.next()
    if (r.done) return r.value
  }
}
