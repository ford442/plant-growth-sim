import { beforeEach, describe, expect, it } from 'vitest'
import { BED_LAYOUT, createPlot, focusSeed, slotSeed, stepGarden, stepIndividual, type GardenSnapshot } from './plot'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { stemMetrics } from './TissueGrowth'
import { createSoilState, soilMetrics } from './SoilField'
import { PLANT_STEP_DAYS, PLANT_STEPS_PER_CRYSTAL_STEP, CRYSTAL_STEP_DAYS } from './clock'
import { createCrystalState, stepCrystal } from './CrystalGrowth'
import { GEMSTONE_PRESETS } from './GemstonePresets'
import { deepFreeze, expectNotMutated } from '../testing/deepFreeze'

const sim = () => useSimStore.getState()
const DRY = { temperature: 22, humidity: 0.5, light: 0.9, precipitation: 0, wind: 1 }
const WET = { ...DRY, precipitation: 6 }

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(1)
  sim().reset()
  sim().resetCrystal() // the crystal is not the plant's: reset() leaves it, and its cadence counts from here
})

describe('the bed', () => {
  it('holds 3–7 individuals of mixed species with stable, distinct seeds', () => {
    const plot = createPlot()
    expect(plot.length).toBeGreaterThanOrEqual(3)
    expect(plot.length).toBeLessThanOrEqual(7)
    expect(new Set(plot.map((p) => p.species)).size).toBeGreaterThan(3)
    expect(new Set(plot.map((p) => p.seed)).size).toBe(plot.length)
    expect(createPlot().map((p) => p.seed)).toEqual(plot.map((p) => p.seed))
    expect(plot.map((p) => p.seed)).toEqual(BED_LAYOUT.map((_, i) => slotSeed(i)))
  })

  it('steps every individual once per fixed step, purely', () => {
    const s = sim()
    const snap = deepFreeze({ ...s } as unknown as GardenSnapshot)
    const next = stepGarden(snap, PLANT_STEP_DAYS)
    for (const [i, ind] of next.plot.entries()) {
      expect(ind.age).toBeCloseTo(snap.plot[i].age + PLANT_STEP_DAYS, 9)
      expect(ind.height).toBeGreaterThanOrEqual(snap.plot[i].height)
    }
    expectNotMutated(snap) // the soil's typed arrays cannot be frozen, so check them byte for byte
  })

  it('individuals of different species diverge under one weather', () => {
    sim().setWeather(WET)
    for (let i = 0; i < 300; i++) sim().tick(0.1) // 30 days
    const heights = sim().plot.map((p) => p.height / p.lsystemProgress)
    expect(new Set(heights.map((h) => h.toFixed(4))).size).toBe(heights.length)
  })

  it('rain reaches every individual through the soil and the kernel', () => {
    sim().setWeather(DRY)
    for (let i = 0; i < 600; i++) sim().tick(0.1) // 60 days
    const dry = sim().plot.map((p) => p.waterStatus)
    const dryMoisture = sim().plot.map((p) => soilMetrics(p.soil).rootZoneMoisture)
    const dryRings = sim().plot.map((p) => stemMetrics(p.tissue).xylemRadius)
    sim().reset()
    sim().setWeather(WET)
    for (let i = 0; i < 600; i++) sim().tick(0.1) // 60 days
    const wet = sim().plot.map((p) => p.waterStatus)
    wet.forEach((w, i) => expect(w).toBeGreaterThan(dry[i]))
    sim().plot.forEach((p, i) => {
      expect(soilMetrics(p.soil).rootZoneMoisture).toBeGreaterThan(dryMoisture[i])
      expect(stemMetrics(p.tissue).xylemRadius).toBeGreaterThan(dryRings[i])
    })
  }, 20000)

  it('the focused slot mirrors the top-level plant after every tick', () => {
    for (let i = 0; i < 50; i++) sim().tick(0.1)
    const s = sim()
    const f = s.plot.find((p) => p.id === s.focusId)!
    expect(f.age).toBe(s.age)
    expect(f.height).toBe(s.height)
    expect(f.waterStatus).toBe(s.waterStatus)
    expect(f.tissue).toBe(s.tissue)
    expect(f.soil).toBe(s.soil)
  })

  it('switching focus loads that individual without moving time', () => {
    for (let i = 0; i < 50; i++) sim().tick(0.1)
    const before = sim()
    const other = before.plot[1]
    sim().setFocus(other.id)
    const s = sim()
    expect(s.focusId).toBe(other.id)
    expect(s.species).toBe(other.species)
    expect(s.age).toBe(other.age)
    expect(s.height).toBe(other.height)
    expect(s.tissue).toBe(other.tissue)
    expect(s.soil).toBe(other.soil)
    expect(s.time).toBe(before.time)
    // the old focus kept its state in its slot
    expect(s.plot[0].height).toBe(before.height)
  })

  it('replanting the focus leaves the rest of the bed growing', () => {
    for (let i = 0; i < 50; i++) sim().tick(0.1)
    const before = sim().plot
    sim().replantFocus('oak')
    const s = sim()
    expect(s.species).toBe('oak')
    expect(s.age).toBe(0)
    expect(s.plot[0].species).toBe('oak')
    expect(s.plot.slice(1)).toEqual(before.slice(1))
  })

  it('steps every root zone, regardless of which plant is selected', () => {
    const before = sim() as unknown as GardenSnapshot
    const next = stepGarden(before, PLANT_STEP_DAYS)
    sim().setFocus(before.plot[1].id)
    const other = stepGarden(sim() as unknown as GardenSnapshot, PLANT_STEP_DAYS)
    expect(other.plot).toEqual(next.plot)
    expect(other.time).toBe(next.time)
    for (const ind of next.plot) {
      expect(ind.soil.t).toBeCloseTo(PLANT_STEP_DAYS, 10)
      expect(ind.soil.uptake).toBeGreaterThan(0)
    }
    expect(new Set(next.plot.map((p) => p.soil.water)).size).toBe(next.plot.length)
  })

  it('a step is one fixed quantum for every individual, whichever one is focused', () => {
    const initial = sim() as unknown as GardenSnapshot
    const actual = stepGarden(initial, PLANT_STEP_DAYS)
    sim().setFocus(initial.plot[1].id)
    const other = stepGarden(sim() as unknown as GardenSnapshot, PLANT_STEP_DAYS)
    expect(other.plot).toEqual(actual.plot)
    // …and stepIndividual is that same step for the non-focused ones
    expect(stepIndividual(initial.plot[1], initial.weather, initial.soilProfile)).toEqual(actual.plot[1])
    for (const days of [0, -1, NaN, Infinity]) expect(stepIndividual(initial.plot[1], initial.weather, initial.soilProfile, days)).toBe(initial.plot[1])
  })

  it('at maximum speed one frame advances the bed by whole 1/48-day steps, and the crystal by its own', () => {
    const initial = sim() as unknown as GardenSnapshot
    let expected = initial
    for (let i = 0; i < 14; i++) expected = stepGarden(expected, PLANT_STEP_DAYS)
    useTimeStore.getState().setSpeed(3)
    sim().tick(0.1) // 0.1 s × 3 d/s × 48 steps/d = 14.4 steps
    expect(sim().plot).toEqual(expected.plot)
    expect(sim().time).toBeCloseTo(14 * PLANT_STEP_DAYS, 12)
    expect(sim().clockAccumulator).toBeCloseTo(0.4, 9)
    // 14 plant steps = one crystal step (12 plant steps = 0.25 d), two plant steps owed
    const crystal0 = createCrystalState(sim().gemstone, GEMSTONE_PRESETS[sim().gemstone].defaults)
    expect(14 >= PLANT_STEPS_PER_CRYSTAL_STEP).toBe(true)
    expect(sim().crystal).toEqual(stepCrystal(crystal0, sim().gemstone, sim().geology, CRYSTAL_STEP_DAYS))
    expect(sim().crystalOwed).toBe(14 - PLANT_STEPS_PER_CRYSTAL_STEP)
  })

  it('local drought slows water status, growth and ring advance in otherwise identical plants', () => {
    const initial = deepFreeze(sim() as unknown as GardenSnapshot)
    const dry = { ...initial.plot[0], soil: { ...initial.soil, water: initial.soil.water.map(() => 0.01) } }
    const wet = { ...initial.plot[0], id: 'wet', x: 2, soil: initial.soil }
    let s: GardenSnapshot = { ...initial, ...dry, weather: DRY, plot: [dry, wet], focusId: dry.id }
    for (let i = 0; i < 480; i++) s = stepGarden(s)
    const [a, b] = s.plot
    expect(a.waterStatus).toBeLessThan(b.waterStatus)
    expect(a.biomass).toBeLessThan(b.biomass)
    expect(stemMetrics(a.tissue).xylemRadius).toBeLessThan(stemMetrics(b.tissue).xylemRadius)
  })

  it('switching the bed soil profile rebuilds all root zones, and focus loads the matching zone', () => {
    sim().setSoilProfile('volcanic')
    const before = sim()
    before.plot.forEach((ind, slot) => {
      expect(ind.soil).toEqual(createSoilState('volcanic', ind.species, slot === 0 ? undefined : ind.seed))
    })
    sim().tick(0.1) // 4 whole steps owed of 4.8
    sim().setFocus(before.plot[1].id)
    expect(sim().soil).toBe(sim().plot[1].soil)
    expect(sim().soil.t).toBeCloseTo(4 * PLANT_STEP_DAYS, 10)
    sim().setSoilProfile('loam')
  })

  it('pause freezes every root zone, tissue and the crystal', () => {
    const before = sim()
    useTimeStore.getState().pause()
    sim().tick(0.1)
    expect(sim().plot).toBe(before.plot)
    expect(sim().soil).toBe(before.soil)
    expect(sim().tissue).toBe(before.tissue)
    expect(sim().crystal).toBe(before.crystal)
    expect(sim().time).toBe(before.time)
  })
})

describe('the focused plant carries its seed', () => {
  it('is the seed of the slot in focus, and follows the focus', () => {
    expect(focusSeed(sim())).toBe(slotSeed(0))
    sim().setFocus('p3')
    expect(focusSeed(sim())).toBe(slotSeed(3))
    sim().setFocus('p0')
    expect(focusSeed(sim())).toBe(slotSeed(0))
  })

  it('stays with its slot when the species is replanted, and comes back after a reset', () => {
    sim().setFocus('p2')
    sim().replantFocus('oak')
    expect(sim().plot[2].species).toBe('oak')
    expect(focusSeed(sim())).toBe(slotSeed(2)) // same slot, same seed: replanting does not reroll its leaves
    sim().reset()
    expect(sim().plot.map((p) => p.seed)).toEqual(BED_LAYOUT.map((_, i) => slotSeed(i)))
    expect(focusSeed(sim())).toBe(slotSeed(0))
  })

  it('does not change while the bed grows', () => {
    const before = sim().plot.map((p) => p.seed)
    sim().setWeather(WET)
    for (let i = 0; i < 100; i++) sim().tick(0.1)
    expect(sim().plot.map((p) => p.seed)).toEqual(before)
  })
})
