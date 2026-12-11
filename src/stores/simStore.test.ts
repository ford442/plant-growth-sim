import { beforeEach, describe, expect, it } from 'vitest'
import { useSimStore } from './simStore'
import { useTimeStore } from './timeStore'
import { MAX_ITERATIONS, MIN_ITERATIONS } from '../simulation/LSystemMorph'
import { SPECIES_PHYSIOLOGY } from '../simulation/physiology'
import { PLANT_STEP_DAYS } from '../simulation/clock'

const sim = () => useSimStore.getState()

/** The default species (sunflower) at its own optimum, in full light and still air: relative growth rate 1. */
const SUNFLOWER = SPECIES_PHYSIOLOGY.sunflower
const DAYS_PER_ITERATION = SUNFLOWER.iterationEveryDays
/** Rain keeps the plant turgid, so a test can hold water at 1 and vary only what it is about. */
const WET = { temperature: SUNFLOWER.tOpt, light: 1, precipitation: 5, humidity: 0.6, wind: 0 }

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(1)
  sim().reset()
  sim().setWeather(WET)
  useSimStore.setState({ waterStatus: 1 })
})

describe('architecture development (L-system progress)', () => {
  it('starts at the minimum iteration', () => {
    expect(sim().lsystemProgress).toBe(MIN_ITERATIONS)
    expect(sim().lsystemIterations).toBe(MIN_ITERATIONS)
  })

  it('advances continuously: a small tick moves the stage by a small fraction', () => {
    sim().tick(0.1) // 0.1 s at 1 day/s, ideal weather: 4.8 steps owed, four run
    expect(sim().lsystemProgress).toBeCloseTo(MIN_ITERATIONS + (4 * PLANT_STEP_DAYS) / DAYS_PER_ITERATION, 8)
    expect(sim().lsystemIterations).toBe(MIN_ITERATIONS)
  })

  it('reaches the next whole iteration after DAYS_PER_ITERATION ideal days', () => {
    for (let i = 0; i < 31; i++) sim().tick(0.1)
    expect(sim().lsystemIterations).toBe(MIN_ITERATIONS + 1)
    expect(sim().lsystemProgress).toBeLessThan(MIN_ITERATIONS + 1.05)
  })

  it('stops at the final iteration', () => {
    for (let i = 0; i < 400; i++) sim().tick(0.1)
    expect(sim().lsystemProgress).toBe(MAX_ITERATIONS)
    expect(sim().lsystemIterations).toBe(MAX_ITERATIONS)
  })

  it('does not advance while paused', () => {
    useTimeStore.getState().pause()
    sim().tick(0.1)
    expect(sim().lsystemProgress).toBe(MIN_ITERATIONS)
  })

  it('scales with the speed control', () => {
    useTimeStore.getState().setSpeed(2)
    sim().tick(0.1) // 9.6 steps owed, nine run
    expect(sim().lsystemProgress).toBeCloseTo(MIN_ITERATIONS + (9 * PLANT_STEP_DAYS) / DAYS_PER_ITERATION, 8)
  })

  it('stalls when the weather stops growth (no light, or far too cold) even though age keeps running', () => {
    sim().setWeather({ light: 0 })
    sim().tick(0.1)
    sim().setWeather({ light: 1, temperature: -10 })
    sim().tick(0.1)
    expect(sim().lsystemProgress).toBe(MIN_ITERATIONS)
    expect(sim().biomass).toBeCloseTo(0.1, 10)
    expect(sim().age).toBeGreaterThan(0.18) // 0.2 s of play = 9 whole steps
  })

  it('is locked to the weather-driven growth rate: Δbiomass / Δprogress is constant', () => {
    const ratios: number[] = []
    for (const weather of [
      { temperature: 22, light: 1 },
      { temperature: 15, light: 0.6 },
      { temperature: 30, light: 0.3 },
      { temperature: 8, light: 1 },
    ]) {
      sim().reset()
      sim().setWeather({ ...WET, ...weather })
      useSimStore.setState({ waterStatus: 0.8 })
      const b0 = sim().biomass
      const p0 = sim().lsystemProgress
      sim().tick(0.1)
      const dp = sim().lsystemProgress - p0
      expect(dp).toBeGreaterThan(0)
      ratios.push((sim().biomass - b0) / dp)
    }
    for (const r of ratios) expect(r).toBeCloseTo(ratios[0], 8)
  })

  it('wetter plants develop faster than drought-stressed ones', () => {
    sim().tick(0.1)
    const wet = sim().lsystemProgress - MIN_ITERATIONS
    sim().reset()
    sim().setWeather(WET)
    useSimStore.setState({ waterStatus: 0.2 })
    sim().tick(0.1)
    expect(sim().lsystemProgress - MIN_ITERATIONS).toBeLessThan(wet)
  })

  it('reset() returns to the first stage', () => {
    for (let i = 0; i < 40; i++) sim().tick(0.1)
    sim().reset()
    expect(sim().lsystemProgress).toBe(MIN_ITERATIONS)
    expect(sim().lsystemIterations).toBe(MIN_ITERATIONS)
  })

  it('the iteration count is derived: no public setter, and it is the whole part of progress', () => {
    expect('setLsystemIterations' in sim()).toBe(false)
    for (let i = 0; i < 100; i++) {
      sim().tick(0.1)
      expect(sim().lsystemIterations).toBe(Math.floor(sim().lsystemProgress))
    }
  })
})

describe('speed independence through the store', () => {
  /** The whole store (bed + crystal) after exactly 10 simulated days, at one speed and frame length. */
  function dayTen(speed: number, dt: number, frames: number) {
    useTimeStore.getState().setSpeed(speed)
    sim().reset()
    sim().setWeather(WET)
    sim().resetCrystal()
    for (let i = 0; i < frames; i++) sim().tick(dt)
    return { plot: sim().plot, soil: sim().soil, tissue: sim().tissue, crystal: sim().crystal, time: sim().time, acc: sim().clockAccumulator, owed: sim().crystalOwed }
  }

  it('the bed, its soils and tissue, and the crystal are bit-identical at 0.5 and 3 d/s (480 steps)', () => {
    const slow = dayTen(0.5, 1 / 30, 600) // 0.8 steps a frame
    const fast = dayTen(3, 1 / 30, 100) // 4.8 steps a frame
    expect(slow.time).toBeCloseTo(480 * PLANT_STEP_DAYS, 9)
    expect(slow.owed).toBe(0) // 480 = 40 crystal steps exactly
    expect(slow.crystal.age).toBeCloseTo(10, 9)
    expect(fast.plot).toEqual(slow.plot)
    expect(fast.soil).toEqual(slow.soil)
    expect(fast.tissue).toEqual(slow.tissue)
    expect(fast.crystal).toEqual(slow.crystal)
    expect(fast.time).toBe(slow.time)
  })
})

describe('soil coupling', () => {
  it('rain reaches the plant through the soil; a drought dries it out over weeks', () => {
    // keep it raining for a few days: the plant stays turgid
    for (let i = 0; i < 50; i++) sim().tick(0.1)
    expect(sim().waterStatus).toBeGreaterThan(0.95)
    // then stop the rain: the root zone dries and the plant's water status follows
    sim().setWeather({ precipitation: 0, humidity: 0.4 })
    useTimeStore.getState().setSpeed(3)
    for (let i = 0; i < 150; i++) sim().tick(0.1) // 45 days without rain
    expect(sim().waterStatus).toBeLessThan(0.7)
    expect(sim().soil.supply).toBeLessThan(0.7)
    // rain again: the soil refills and the plant recovers within a few days
    sim().setWeather({ precipitation: 8 })
    for (let i = 0; i < 15; i++) sim().tick(0.1)
    expect(sim().waterStatus).toBeGreaterThan(0.85)
  })

  it('calcium nutrition scales growth like water does', () => {
    useSimStore.setState({ nutrientStatus: 0.5 })
    sim().tick(0.1)
    // 0.1 s is four fixed steps, and nutrition relaxes towards the soil between
    // them, so this is no longer exact — but it must still sit at ≈ half the full rate
    const dp = sim().lsystemProgress - MIN_ITERATIONS
    const full = (4 * PLANT_STEP_DAYS) / DAYS_PER_ITERATION
    expect(dp).toBeGreaterThan(0.5 * full)
    expect(dp).toBeLessThan(0.52 * full)
  })

  it('switching the soil rebuilds the soil field; reset() rebuilds it too', () => {
    for (let i = 0; i < 20; i++) sim().tick(0.1)
    expect(sim().soil.t).toBeGreaterThan(1.9)
    sim().setSoilProfile('volcanic')
    expect(sim().soilProfile).toBe('volcanic')
    expect(sim().soil.t).toBe(0)
    for (let i = 0; i < 5; i++) sim().tick(0.1)
    sim().reset()
    expect(sim().soil.t).toBe(0)
    expect(sim().soilProfile).toBe('volcanic')
    expect(sim().nutrientStatus).toBe(1)
    sim().setSoilProfile('loam')
  })

  it('the soil steps on the shared clock and pauses with it', () => {
    useTimeStore.getState().pause()
    sim().tick(0.1)
    expect(sim().soil.t).toBe(0)
    useTimeStore.getState().play()
    sim().tick(0.1) // four whole steps
    expect(sim().soil.t).toBeCloseTo(4 * PLANT_STEP_DAYS, 10)
  })
})
