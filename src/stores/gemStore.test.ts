import { beforeEach, describe, expect, it } from 'vitest'
import { useGemStore } from './gemStore'
import { useModeStore } from './modeStore'
import { useSimStore } from './simStore'
import { useTimeStore } from './timeStore'
import { tickSimulations } from './clockDriver'
import { createCrystalState, stepCrystal } from '../simulation/CrystalGrowth'
import { GEMSTONE_PRESETS } from '../simulation/GemstonePresets'
import { CRYSTAL_STEP_DAYS } from '../simulation/clock'

const gem = () => useGemStore.getState()

beforeEach(() => {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(1)
  useModeStore.setState({ mode: 'plant' })
  gem().setGemstone('quartz')
  gem().reset()
})

describe('gem state is its own store', () => {
  it('the plant store no longer carries the crystal, and the gem store no longer carries the plant', () => {
    for (const key of ['gemstone', 'geology', 'crystal', 'setGemstone', 'setGeology', 'resetCrystal', 'crystalOwed']) {
      expect(key in useSimStore.getState()).toBe(false)
    }
    for (const key of ['plot', 'species', 'soil', 'weather']) expect(key in gem()).toBe(false)
  })

  it('setGemstone loads that stone\'s formation conditions and reseeds the crystal', () => {
    gem().tick(0.1)
    gem().setGeology({ temperature: 123 })
    gem().setGemstone('amethyst')
    expect(gem().gemstone).toBe('amethyst')
    expect(gem().geology).toEqual(GEMSTONE_PRESETS.amethyst.defaults)
    expect(gem().crystal).toEqual(createCrystalState('amethyst', GEMSTONE_PRESETS.amethyst.defaults))
    expect(gem().clockAccumulator).toBe(0)
  })

  it('setGemstone takes conditions to start from instead (a soil geode brings its own)', () => {
    const { defaults } = GEMSTONE_PRESETS.amethyst
    gem().setGemstone('amethyst', { temperature: 150, saturation: 1.6 })
    expect(gem().geology).toEqual({ ...defaults, temperature: 150, saturation: 1.6 })
    expect(gem().crystal.zones[0]).toMatchObject({ temperature: 150, saturation: 1.6 })
  })

  it('setGeology merges: untouched conditions stay', () => {
    const before = gem().geology
    gem().setGeology({ saturation: before.saturation + 0.5 })
    expect(gem().geology).toEqual({ ...before, saturation: before.saturation + 0.5 })
  })

  it('reset() replays the current stone from its nucleus, with the same conditions, and un-pauses', () => {
    useTimeStore.getState().setSpeed(3)
    for (let i = 0; i < 20; i++) gem().tick(0.1)
    expect(gem().crystal.age).toBeGreaterThan(0)
    gem().setGeology({ temperature: 400 })
    useTimeStore.getState().pause()
    gem().reset()
    expect(useTimeStore.getState().isPlaying).toBe(true)
    expect(gem().crystal).toEqual(createCrystalState('quartz', { ...GEMSTONE_PRESETS.quartz.defaults, temperature: 400 }))
    expect(gem().clockAccumulator).toBe(0)
  })
})

describe('the crystal on the shared clock', () => {
  it('steps in constant CRYSTAL_STEP_DAYS whatever the speed, carrying the part-step', () => {
    useTimeStore.getState().setSpeed(3)
    const c0 = gem().crystal
    gem().tick(0.1) // 0.3 d = 1.2 crystal steps: one runs, 0.2 is owed
    expect(gem().crystal).toEqual(stepCrystal(c0, 'quartz', gem().geology, CRYSTAL_STEP_DAYS))
    expect(gem().clockAccumulator).toBeCloseTo(0.2, 9)
  })

  it('is bit-identical after 10 simulated days at 0.5 and 3 d/s', () => {
    const dayTen = (speed: number, dt: number, frames: number) => {
      useTimeStore.getState().setSpeed(speed)
      gem().reset()
      for (let i = 0; i < frames; i++) gem().tick(dt)
      return { crystal: gem().crystal, acc: gem().clockAccumulator }
    }
    const slow = dayTen(0.5, 1 / 30, 600)
    const fast = dayTen(3, 1 / 30, 100)
    expect(slow.crystal.age).toBeCloseTo(10, 9) // 40 crystal steps
    expect(slow.acc).toBeCloseTo(0, 9)
    expect(fast.crystal).toEqual(slow.crystal)
  })

  it('freezes with the shared clock: same crystal object, nothing banked', () => {
    gem().tick(0.1)
    const before = gem()
    useTimeStore.getState().pause()
    gem().tick(0.1)
    expect(gem().crystal).toBe(before.crystal)
    expect(gem().clockAccumulator).toBe(before.clockAccumulator)
  })

  it('a quiet frame (less than a step owed) writes the accumulator only, not the crystal', () => {
    const c0 = gem().crystal
    gem().tick(0.1) // 0.1 d at 1 d/s = 0.4 of a step
    expect(gem().crystal).toBe(c0)
    expect(gem().clockAccumulator).toBeCloseTo(0.4, 9)
  })

  it('tickSimulations drives it in every mode (it was always on the plant clock, and still is)', () => {
    const c0 = gem().crystal
    for (const mode of ['plant', 'gem'] as const) {
      useModeStore.setState({ mode })
      gem().reset()
      for (let i = 0; i < 10; i++) tickSimulations(0.1) // 1 simulated day = 4 crystal steps
      expect(gem().crystal.age).toBeCloseTo(1, 9)
      expect(gem().crystal).not.toBe(c0)
    }
  })
})

describe('the soil geode hand-off', () => {
  it('setGemstone("amethyst") from the roots view seeds the amethyst geode before gem mode opens', () => {
    useModeStore.setState({ mode: 'plant' })
    gem().setGemstone('amethyst')
    useModeStore.getState().setMode('gem')
    expect(useModeStore.getState().mode).toBe('gem')
    expect(gem().gemstone).toBe('amethyst')
    expect(gem().crystal.age).toBe(0)
  })
})
