/**
 * "The same run, but…": the journal of a run with one input changed, for a side-by-side
 * comparison (pure). The changed run is then grown by the ordinary `replayPlant`, so it needs no
 * second clock and cannot drift from how the first was grown.
 *
 * A change holds from the first day to the last. It is made to the origin *and* to every later
 * input of its kind: a climate event carries all the settings, so a preset changed only at the
 * start would be undone by the next touch of an offset slider. Every other input stays as it was,
 * at the step it was made.
 */
import type { ClimateOffsets, ClimatePresetId, ClimateSettings } from './climate'
import { BED_LAYOUT, slotSeed } from './plot'
import { STEPS_PER_DAY, type JournalEntry, type PlantJournal } from './plantSession'
import type { SoilProfileId } from './SoilField'
import type { SpeciesId } from './species'
// type-only (erased at build time)
import type { WeatherState } from '../stores/simStore'

export type RunChange =
  | { input: 'climate'; preset: ClimatePresetId }
  | { input: 'soil'; soilProfile: SoilProfileId }
  /** The followed plant is of another species, from the first day. */
  | { input: 'species'; species: SpeciesId }
  /** Push the climate (`ClimateState.offsets`). */
  | { input: 'offset'; key: keyof ClimateOffsets; value: number }
  /** Wherever the weather is set by hand. */
  | { input: 'weather'; key: keyof WeatherState; value: number }

/** The run being compared with: whose curves they are, and since when. */
export interface FollowedRun {
  journal: PlantJournal
  /** The focused plant. */
  id: string
  seed: number
  /** The first day of its history (`currentRun`). */
  since: number
  /** The weather as it is now. */
  weather: WeatherState
}

/**
 * Was this plant there on the first day? Only those can be compared: what comes up later, and
 * under which id, is different in every run.
 */
export const isFounder = (id: string, seed: number): boolean => BED_LAYOUT.some((_, slot) => id === `p${slot}` && seed === slotSeed(slot))

/** `run`'s journal with `change` made to it: the same object if it changes nothing. */
export function variantJournal(run: FollowedRun, change: RunChange): PlantJournal {
  const next = changed(run, change)
  return JSON.stringify(next) === JSON.stringify(run.journal) ? run.journal : follow(run, next)
}

const lastIndexOf = (events: readonly JournalEntry[], ...kinds: JournalEntry['kind'][]): number =>
  events.reduce((found, e, i) => (kinds.includes(e.kind) ? i : found), -1)

function changed(run: FollowedRun, change: RunChange): PlantJournal {
  const { origin, events } = run.journal
  switch (change.input) {
    case 'climate':
      return withClimate(run.journal, (c) => ({ ...c, preset: change.preset }))
    case 'offset':
      return withClimate(run.journal, (c) => ({ ...c, offsets: { ...c.offsets, [change.key]: change.value } }))
    case 'soil':
      // (laid at the start, so it is not laid again: that would renew every root zone)
      return { origin: { ...origin, soilProfile: change.soilProfile }, events: events.filter((e) => e.kind !== 'soil') }
    case 'species':
      return withSpecies(run, change.species)
    case 'weather':
      return withWeather(run, (w) => ({ ...w, [change.key]: change.value }))
  }
}

function withClimate({ origin, events }: PlantJournal, edit: <C extends ClimateSettings>(c: C) => C): PlantJournal {
  return {
    origin: origin.climate ? { ...origin, climate: edit(origin.climate) } : origin,
    events: events.map((e) => (e.kind === 'climate' ? { ...e, settings: edit(e.settings) } : e)),
  }
}

function withWeather({ journal, weather }: FollowedRun, edit: (w: WeatherState) => WeatherState): PlantJournal {
  const events = journal.events.map((e) => (e.kind === 'weather' ? { ...e, weather: edit(e.weather) } : e))
  // the climate switched off and no slider moved since: the weather of that moment has stood until now
  const last = lastIndexOf(events, 'weather', 'climate')
  const off = events[last]
  if (off?.kind === 'climate' && off.settings.manual) events.splice(last + 1, 0, { kind: 'weather', weather: edit(weather), step: off.step })
  return { origin: { ...journal.origin, weather: edit(journal.origin.weather) }, events }
}

const FIRST = 'p0'

function withSpecies({ journal, id, since }: FollowedRun, species: SpeciesId): PlantJournal {
  const { origin } = journal
  const lastFocus = lastIndexOf(journal.events, 'focus')
  let focus = FIRST
  const events = journal.events.map((e, i): JournalEntry => {
    if (e.kind === 'focus') focus = e.id
    if (e.kind !== 'species' && e.kind !== 'replant') return e
    // (the focus also moves on by itself, when its plant dies: then only the days tell)
    const its = focus === id || (i > lastFocus && e.step > (since - 1) * STEPS_PER_DAY)
    return its ? { ...e, species } : e
  })
  if (id === FIRST) return { origin: { ...origin, species }, events }
  const start = BED_LAYOUT.find((_, slot) => id === `p${slot}`)?.species
  if (start === species) return { origin, events }
  // planted in its own slot before the first step, and the focus put back
  const first: JournalEntry[] = [
    { kind: 'focus', id, step: 0 },
    { kind: 'replant', species, step: 0 },
    { kind: 'focus', id: FIRST, step: 0 },
  ]
  return { origin, events: [...first, ...events] }
}

/**
 * If the focus came to this plant by itself, when another died, it may not in the changed run:
 * then it is put on it on the same day.
 */
function follow({ journal, id, since }: FollowedRun, next: PlantJournal): PlantJournal {
  const last = journal.events[lastIndexOf(journal.events, 'focus')]
  if ((last?.kind === 'focus' ? last.id : FIRST) === id) return next
  const step = since * STEPS_PER_DAY
  const at = next.events.findIndex((e) => e.step > step)
  const events = [...next.events]
  events.splice(at < 0 ? events.length : at, 0, { kind: 'focus', id, step })
  return { origin: next.origin, events }
}
