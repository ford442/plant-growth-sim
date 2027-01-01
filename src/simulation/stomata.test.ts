/** The leaf's pores: what opens and shuts them, how fast, what they let out and what shutting costs. */
import { describe, expect, it } from 'vitest'
import { deepFreeze, expectNotMutated } from '../testing/deepFreeze'
import { createSeedling, PLANT_STEP_DAYS, stepPlant, type PlantSnapshot } from './clock'
import { createPhysiology, growthFactors, leafState, settledStomata, SPECIES_PHYSIOLOGY, stepPhysiology, stepStomata, transpiration, type PhysiologyWeather } from './physiology'
import type { SpeciesId } from './species'
import { carbonSupply, dryAirClosure, leafWaterStatus, lightOpening, relaxStomata, thirstClosure, transpirationFlux, vapourPressureDeficit } from './stomata'

const SPECIES = Object.keys(SPECIES_PHYSIOLOGY) as SpeciesId[]
const sunflower = SPECIES_PHYSIOLOGY.sunflower.stomata
const MILD: PhysiologyWeather = { temperature: 22, humidity: 0.75, light: 0.9, wind: 1 }
/** A bright, dry, breezy afternoon. */
const AFTERNOON: PhysiologyWeather = { temperature: 31, humidity: 0.15, light: 1, wind: 5 }

describe('the air’s pull', () => {
  it('is the vapour pressure deficit: 3.17 kPa of vapour at 25 °C, none missing when saturated', () => {
    expect(vapourPressureDeficit(25, 0)).toBeCloseTo(3.17, 2)
    expect(vapourPressureDeficit(25, 1)).toBe(0)
    expect(vapourPressureDeficit(35, 0.4)).toBeGreaterThan(2 * vapourPressureDeficit(22, 0.4))
  })
})

describe('what moves the pores', () => {
  it('light opens them, less where the leaf cannot use the CO₂', () => {
    expect(lightOpening(0, 1, sunflower)).toBe(0)
    expect(lightOpening(sunflower.lightSaturation, 1, sunflower)).toBe(1)
    expect(lightOpening(0.2, 1, sunflower)).toBeLessThan(lightOpening(0.5, 1, sunflower))
    expect(lightOpening(1, 0, sunflower)).toBeCloseTo(1 - sunflower.co2Closure, 12)
  })

  it('dry air and thirst close them, each by itself', () => {
    expect(dryAirClosure(sunflower.vpdComfort, sunflower)).toBe(1)
    expect(dryAirClosure(sunflower.vpdComfort + sunflower.vpdHalf, sunflower)).toBeCloseTo(0.5, 12)
    expect(thirstClosure(sunflower.waterOpen, sunflower)).toBe(1)
    expect(thirstClosure(sunflower.waterShut, sunflower)).toBe(0)
  })

  it('for every species: open on a mild day, down to the leak at night, held back by dry air and by drought', () => {
    for (const s of SPECIES) {
      const { leak } = SPECIES_PHYSIOLOGY[s].stomata
      const mild = settledStomata(SPECIES_PHYSIOLOGY[s], MILD, 1)
      expect(mild, s).toBeGreaterThan(0.6)
      expect(settledStomata(SPECIES_PHYSIOLOGY[s], { ...MILD, light: 0 }, 1), s).toBeCloseTo(leak, 5)
      expect(settledStomata(SPECIES_PHYSIOLOGY[s], { ...MILD, humidity: 0.15 }, 1), s).toBeLessThan(mild)
      expect(settledStomata(SPECIES_PHYSIOLOGY[s], MILD, 0.4), s).toBeLessThan(mild)
      expect(settledStomata(SPECIES_PHYSIOLOGY[s], MILD, 0.05), s).toBeCloseTo(leak, 5)
    }
  })

  it('settles where the target is the aperture itself', () => {
    for (const s of SPECIES) {
      const at = settledStomata(SPECIES_PHYSIOLOGY[s], AFTERNOON, 0.9)
      expect(leafState(SPECIES_PHYSIOLOGY[s], AFTERNOON, 0.9, at).target, s).toBeCloseTo(at, 4)
    }
  })
})

describe('the pores take time', () => {
  it('open and close on their own time constants, and never past the target', () => {
    const hour = 1 / 24
    const opened = relaxStomata(0.1, 0.9, sunflower.openMinutes / 1440, sunflower)
    expect(opened).toBeCloseTo(0.9 - 0.8 / Math.E, 12)
    const closed = relaxStomata(0.9, 0.1, sunflower.closeMinutes / 1440, sunflower)
    expect(closed).toBeCloseTo(0.1 + 0.8 / Math.E, 12)
    expect(relaxStomata(0.1, 0.9, 1000 * hour, sunflower)).toBeCloseTo(0.9, 12)
  })

  it('one long step is many short ones', () => {
    let s = 0.2
    for (let i = 0; i < 10; i++) s = relaxStomata(s, 0.8, 0.002, sunflower)
    expect(s).toBeCloseTo(relaxStomata(0.2, 0.8, 0.02, sunflower), 12)
  })

  it('a step into the light opens them part way, and they settle where settledStomata says', () => {
    for (const s of SPECIES) {
      let pores = stepStomata(SPECIES_PHYSIOLOGY[s], MILD, 1, 0.1, PLANT_STEP_DAYS)
      const rest = settledStomata(SPECIES_PHYSIOLOGY[s], MILD, 1)
      expect(pores, s).toBeGreaterThan(0.1)
      expect(pores, s).toBeLessThan(rest)
      for (let i = 0; i < 48; i++) pores = stepStomata(SPECIES_PHYSIOLOGY[s], MILD, 1, pores, PLANT_STEP_DAYS)
      expect(Math.abs(pores - rest), s).toBeLessThan(0.02)
    }
    // the bamboo's grass stomata are the quick ones, the fern's the slow ones
    expect(SPECIES_PHYSIOLOGY.bamboo.stomata.openMinutes).toBeLessThan(SPECIES_PHYSIOLOGY.fern.stomata.openMinutes)
  })
})

describe('what they let out', () => {
  it('conductance × the pull of the air, with the film of still air in series', () => {
    const flux = (stomata: number, vpd: number, wind: number) => transpirationFlux(stomata, vpd, wind, sunflower)
    expect(flux(0, 2, 5)).toBe(0)
    expect(flux(0.5, 2, 1)).toBeCloseTo(2 * flux(0.5, 1, 1), 12)
    expect(flux(1, 1.5, 5)).toBeGreaterThan(flux(1, 1.5, 0))
    // wind matters to open pores; to nearly shut ones the pores are the bottleneck
    expect(flux(1, 1.5, 9) / flux(1, 1.5, 0)).toBeGreaterThan(1.1 * (flux(0.05, 1.5, 9) / flux(0.05, 1.5, 0)))
  })

  it('transpiration scales with the leaves there are, and shutting saves water', () => {
    const open = transpiration(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 0.9, 1)
    expect(transpiration(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 0.9, 0.25)).toBeCloseTo(open / 4, 12)
    expect(transpiration(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 0.2, 1)).toBeLessThan(0.4 * open)
  })

  it('leaves lose water faster than the stem can lift it on a dry afternoon, however wet the soil', () => {
    expect(leafWaterStatus(1, sunflower.xylemCapacity / 2, sunflower)).toBe(1)
    expect(leafWaterStatus(1, sunflower.xylemCapacity * 2, sunflower)).toBeCloseTo(0.5, 12)
    const settled = settledStomata(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 1)
    expect(leafState(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 1, settled).water).toBeLessThan(0.85)
    expect(leafState(SPECIES_PHYSIOLOGY.sunflower, MILD, 1, settledStomata(SPECIES_PHYSIOLOGY.sunflower, MILD, 1)).water).toBeGreaterThan(0.95)
  })
})

describe('what shutting costs', () => {
  it('nothing while they are as open as the light asks, then ever more', () => {
    expect(carbonSupply(0.8, 0.6)).toBe(1)
    expect(carbonSupply(0, 0.6)).toBe(0)
    const loss = (r: number) => 1 - carbonSupply(r, 1)
    expect(loss(0.9)).toBeLessThan(0.1)
    expect(loss(0.2) - loss(0.3)).toBeGreaterThan(loss(0.8) - loss(0.9))
  })

  it('takes less growth than water: half-shut pores save more than they cost', () => {
    const cost = carbonSupply(0.5, 1)
    const water = transpirationFlux(0.5, 2, 3, sunflower) / transpirationFlux(1, 2, 3, sunflower)
    expect(water).toBeLessThan(cost)
  })

  it('is what limits a watered sunflower on a dry afternoon, and nobody at night', () => {
    const f = growthFactors(SPECIES_PHYSIOLOGY.sunflower, AFTERNOON, 1, 1)
    expect(f.limiting).toBe('stomatal')
    expect(f.stomatal).toBeLessThan(0.85)
    expect(f.water).toBe(1)
    expect(growthFactors(SPECIES_PHYSIOLOGY.sunflower, { ...AFTERNOON, light: 0 }, 1, 1).limiting).toBe('dark')
  })

  it('open pores grow and shut ones do not, everything else the same', () => {
    const plant = { ...createPhysiology(SPECIES_PHYSIOLOGY.oak), waterStatus: 1 }
    const grown = (stomata: number) => stepPhysiology(SPECIES_PHYSIOLOGY.oak, { ...plant, stomata }, MILD, PLANT_STEP_DAYS).biomass - plant.biomass
    expect(grown(0)).toBe(0)
    expect(grown(0.3)).toBeGreaterThan(0)
    expect(grown(0.9)).toBeGreaterThan(grown(0.3))
  })
})

describe('through the plant step', () => {
  const start = (weather: PhysiologyWeather, precipitation: number): PlantSnapshot => ({
    species: 'sunflower',
    soilProfile: 'loam',
    weather: { ...weather, precipitation },
    ...createSeedling('sunflower', 'loam'),
  })
  const run = (s: PlantSnapshot, days: number) => {
    for (let i = 0; i < Math.round(days / PLANT_STEP_DAYS); i++) s = stepPlant(s)
    return s
  }

  it('drives the soil’s demand: dark stops it, and a dry wind raises it', () => {
    const day = run(start(MILD, 5), 5)
    const night = run({ ...day, weather: { ...day.weather, light: 0 } }, 0.5)
    expect(night.stomata).toBeLessThan(0.1)
    expect(night.soil.demand).toBeLessThan(0.2 * day.soil.demand)
    const wind = run({ ...day, weather: { ...day.weather, humidity: 0.4, wind: 6 } }, 0.5)
    expect(wind.soil.demand).toBeGreaterThan(1.3 * day.soil.demand)
  })

  it('a long drought shuts them, and rain opens them again', () => {
    const wet = run(start({ ...MILD, temperature: 28, humidity: 0.4, wind: 4 }, 6), 40)
    const dry = run({ ...wet, weather: { ...wet.weather, precipitation: 0 } }, 60)
    expect(dry.soil.supply).toBeLessThan(0.8)
    expect(dry.stomata).toBeLessThan(0.7 * wet.stomata)
    const again = run({ ...dry, weather: wet.weather }, 10)
    expect(again.stomata).toBeGreaterThan(0.9 * wet.stomata)
  })

  it('leaves its input alone', () => {
    const weather = deepFreeze({ ...AFTERNOON })
    const plant = deepFreeze(createPhysiology(SPECIES_PHYSIOLOGY.rose))
    const next = stepPhysiology(SPECIES_PHYSIOLOGY.rose, plant, weather, PLANT_STEP_DAYS)
    expect(next.stomata).not.toBe(plant.stomata)
    const snapshot = deepFreeze(start(AFTERNOON, 3))
    stepPlant(snapshot)
    expectNotMutated(snapshot)
  })
})
