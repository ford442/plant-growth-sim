import { describe, expect, it } from 'vitest'
import { createClimate } from '../simulation/climate'
import { applyPlantEvent, createPlantSession, stepSession, STEPS_PER_DAY, type PlantSession } from '../simulation/plantSession'
import { readoutGrowth } from './dayWeather'

const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 2, wind: 1 }
const summer = { species: 'oak' as const, soilProfile: 'loam' as const, weather: WEATHER, climate: { ...createClimate(), day: 175 } }
const steps = (s: PlantSession, n: number) => {
  for (let i = 0; i < n; i++) s = stepSession(s)
  return s
}

describe('the Growth readout', () => {
  it('holds still through day and night while the rate itself drops to zero', () => {
    let s = steps(createPlantSession(summer), 3 * STEPS_PER_DAY)
    const yesterday = s.history[3].growth!
    expect(yesterday).toBeGreaterThan(0)
    const rates = new Set<number>()
    for (let i = 0; i < STEPS_PER_DAY - 1; i++) {
      s = stepSession(s)
      rates.add(s.growthRate)
      expect(readoutGrowth(s)).toBe(yesterday)
    }
    expect(Math.min(...rates)).toBe(0)
    expect(Math.max(...rates)).toBeGreaterThan(yesterday)
    expect(readoutGrowth(stepSession(s))).toBe(stepSession(s).history[4].growth)
  })

  it('is today so far until the plant in focus has a whole day', () => {
    const first = steps(createPlantSession(summer), 24)
    expect(readoutGrowth(first)).toBe(first.today.growth)
    // the last record is another plant's, or (same slot, same species) the one that was dug up
    const later = steps(first, STEPS_PER_DAY)
    for (const event of [{ kind: 'focus', id: 'p3' }, { kind: 'replant', species: 'oak' }] as const) {
      const s = steps(applyPlantEvent(later, event), 5)
      expect(s.today.plantSteps).toBe(5)
      expect(readoutGrowth(s)).toBe(s.today.growth)
    }
    // and a seedling planted on the stroke of midnight
    const midnight = steps(first, 24)
    expect(midnight.today.steps).toBe(0)
    expect(readoutGrowth(applyPlantEvent(midnight, { kind: 'replant', species: 'oak' }))).toBe(0)
  })

  it('is the rate as it is under hand-set weather, which has no nights', () => {
    const s = steps(createPlantSession({ ...summer, climate: { ...summer.climate, manual: true } }), STEPS_PER_DAY + 7)
    expect(readoutGrowth(s)).toBe(s.growthRate)
  })
})
