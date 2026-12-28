import { describe, expect, it } from 'vitest'
import {
  advanceClock,
  advanceCrystal,
  advancePlant,
  clampFrame,
  CRYSTAL_STEP_DAYS,
  createSeedling,
  MAX_CRYSTAL_STEPS_PER_FRAME,
  MAX_FRAME_SECONDS,
  MAX_PLANT_STEPS_PER_FRAME,
  PLANT_STEP_DAYS,
  stepPlant,
  type ClockInput,
  type PlantSnapshot,
} from './clock'
import { createCrystalState, stepCrystal } from './CrystalGrowth'
import { GEMSTONE_PRESETS } from './GemstonePresets'
import { MIN_ITERATIONS } from './LSystemMorph'
import { deepFreeze, expectNotMutated } from '../testing/deepFreeze'

const WET = { temperature: 22, light: 1, precipitation: 5, humidity: 0.6, wind: 0 }

function seedlingSnapshot(): PlantSnapshot {
  return {
    species: 'sunflower',
    soilProfile: 'loam',
    weather: WET,
    ...createSeedling('sunflower', 'loam'),
  }
}

const play = (dt: number, speed = 1): ClockInput => ({ dt, speed, playing: true })

/** Run `frames` frames of `dt` real seconds; returns the final snapshot, accumulator and total steps. */
function run(frames: number, dt: number, speed = 1, from = seedlingSnapshot()) {
  let state = from
  let accumulator = 0
  let steps = 0
  for (let i = 0; i < frames; i++) {
    const r = advancePlant(state, accumulator, play(dt, speed))
    state = r.state
    accumulator = r.accumulator
    steps += r.steps
  }
  return { state, accumulator, steps }
}

/** The numbers a frame-rate change must not move. */
const summary = (s: PlantSnapshot) => ({
  time: s.time,
  age: s.age,
  height: s.height,
  biomass: s.biomass,
  water: s.waterStatus,
  nutrient: s.nutrientStatus,
  progress: s.lsystemProgress,
  soilT: s.soil.t,
})

describe('clampFrame', () => {
  it('passes ordinary frames through and cuts long ones', () => {
    expect(clampFrame(1 / 60)).toBe(1 / 60)
    expect(clampFrame(0.1)).toBe(0.1)
    expect(clampFrame(2)).toBe(MAX_FRAME_SECONDS)
    expect(clampFrame(5)).toBe(MAX_FRAME_SECONDS)
  })
  it('turns garbage into 0 rather than NaN growth', () => {
    for (const bad of [NaN, -1, -Infinity, 0]) expect(clampFrame(bad)).toBe(0)
    expect(clampFrame(Infinity)).toBe(0)
  })
})

describe('hitches cannot jump the plant', () => {
  it('a 2.0 s frame advances no more than the clamp allows', () => {
    const r = advancePlant(seedlingSnapshot(), 0, play(2.0))
    expect(r.state.age).toBeLessThanOrEqual(MAX_FRAME_SECONDS + 1e-9) // speed 1 day/s
    expect(r.steps).toBe(Math.floor((MAX_FRAME_SECONDS * 1) / PLANT_STEP_DAYS)) // 4.8 owed → 4 run
    // and it is exactly what a normal clamp-length frame does
    const normal = advancePlant(seedlingSnapshot(), 0, play(MAX_FRAME_SECONDS))
    expect(summary(r.state)).toEqual(summary(normal.state))
  })

  it('a synthetic 5 s frame cannot apply 5 s of growth, at any speed', () => {
    for (const speed of [0.5, 1, 3]) {
      const r = advancePlant(seedlingSnapshot(), 0, play(5, speed))
      expect(r.state.age).toBeLessThanOrEqual(MAX_FRAME_SECONDS * speed + 1e-9)
      expect(r.state.age).toBeLessThan(0.5)
    }
  })

  it('the dropped excess is not queued: the frame after a hitch is an ordinary one', () => {
    const hitch = advancePlant(seedlingSnapshot(), 0, play(5))
    const next = advancePlant(hitch.state, hitch.accumulator, play(1 / 60))
    expect(next.steps).toBeLessThanOrEqual(1)
    expect(next.state.age - hitch.state.age).toBeLessThanOrEqual(PLANT_STEP_DAYS + 1e-9)
  })

  it('NaN / negative / infinite frames do nothing', () => {
    for (const dt of [NaN, -3, Infinity]) {
      const s = seedlingSnapshot()
      const r = advancePlant(s, 0, play(dt))
      expect(r.steps).toBe(0)
      expect(r.state).toBe(s)
      expect(r.accumulator).toBe(0)
    }
  })
})

describe('steps per frame are capped', () => {
  it('a frame never runs more than MAX_PLANT_STEPS_PER_FRAME, whatever the speed', () => {
    const r = advancePlant(seedlingSnapshot(), 0, play(MAX_FRAME_SECONDS, 50)) // 240 owed
    expect(r.steps).toBe(MAX_PLANT_STEPS_PER_FRAME)
    expect(r.state.age).toBeCloseTo(MAX_PLANT_STEPS_PER_FRAME * PLANT_STEP_DAYS, 12)
  })

  it('the dropped steps are not queued: only a fraction of a step is carried', () => {
    const hitch = advancePlant(seedlingSnapshot(), 0, play(MAX_FRAME_SECONDS, 50.3)) // 241.44 owed
    expect(hitch.steps).toBe(MAX_PLANT_STEPS_PER_FRAME)
    expect(hitch.accumulator).toBeGreaterThanOrEqual(0)
    expect(hitch.accumulator).toBeLessThan(1)
    expect(hitch.accumulator).toBeCloseTo(0.44, 9)
  })

  it('a full clamped frame at the fastest slider speed (3 d/s) fits under the cap', () => {
    const r = advancePlant(seedlingSnapshot(), 0, play(MAX_FRAME_SECONDS, 3))
    expect(r.steps).toBe(14) // 14.4 owed
    expect(r.steps).toBeLessThan(MAX_PLANT_STEPS_PER_FRAME)
  })
})

describe('fixed step + accumulator', () => {
  it('a frame shorter than a step runs nothing but is remembered', () => {
    const s = seedlingSnapshot()
    const a = advancePlant(s, 0, play(PLANT_STEP_DAYS * 0.4))
    expect(a.steps).toBe(0)
    expect(a.state).toBe(s) // identical object → the store can skip a write
    expect(a.accumulator).toBeCloseTo(0.4, 12)
    const b = advancePlant(a.state, a.accumulator, play(PLANT_STEP_DAYS * 0.7))
    expect(b.steps).toBe(1) // 1.1 steps owed
    expect(b.accumulator).toBeCloseTo(0.1, 9)
  })

  it('leftover time carries forward: 1/120 s frames at 1 d/s run 2 steps per 5 frames', () => {
    const { steps, accumulator } = run(5 * 20, 1 / 120)
    expect(steps).toBe(40)
    expect(accumulator).toBeLessThan(1e-6)
  })

  it('one step is PLANT_STEP_DAYS days whatever the speed — the speed only changes how many run', () => {
    for (const speed of [0.25, 0.5, 1, 2.5, 3]) {
      // (a step at 0.05 d/s would need more than the 0.1 s frame clamp: see 'speed independence' below)
      const one = advancePlant(seedlingSnapshot(), 0, play(PLANT_STEP_DAYS / speed, speed))
      expect(one.steps).toBe(1)
      expect(one.state.time).toBe(PLANT_STEP_DAYS)
      const many = advancePlant(seedlingSnapshot(), 0, play(MAX_FRAME_SECONDS, speed))
      if (many.steps > 0) expect(many.state.time / many.steps).toBeCloseTo(PLANT_STEP_DAYS, 12) // every step the same size
    }
  })

  it('float error cannot swallow a step: an exact number of steps owed runs them all', () => {
    expect(advancePlant(seedlingSnapshot(), 0, play(PLANT_STEP_DAYS)).steps).toBe(1)
    // 40 frames of 0.025 s at 1.5 d/s = 72 steps, however the sums round
    expect(run(40, 0.025, 1.5).steps).toBe(72)
  })
})

describe('a plant step', () => {
  it('is one step of PLANT_STEP_DAYS by default and does not subdivide', () => {
    const initial = seedlingSnapshot()
    expect(stepPlant(initial)).toEqual(stepPlant(initial, PLANT_STEP_DAYS))
    const coarse = stepPlant(initial, 0.13)
    expect(coarse.soil.t).toBeCloseTo(0.13, 12)
    expect(coarse.age).toBeCloseTo(0.13, 12)
  })

  it('ignores invalid or zero durations', () => {
    const initial = seedlingSnapshot()
    for (const days of [0, -1, NaN, Infinity]) expect(stepPlant(initial, days)).toBe(initial)
  })

  it('does not step the crystal — it has its own cadence', () => {
    expect('crystal' in stepPlant(seedlingSnapshot())).toBe(false)
  })
})

describe('frame-rate independence', () => {
  it('60 frames of 1/60 s = 30 frames of 1/30 s = 10 frames of 0.1 s (one second of play): bit-identical', () => {
    const a = run(60, 1 / 60)
    const b = run(30, 1 / 30)
    const c = run(10, 0.1)
    expect(a.steps).toBe(48)
    expect(b.steps).toBe(48)
    expect(c.steps).toBe(48)
    expect(b.state).toEqual(a.state)
    expect(c.state).toEqual(a.state)
    expect(a.state.age).toBeCloseTo(1, 9)
  })

  it('one second of play approaches the converged answer more closely than one coarse 1-day step', () => {
    const fine = run(60, 1 / 60).state
    let reference = seedlingSnapshot()
    for (let i = 0; i < 600; i++) reference = stepPlant(reference, 1 / 600)
    const coarse = stepPlant(seedlingSnapshot(), 1)

    expect(fine.age).toBeCloseTo(coarse.age, 9) // time itself is exact
    // (the seedling's stomata open over the first hour, which a half-hour step only roughly follows)
    expect(Math.abs(fine.lsystemProgress - reference.lsystemProgress)).toBeLessThan(2e-3)
    expect(Math.abs(fine.biomass - reference.biomass)).toBeLessThan(5e-4)
    expect(Math.abs(fine.height - reference.height)).toBeLessThan(5e-4)

    const err = (x: PlantSnapshot) => Math.abs(x.lsystemProgress - reference.lsystemProgress)
    expect(err(fine)).toBeLessThan(err(coarse))
  })

  it('a ragged real frame sequence still lands on the same plant as a smooth one', () => {
    // 3 s of play cut into irregular frames, never longer than the clamp
    const cuts = [0.016, 0.033, 0.1, 0.007, 0.05, 0.09, 0.02, 0.1, 0.1, 0.004]
    let state = seedlingSnapshot()
    let acc = 0
    let total = 0
    for (let rep = 0; total < 3 - 1e-9; rep++) {
      const dt = Math.min(cuts[rep % cuts.length], 3 - total)
      const r = advancePlant(state, acc, play(dt))
      state = r.state
      acc = r.accumulator
      total += dt
    }
    const smooth = run(30, 0.1).state
    // the ragged run has at most one fixed step still owed
    expect(Math.abs(state.age - smooth.age)).toBeLessThanOrEqual(PLANT_STEP_DAYS + 1e-9)
  })
})

describe('speed independence (the plant after N steps is the same plant)', () => {
  /** Frames of `dt` s at `speed` d/s until exactly `days` simulated days (480 steps = 10 d) have run. */
  const toDay = (days: number, speed: number, dt: number) => {
    const target = Math.round(days / PLANT_STEP_DAYS)
    let state = seedlingSnapshot()
    let acc = 0
    let steps = 0
    while (steps < target) {
      const r = advancePlant(state, acc, play(dt, speed))
      state = r.state
      acc = r.accumulator
      steps += r.steps
    }
    expect(steps).toBe(target) // landed on it exactly, no overshoot
    return state
  }

  it('the same seed to day 10 at 0.05, 0.5 and 3 d/s is bit-identical: plant, soil and tissue', () => {
    const slow = toDay(10, 0.05, 0.1) // 0.24 steps a frame
    const mid = toDay(10, 0.5, 1 / 30) // 0.8
    const fast = toDay(10, 3, 1 / 30) // 4.8
    expect(slow.time).toBeCloseTo(10, 9)
    expect(slow.soil.t).toBeCloseTo(10, 9)
    expect(slow.height).toBeGreaterThan(createSeedling('sunflower', 'loam').height)
    for (const other of [mid, fast]) {
      expect(other.height).toBe(slow.height)
      expect(other.biomass).toBe(slow.biomass)
      expect(other.lsystemProgress).toBe(slow.lsystemProgress)
      expect(other.waterStatus).toBe(slow.waterStatus)
      expect(other.soil).toEqual(slow.soil) // every field, every typed array, exactly
      expect(other.tissue).toEqual(slow.tissue)
      expect(other).toEqual(slow)
    }
  })
})

describe('pause', () => {
  it('advances nothing, accumulates nothing, and hands back the same snapshot', () => {
    const s = seedlingSnapshot()
    const r = advancePlant(s, 0.37, { dt: 0.1, speed: 1, playing: false })
    expect(r.steps).toBe(0)
    expect(r.state).toBe(s)
    expect(r.accumulator).toBe(0.37)
  })

  it('does not bank paused time: resuming does not release a burst of steps', () => {
    let state = seedlingSnapshot()
    let acc = 0
    for (let i = 0; i < 600; i++) {
      const r = advancePlant(state, acc, { dt: 0.1, speed: 1, playing: false })
      state = r.state
      acc = r.accumulator
    }
    expect(state.age).toBe(0)
    const resumed = advancePlant(state, acc, play(1 / 60))
    expect(resumed.steps).toBeLessThanOrEqual(1)
  })

  it('zero (or bad) speed advances nothing', () => {
    for (const speed of [0, -1, NaN]) {
      const s = seedlingSnapshot()
      expect(advancePlant(s, 0, play(0.1, speed)).state).toBe(s)
    }
  })
})

describe('reset state', () => {
  it('createSeedling is the documented seedling', () => {
    const f = createSeedling('oak', 'volcanic')
    expect(f).toMatchObject({
      time: 0,
      age: 0,
      height: 0.15,
      biomass: 0.1,
      waterStatus: 0.85,
      nutrientStatus: 1,
      growthRate: 0,
      lsystemProgress: MIN_ITERATIONS,
      lsystemIterations: MIN_ITERATIONS,
    })
    expect(f.soil.t).toBe(0)
  })

  it('a grown plant and a fresh seedling differ; stepping from the seedling reproduces the first run', () => {
    const grown = run(300, 1 / 30, 1).state
    expect(grown.age).toBeGreaterThan(5)
    const again = run(300, 1 / 30, 1, { ...seedlingSnapshot(), ...createSeedling('sunflower', 'loam') }).state
    expect(summary(again)).toEqual(summary(grown)) // deterministic from the seedling
  })
})

describe('purity', () => {
  it('never mutates the snapshot it is given', () => {
    const s = deepFreeze(seedlingSnapshot())
    expect(() => advancePlant(s, 0.3, play(0.1))).not.toThrow()
    expect(s.age).toBe(0)
    expectNotMutated(s) // the soil's typed arrays cannot be frozen: compared byte for byte
  })
})

describe('the stepper shape is generic (gem / parasite can reuse it)', () => {
  it('advanceClock steps any (state, days) => state, in the plant quantum by default', () => {
    const r = advanceClock(0, (n, days) => n + days, 0, play(0.1, 2))
    expect(r.steps).toBe(9) // 0.1 s × 2 d/s × 48 steps/d = 9.6 owed
    expect(r.state).toBeCloseTo(9 * PLANT_STEP_DAYS, 12)
    expect(r.accumulator).toBeCloseTo(0.6, 9)
  })

  it('takes its own step size and cap', () => {
    const r = advanceClock(0, (n, days) => n + days, 0, play(0.1, 2), { stepDays: 0.05, maxSteps: 3 })
    expect(r.steps).toBe(3) // 4 owed, capped
    expect(r.state).toBeCloseTo(0.15, 12)
  })
})

describe('the crystal has its own step on the same clock', () => {
  const quartz = () => createCrystalState('quartz', GEMSTONE_PRESETS.quartz.defaults)
  const geo = GEMSTONE_PRESETS.quartz.defaults

  it('is one step of CRYSTAL_STEP_DAYS per quarter of a simulated day, whatever the plant step is', () => {
    expect(CRYSTAL_STEP_DAYS).toBe(0.25)
    const c0 = quartz()
    // 0.1 s × 1 d/s = 0.1 d = 0.4 of a crystal step: nothing to write yet
    const idle = advanceCrystal(c0, 'quartz', geo, 0, play(0.1, 1))
    expect(idle.state).toBe(c0) // same object: nothing to write
    expect(idle.steps).toBe(0)
    expect(idle.accumulator).toBeCloseTo(0.4, 9)
    // two more such frames owe 1.2: one step runs, 0.2 is carried
    const next = advanceCrystal(c0, 'quartz', geo, idle.accumulator, play(0.1, 2))
    expect(next.steps).toBe(1)
    expect(next.accumulator).toBeCloseTo(0.4 + 0.8 - 1, 9)
    expect(next.state).toEqual(stepCrystal(c0, 'quartz', geo, CRYSTAL_STEP_DAYS))
  })

  it('pauses with the shared clock: same object back, nothing banked', () => {
    const c0 = quartz()
    const r = advanceCrystal(c0, 'quartz', geo, 0.3, { dt: 0.1, speed: 3, playing: false })
    expect(r).toEqual({ state: c0, accumulator: 0.3, steps: 0 })
    expect(r.state).toBe(c0)
  })

  it('never runs more than MAX_CRYSTAL_STEPS_PER_FRAME in a frame, even at a silly speed', () => {
    const r = advanceCrystal(quartz(), 'quartz', geo, 0.9, play(10, 3)) // frame clamps to 0.1 s: 1.2 + 0.9 owed
    expect(r.steps).toBe(MAX_CRYSTAL_STEPS_PER_FRAME)
    expect(r.state.age).toBeCloseTo(MAX_CRYSTAL_STEPS_PER_FRAME * CRYSTAL_STEP_DAYS, 12)
    expect(MAX_CRYSTAL_STEPS_PER_FRAME * CRYSTAL_STEP_DAYS).toBeGreaterThanOrEqual(MAX_PLANT_STEPS_PER_FRAME * PLANT_STEP_DAYS)
  })

  it('does not depend on how the days were split across frames', () => {
    // 10 simulated days as 600 frames at 0.5 d/s and as 100 frames at 3 d/s: 40 crystal steps either way
    const run = (speed: number, frames: number) => {
      let c = quartz()
      let acc = 0
      for (let i = 0; i < frames; i++) {
        const r = advanceCrystal(c, 'quartz', geo, acc, play(1 / 30, speed))
        c = r.state
        acc = r.accumulator
      }
      return { c, acc }
    }
    const slow = run(0.5, 600)
    const fast = run(3, 100)
    expect(slow.c.age).toBeCloseTo(10, 9)
    expect(slow.acc).toBeCloseTo(0, 9)
    expect(fast.c).toEqual(slow.c)
  })

  it('pins the result: the crystal at day N matches the old per-plant-step cadence, within tolerance', () => {
    // Before, the crystal took a step on every plant step (1/30 d at 1 d/s). Now it takes one every
    // 0.25 d. Growth is an integral of the same rates, so day N agrees closely; the lattice counters
    // and the nucleation count are stochastic in step size, so they are not pinned.
    const days = 20
    for (const id of Object.keys(GEMSTONE_PRESETS) as (keyof typeof GEMSTONE_PRESETS)[]) {
      const g = GEMSTONE_PRESETS[id].defaults
      let old = createCrystalState(id, g)
      for (let i = 0; i < days * 30; i++) old = stepCrystal(old, id, g, 1 / 30)
      let now = createCrystalState(id, g)
      let acc = 0
      // 20 days at 1 d/s, as 0.1 s frames
      for (let i = 0; i < days * 10; i++) {
        const r = advanceCrystal(now, id, g, acc, play(0.1, 1))
        now = r.state
        acc = r.accumulator
      }
      expect(acc).toBeCloseTo(0, 9)
      expect(now.age).toBeCloseTo(old.age, 9)
      const hero = (c: typeof old) => c.nuclei[0].radius
      expect(Math.abs(hero(now) - hero(old)) / hero(old)).toBeLessThan(0.02)
      now.h.forEach((h, f) => expect(Math.abs(h - old.h[f]) / old.h[f]).toBeLessThan(0.02))
    }
  })
})
