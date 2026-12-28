import { describe, expect, it } from 'vitest'
import { createPlantSession, applyPlantEvent, stepSession, STEPS_PER_DAY, type HistoryRecord, type PlantSession } from '../../../simulation/plantSession'
import { deepFreeze } from '../../../testing/deepFreeze'
import { alongside, chartedRun, growthSeries, lastBeside } from './growthSeries'

const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 2, wind: 1 }
const days = (s: PlantSession, n: number) => {
  for (let i = 0; i < n * STEPS_PER_DAY; i++) s = stepSession(s)
  return s
}
const bed = createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather: WEATHER })

describe('the growth series', () => {
  it('has a value a day, straight from the history', () => {
    const { history, focusId, species } = days(bed, 4)
    deepFreeze(history)
    const g = growthSeries(chartedRun(history, focusId, species))
    expect(g.days).toEqual([0, 1, 2, 3, 4])
    const of = Object.fromEntries(g.measures.map((s) => [s.id, s]))
    expect(of['height'].values).toEqual(history.map((h) => h.height))
    expect(of['biomass'].values).toEqual(history.map((h) => h.biomass))
    expect(of['growth'].values).toEqual([null, ...history.slice(1).map((h) => h.growth)])
    for (const s of g.measures) {
      expect(s.other).toBeUndefined()
      for (const v of s.values) expect(v ?? 0).toBeLessThanOrEqual(s.top)
    }
    expect(of['water'].top).toBe(1) // a share of the whole
  })

  it('puts every day that has one in exactly one lane, and leaves out what never limited', () => {
    let s = days(bed, 2)
    s = days(applyPlantEvent(s, { kind: 'weather', weather: { ...WEATHER, temperature: 8 } }), 2)
    const run = chartedRun(s.history, s.focusId, s.species)
    const { limits } = growthSeries(run)
    expect(limits.length).toBeGreaterThan(0)
    expect(limits.map((l) => l.factor)).not.toContain('wind')
    expect(limits.find((l) => l.factor === 'cold')!.marks.slice(3)).toEqual([true, true])
    run.forEach((h, i) => expect(limits.filter((l) => l.marks[i]).length).toBe(h.limiting === null ? 0 : 1))
  })

  it('starts over with another plant, and waits for its first day', () => {
    const s = applyPlantEvent(days(bed, 2), { kind: 'focus', id: 'p1' })
    expect(chartedRun(s.history, s.focusId, s.species)).toEqual([])
    const later = days(s, 2)
    expect(chartedRun(later.history, later.focusId, later.species).map((h) => h.day)).toEqual([3, 4])
  })

  it('leaves a gap where the days of an older save say nothing', () => {
    const { history } = days(bed, 3)
    const old = history.map((h, i) => (i < 2 ? { ...h, biomass: null, growth: null, limiting: null } : h))
    const { measures } = growthSeries(old)
    expect(measures.find((s) => s.id === 'biomass')!.values.map((v) => v === null)).toEqual([true, true, false, false])
  })

  it('sets a second run beside the first by day, for as long as it has the plant', () => {
    const run = days(bed, 5).history
    const other: HistoryRecord[] = days(bed, 4).history.map((h) => (h.day > 2 ? { ...h, id: 'p4' } : { ...h, height: h.height * 10, limiting: 'wind' }))
    const beside = alongside(run, other)
    expect(beside.map((h) => h && h.day)).toEqual([0, 1, 2, null, null, null])
    expect(lastBeside(beside)).toBe(2)
    const g = growthSeries(run, beside)
    const height = g.measures[0]
    expect(height.other).toEqual([...run.slice(0, 3).map((h) => h.height * 10), null, null, null])
    expect(height.top).toBeGreaterThanOrEqual(run[2].height * 10) // one scale for both
    const wind = g.limits.find((l) => l.factor === 'wind')!
    expect(wind.marks).not.toContain(true)
    expect(wind.other).toEqual([true, true, true, false, false, false])
    expect(lastBeside([null, null])).toBeNull()
  })
})
