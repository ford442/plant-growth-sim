import { describe, expect, it } from 'vitest'
import { advanceClock } from './clock'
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
