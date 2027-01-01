import { describe, expect, it } from 'vitest'
import { createSoilState, SOIL_PROFILE_IDS, SPECIES_ROOTS, stepSoil, type SoilPlant, type SoilState, type SoilWeather } from '../SoilField'
import { scratch } from './scratch'

const rain: SoilWeather = { temperature: 22, humidity: 0.6, light: 0.8, precipitation: 2, wind: 1 }
const dry: SoilWeather = { temperature: 34, humidity: 0.2, light: 1, precipitation: 0, wind: 2 }
const plant: SoilPlant = { root: SPECIES_ROOTS.sunflower, biomass: 0.8, growth: 0.8, activity: 0.7, transpiration: 0.8 }

/** Garbage in every scratch buffer, as if another soil had just been stepped. */
function poison() {
  for (const [key, buffer] of Object.entries(scratch)) buffer.fill(key === 'nodule' ? 7 : Number.NaN)
}

describe('soil scratch buffers', () => {
  // the reason the simulation tests can share a worker (vitest.config.ts)
  it.each(SOIL_PROFILE_IDS)('%s: what a call leaves in them cannot reach the next one', (profile) => {
    let clean: SoilState = createSoilState(profile, SPECIES_ROOTS.sunflower)
    let dirty: SoilState = clean
    for (let i = 0; i < 120; i++) {
      const weather = Math.floor(i / 20) % 2 === 0 ? rain : dry
      clean = stepSoil(clean, profile, weather, plant, 0.25)
      poison()
      dirty = stepSoil(dirty, profile, weather, plant, 0.25)
      expect(dirty).toEqual(clean)
    }
  })
})
