import { describe, expect, it } from 'vitest'
import { advanceClock } from './clock'
import { createClimate } from './climate'
import {
  appendHistory,
  applyPlantEvent,
  createPlantSession,
  HISTORY_CAPACITY,
  journalEvent,
  replayPlant,
  stepSession,
  STEPS_PER_DAY,
  type HistoryRecord,
  type PlantJournal,
  type PlantSession,
} from './plantSession'
import { deepFreeze, expectNotMutated } from '../testing/deepFreeze'

const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 2, wind: 1 }
const origin = { species: 'sunflower' as const, soilProfile: 'loam' as const, weather: WEATHER }

describe('history', () => {
  it('records the focused plant once per simulated day, keyed to the step count', () => {
    let s: PlantSession = createPlantSession(origin)
    expect(s.history.map((h) => h.day)).toEqual([0])
    for (let i = 0; i < 2 * STEPS_PER_DAY + 5; i++) s = stepSession(s)
    expect(s.history.map((h) => h.day)).toEqual([0, 1, 2])
    expect(s.history[2]).toMatchObject({ id: s.focusId, species: 'sunflower', seed: s.plot[0].seed })
  })

  it('is the same however the frames were cut and whatever the speed', () => {
    const runAt = (speed: number, dt: number, frames: number) => {
      let s: PlantSession = createPlantSession(origin)
      let acc = 0
      for (let i = 0; i < frames; i++) {
        const r = advanceClock(s, stepSession, acc, { dt, speed, playing: true })
        s = r.state
        acc = r.accumulator
      }
      return s
    }
    // 3 days at 3 d/s in 0.1 s frames, and at 0.5 d/s in 1/60 s frames (both are 144 steps)
    const fast = runAt(3, 0.1, 10)
    const slow = runAt(0.5, 1 / 60, 360)
    expect(fast.steps).toBe(slow.steps)
    expect(fast.history).toEqual(slow.history)
  })

  describe('what a day came to', () => {
    // midnight on 25 June of a seeded summer
    const summer = { species: 'oak' as const, soilProfile: 'loam' as const, weather: WEATHER, climate: { ...createClimate(), day: 175 } }
    const steps = (s: PlantSession, n: number) => {
      for (let i = 0; i < n; i++) s = stepSession(s)
      return s
    }

    it('is the whole day, not the midnight that ends it', () => {
      let s: PlantSession = createPlantSession(summer)
      expect(s.history[0]).toMatchObject({ weather: null, growth: null, limiting: null })
      for (let day = 1; day <= 10; day++) {
        const before = s.biomass
        const seen: PlantSession['weather'][] = []
        for (let i = 0; i < STEPS_PER_DAY; i++) {
          s = stepSession(s)
          seen.push(s.weather)
        }
        expect(s.weather.light).toBe(0)
        const h = s.history[day]
        for (const k of ['temperature', 'humidity', 'light', 'precipitation', 'wind'] as const) {
          expect(h.weather![k]).toBeCloseTo(seen.reduce((sum, w) => sum + w[k], 0) / STEPS_PER_DAY, 10)
        }
        expect(h.weather!.light).toBeGreaterThan(0.05)
        // the mean rate over a day is what the plant gained in it
        expect(h.growth).toBeCloseTo(s.biomass - before, 12)
        expect(h.growth).toBeGreaterThan(0)
      }
      // a bright day in June is not "dark" because it had a night
      expect(s.history.filter((h) => h.limiting === 'dark').length).toBeLessThan(5)
    })

    it('is exactly the weather it had under hand-set weather, and names what held growth back', () => {
      const cold = { ...WEATHER, temperature: 8 }
      const s = createPlantSession({ ...origin, weather: cold })
      const end = steps(s, STEPS_PER_DAY)
      expect(end.history[1].weather).toEqual(cold)
      expect(end.history[1].limiting).toBe('cold')
      expect(end.history[1].growth).toBeCloseTo(end.biomass - s.biomass, 12)
    })

    it('covers the part of the day another plant was in focus, under the whole day’s weather', () => {
      const s = steps(createPlantSession(summer), 20)
      const moved = applyPlantEvent(s, { kind: 'focus', id: 'p3' })
      expect(moved.today).toMatchObject({ steps: 20, plantSteps: 0, growth: 0, weather: s.today.weather })
      const before = moved.biomass
      const end = steps(moved, STEPS_PER_DAY - 20)
      expect(end.history[1].id).toBe('p3')
      expect(end.history[1].growth).toBeCloseTo((end.biomass - before) / (1 - 20 / STEPS_PER_DAY), 12)
      expect(end.history[1].weather).toEqual(steps(s, STEPS_PER_DAY - 20).history[1].weather)
      // replanting the slot starts the plant's part over too, though its id stays
      expect(applyPlantEvent(s, { kind: 'replant', species: 'oak' }).today.plantSteps).toBe(0)
    })
  })

  it('is a ring buffer: the oldest day falls off', () => {
    const rec = (day: number) => ({ day }) as HistoryRecord
    let h: HistoryRecord[] = []
    for (let d = 0; d < HISTORY_CAPACITY + 10; d++) h = appendHistory(h, rec(d))
    expect(h).toHaveLength(HISTORY_CAPACITY)
    expect(h[0].day).toBe(10)
    expect(h[h.length - 1].day).toBe(HISTORY_CAPACITY + 9)
  })
})

describe('inputs and the journal', () => {
  it('hands the same state back for an input that changes nothing', () => {
    const s = createPlantSession(origin)
    expect(applyPlantEvent(s, { kind: 'focus', id: s.focusId })).toBe(s)
    expect(applyPlantEvent(s, { kind: 'focus', id: 'nope' })).toBe(s)
    expect(applyPlantEvent(s, { kind: 'species', species: 'sunflower' })).toBe(s)
  })

  it('does not mutate its input', () => {
    const s = createPlantSession(origin)
    const frozen = deepFreeze(s)
    applyPlantEvent(frozen, { kind: 'replant', species: 'oak' })
    applyPlantEvent(frozen, { kind: 'soil', soilProfile: 'volcanic' })
    applyPlantEvent(frozen, { kind: 'focus', id: 'p3' })
    stepSession(frozen)
    expectNotMutated(frozen)
  })

  it('collapses weather inputs at one step, and keeps them apart across steps', () => {
    let j: PlantJournal = { origin, events: [] }
    j = journalEvent(j, { kind: 'weather', weather: { ...WEATHER, wind: 2 } }, 5)
    j = journalEvent(j, { kind: 'weather', weather: { ...WEATHER, wind: 3 } }, 5)
    j = journalEvent(j, { kind: 'focus', id: 'p1' }, 5)
    j = journalEvent(j, { kind: 'weather', weather: { ...WEATHER, wind: 4 } }, 5)
    j = journalEvent(j, { kind: 'weather', weather: { ...WEATHER, wind: 5 } }, 6)
    expect(j.events.map((e) => [e.kind, e.step])).toEqual([
      ['weather', 5],
      ['focus', 5],
      ['weather', 5],
      ['weather', 6],
    ])
    expect(j.events[0]).toMatchObject({ weather: { wind: 3 } })
  })

  it('replays to the same bed as applying the inputs live, step for step', () => {
    let live = createPlantSession(origin)
    let journal: PlantJournal = { origin, events: [] }
    const input = (ev: Parameters<typeof applyPlantEvent>[1]) => {
      const next = applyPlantEvent(live, ev)
      if (next !== live) journal = journalEvent(journal, ev, live.steps)
      live = next
    }
    const step = (n: number) => {
      for (let i = 0; i < n; i++) live = stepSession(live)
    }
    input({ kind: 'weather', weather: { ...WEATHER, temperature: 30 } }) // before the first step
    step(40)
    input({ kind: 'focus', id: 'p3' })
    input({ kind: 'replant', species: 'bamboo' })
    step(13)
    input({ kind: 'soil', soilProfile: 'limestone' })
    input({ kind: 'species', species: 'ivy' })
    step(60)
    input({ kind: 'weather', weather: { ...WEATHER, light: 0.2 } }) // after the last step
    expect(replayPlant(journal, live.steps)).toEqual(live)
  })
})
