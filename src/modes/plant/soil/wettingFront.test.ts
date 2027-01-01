import { describe, expect, it } from 'vitest'
import { SOIL_COLS, SOIL_DEPTH, SPECIES_ROOTS, createSoilState, stepSoil, type SoilPlant, type SoilState } from '../../../simulation/SoilField'
import { createWettingFront, readWettingFront } from './wettingFront'

const WEATHER = { temperature: 18, light: 0.6, humidity: 0.6, wind: 1 }
const PLANT: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 0.3, growth: 0.5, activity: 0.7, transpiration: 0.3 }
const run = (s: SoilState, rain: number, days: number) => {
  for (let i = 0; i < Math.round(days * 48); i++) s = stepSoil(s, 'loam', { ...WEATHER, precipitation: rain }, PLANT, 1 / 48)
  return s
}

describe('the wetting front', () => {
  it('is not there without rain', () => {
    const front = readWettingFront(run(createSoilState('loam', SPECIES_ROOTS.sunflower, 7), 0, 10), createWettingFront())
    expect(Math.max(...front.strength)).toBe(0)
  })

  it('appears under a storm and moves down the slice as the water drains', () => {
    let s = run(createSoilState('loam', SPECIES_ROOTS.sunflower, 7), 0, 10)
    s = run(s, 8, 0.25)
    const edge = SOIL_COLS - 1 // away from the roots
    const at = () => {
      const f = readWettingFront(s, createWettingFront())
      return { depth: f.depth[edge], strength: f.strength[edge] }
    }
    const first = at()
    expect(first.strength).toBeGreaterThan(0.5)
    expect(first.depth).toBeLessThan(0.6)
    let depth = first.depth
    for (let day = 1; day <= 3; day++) {
      s = run(s, 0, 1)
      const now = at()
      if (now.strength === 0) break
      expect(now.depth).toBeGreaterThan(depth - 1e-3)
      depth = now.depth
    }
    expect(depth).toBeGreaterThan(first.depth + 0.1)
    expect(depth).toBeLessThan(SOIL_DEPTH)
  })
})
