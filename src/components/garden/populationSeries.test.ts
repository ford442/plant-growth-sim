import { describe, expect, it } from 'vitest'
import { MAX_POINTS, populationSeries, thin, yearly } from './populationSeries'

const census = Array.from({ length: 1000 }, (_, i) => ({ day: i * 10, counts: [i % 3, 1, 0, 0, i > 500 ? 2 : 0, 0] }))

describe('the population chart’s data', () => {
  it('keeps the species that were ever there, in a fixed order', () => {
    expect(populationSeries(census).map((s) => s.species)).toEqual(['sunflower', 'oak', 'bamboo'])
    expect(populationSeries(census.slice(0, 10)).map((s) => s.species)).toEqual(['sunflower', 'oak'])
  })

  it('thins a long census evenly and keeps the newest count', () => {
    const t = thin(census)
    expect(t.length).toBeLessThanOrEqual(MAX_POINTS)
    expect(t.at(-1)).toBe(census.at(-1))
    expect(new Set(t.slice(1).map((c, i) => c.day - t[i].day)).size).toBe(1)
    expect(thin(census.slice(0, 5))).toEqual(census.slice(0, 5))
  })

  it('has one row a year', () => {
    const rows = yearly(census)
    expect(rows.map((r) => r.year)).toEqual(Array.from({ length: 28 }, (_, i) => i))
    expect(rows[1].counts).toBe(census[37].counts)
  })
})
