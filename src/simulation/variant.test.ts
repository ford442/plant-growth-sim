import { describe, expect, it } from 'vitest'
import { createClimate, NO_OFFSETS, type ClimateSettings } from './climate'
import {
  applyPlantEvent,
  createPlantSession,
  currentRun,
  journalEvent,
  replayPlant,
  stepSession,
  STEPS_PER_DAY,
  type PlantEvent,
  type PlantJournal,
  type PlantOrigin,
  type PlantSession,
} from './plantSession'
import { isFounder, variantJournal, type FollowedRun, type RunChange } from './variant'

const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 2, wind: 1 }
const byHand: PlantOrigin = { species: 'sunflower', soilProfile: 'loam', weather: WEATHER }
const garden: PlantOrigin = { ...byHand, climate: createClimate(), ecosystem: true }
const settings = (over: Partial<ClimateSettings> = {}): ClimateSettings => ({ manual: false, preset: 'temperate', offsets: NO_OFFSETS, ...over })

/** Live a session: each entry is an input, or a number of days to grow. */
function live(origin: PlantOrigin, ...script: (PlantEvent | number)[]) {
  let s: PlantSession = createPlantSession(origin)
  let journal: PlantJournal = { origin, events: [] }
  for (const it of script) {
    if (typeof it === 'number') {
      for (let i = 0; i < it * STEPS_PER_DAY; i++) s = stepSession(s)
    } else {
      const next = applyPlantEvent(s, it)
      if (next !== s) journal = journalEvent(journal, it, s.steps)
      s = next
    }
  }
  return { s, run: followed(s, journal) }
}
function followed(s: PlantSession, journal: PlantJournal): FollowedRun {
  const [first] = currentRun(s.history)
  return { journal, id: first.id, seed: first.seed, since: first.day, weather: s.weather }
}
const grow = (run: FollowedRun, change: RunChange, s: PlantSession) => replayPlant(variantJournal(run, change), s.steps)

describe('a run with one input changed', () => {
  it('is the live run bit for bit when the input is not changed', () => {
    const { s, run } = live(garden, 3, { kind: 'climate', settings: settings({ offsets: { ...NO_OFFSETS, temperature: 2 } }) }, 2, { kind: 'focus', id: 'p3' }, 4)
    const same: RunChange[] = [
      { input: 'climate', preset: 'temperate' },
      { input: 'soil', soilProfile: 'loam' },
      { input: 'species', species: 'fern' }, // what grows in p3 from the start
    ]
    for (const change of same) expect(variantJournal(run, change), change.input).toBe(run.journal)
    expect(grow(run, same[0], s)).toEqual(s)
    // …and by hand: the slider put where it is
    const hand = live(byHand, { kind: 'weather', weather: { ...WEATHER, wind: 1 } }, 2)
    expect(grow(hand.run, { input: 'weather', key: 'wind', value: 1 }, hand.s)).toEqual(hand.s)
  })

  it('changes the climate all along, however often its sliders were moved, and leaves the rest', () => {
    const push = { ...NO_OFFSETS, precipitation: 0.5 }
    const { s, run } = live(garden, 2, { kind: 'climate', settings: settings({ offsets: push }) }, 6)
    const dry = grow(run, { input: 'climate', preset: 'mediterranean' }, s)
    expect(dry.steps).toBe(s.steps)
    expect(dry.climate).toMatchObject({ preset: 'mediterranean', offsets: push, seed: s.climate.seed, day: s.climate.day })
    expect(dry.history.map((h) => h.day)).toEqual(s.history.map((h) => h.day))
    expect(dry.history[1].weather!.temperature).toBeGreaterThan(s.history[1].weather!.temperature + 2)

    const warm = grow(run, { input: 'offset', key: 'temperature', value: 4 }, s)
    expect(warm.climate.offsets).toEqual({ ...push, temperature: 4 })
    expect(warm.history[1].weather!.temperature).toBeCloseTo(s.history[1].weather!.temperature + 4, 6)
  })

  it('lays the other soil once, at the start', () => {
    const { s, run } = live(byHand, 2, { kind: 'soil', soilProfile: 'volcanic' }, 2)
    const journal = variantJournal(run, { input: 'soil', soilProfile: 'limestone' })
    expect(journal).toEqual({ origin: { ...byHand, soilProfile: 'limestone' }, events: [] })
    expect(replayPlant(journal, s.steps).soilProfile).toBe('limestone')
    // never having changed it is a comparison too
    expect(variantJournal(run, { input: 'soil', soilProfile: 'loam' }).events).toEqual([])
  })

  it('moves one weather slider wherever the weather was set by hand', () => {
    const { s, run } = live(byHand, 1, { kind: 'weather', weather: { ...WEATHER, light: 0.4 } }, 2)
    const cold = grow(run, { input: 'weather', key: 'temperature', value: 12 }, s)
    expect(cold.weather).toEqual({ ...WEATHER, light: 0.4, temperature: 12 })
    expect(cold.height).toBeLessThan(s.height)
    expect(cold.history[1]).toMatchObject({ limiting: 'cold', weather: { temperature: 12, light: 0.85 } })
  })

  it('also when the climate was only switched off, and no slider touched', () => {
    const { s, run } = live(garden, 2, { kind: 'climate', settings: settings({ manual: true }) }, 2)
    const hot = grow(run, { input: 'weather', key: 'temperature', value: 31 }, s)
    expect(hot.weather).toEqual({ ...s.weather, temperature: 31 })
    // the days before the switch had the climate's weather, and still do
    expect(hot.history.slice(0, 3)).toEqual(s.history.slice(0, 3))
  })

  it('plants another species in the followed plant’s place, and no other', () => {
    const { s, run } = live(byHand, 1, { kind: 'replant', species: 'ivy' }, 1, { kind: 'focus', id: 'p2' }, 2)
    const journal = variantJournal(run, { input: 'species', species: 'bamboo' })
    const other = replayPlant(journal, s.steps)
    expect(other.focusId).toBe('p2')
    expect(other.plot.map((p) => p.species)).toEqual(s.plot.map((p) => (p.id === 'p2' ? 'bamboo' : p.species)))
    // the same as the bed would hold had it been planted so
    expect(other.plot[2].age).toBe(s.plot[2].age)
    // of the first slot it is the origin that says, and whatever was picked later
    const first = live(byHand, 1, { kind: 'species', species: 'oak' }, 2)
    expect(variantJournal(first.run, { input: 'species', species: 'rose' })).toEqual({
      origin: { ...byHand, species: 'rose' },
      events: [{ kind: 'species', species: 'rose', step: STEPS_PER_DAY }],
    })
  })

  it('stays on a plant the focus came to by itself', () => {
    // the first plant is felled: the focus goes to its nearest neighbour without an input saying so
    const { s, run } = live(garden, 2, { kind: 'remove', id: 'p0' }, 3)
    expect(s.focusId).not.toBe('p0')
    expect(run.journal.events.some((e) => e.kind === 'focus')).toBe(false)
    const wet = grow(run, { input: 'offset', key: 'precipitation', value: 2 }, s)
    expect(wet.focusId).toBe(s.focusId)
    expect(currentRun(wet.history).map((h) => h.day)).toEqual(currentRun(s.history).map((h) => h.day))
  })

  it('knows the plants every run starts with', () => {
    const { s } = live(byHand)
    expect(s.plot.every((p) => isFounder(p.id, p.seed))).toBe(true)
    expect(isFounder('p7', 1)).toBe(false)
    expect(isFounder('p1', s.plot[2].seed)).toBe(false) // an id given out again
  })
})
