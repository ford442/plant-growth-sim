/**
 * Cost of one simulation step, per kernel, and a budget that fails the suite if the
 * hot path regresses (an allocation sneaking back into `stepSoil`, a kernel stepped
 * once per individual that should be stepped once per bed, …).
 *
 * The numbers are printed on every run (`npm test`, `console.info`), so a PR can quote them.
 *
 * Method: each case is warmed up, then timed in several time-boxed rounds;
 * the *fastest* round is reported. Noise from a busy CI runner (other test files run
 * in parallel workers) only ever makes a round slower, so the minimum is the stable
 * estimate. The budgets are deliberately generous — several times what a developer
 * laptop measures — they exist to catch an order-of-magnitude regression, not a 20 % one.
 */
import { describe, expect, it } from 'vitest'
import { advanceClock, advanceCrystal, createSeedling, MAX_FRAME_SECONDS, PLANT_STEP_DAYS, stepPlant, type PlantSnapshot } from './clock'
import { createCrystalState, stepCrystal } from './CrystalGrowth'
import { GEMSTONE_PRESETS } from './GemstonePresets'
import { createPlot, stepGarden, stepIndividual, type GardenSnapshot } from './plot'
import { createSoilState, stepSoil, type SoilState } from './SoilField'
import { createTissueState, stepTissue } from './TissueGrowth'

const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 0, wind: 1.2 }
const GEMS = GEMSTONE_PRESETS.quartz.defaults

/**
 * Mean ms per call of `fn`: fastest of {@link ROUNDS} rounds, each of at least {@link ROUND_MS}
 * of calls, after a warm-up the same length (so the JIT has settled). Time-boxed, so a case costs
 * ~0.2 s whether a call takes 5 µs or 5 ms.
 */
const ROUNDS = 5
const ROUND_MS = 25
function msPerCall(fn: () => void): number {
  const round = () => {
    const t0 = performance.now()
    let calls = 0
    let elapsed = 0
    do {
      fn()
      calls++
      elapsed = performance.now() - t0
    } while (elapsed < ROUND_MS)
    return elapsed / calls
  }
  round() // warm-up
  round()
  let best = Infinity
  for (let r = 0; r < ROUNDS; r++) best = Math.min(best, round())
  return best
}

/** The bed, as the store hands it to the clock. */
function bed(): GardenSnapshot {
  const plot = createPlot('sunflower')
  return {
    plot,
    focusId: plot[0].id,
    species: 'sunflower',
    soilProfile: 'loam',
    weather: WEATHER,
    ...createSeedling('sunflower', 'loam'),
    tissue: plot[0].tissue,
    soil: plot[0].soil,
  }
}

const report: Record<string, number> = {}

describe('cost of one step', () => {
  it('stepSoil (24 × 16 cells), one plant step', () => {
    let soil: SoilState = createSoilState('loam', 'sunflower')
    const plant = { species: 'sunflower' as const, biomass: 1, growth: 0.5, activity: 0.5 }
    report['stepSoil (384 cells)'] = msPerCall(() => {
      soil = stepSoil(soil, 'loam', WEATHER, plant, PLANT_STEP_DAYS)
    })
    expect(report['stepSoil (384 cells)']).toBeLessThan(1.5)
  })

  it('stepTissue (8 cambial files), one plant step', () => {
    let tissue = createTissueState('sunflower')
    const env = { temperature: 22, light: 0.85, water: 0.9 }
    report['stepTissue'] = msPerCall(() => {
      tissue = stepTissue(tissue, 'sunflower', env, PLANT_STEP_DAYS)
    })
    expect(report['stepTissue']).toBeLessThan(0.5)
  })

  it('stepCrystal, one crystal step (it runs every 12th plant step, off the plant clock)', () => {
    let crystal = createCrystalState('quartz', GEMS)
    report['stepCrystal (per 0.25 d)'] = msPerCall(() => {
      crystal = stepCrystal(crystal, 'quartz', GEMS, 0.25)
    })
    expect(report['stepCrystal (per 0.25 d)']).toBeLessThan(1.5)
  })

  it('stepPlant (focus: physiology + soil + tissue), one plant step', () => {
    let s: PlantSnapshot = { species: 'sunflower', soilProfile: 'loam', weather: WEATHER, ...createSeedling('sunflower', 'loam') }
    report['stepPlant (one individual)'] = msPerCall(() => {
      s = stepPlant(s)
    })
    expect(report['stepPlant (one individual)']).toBeLessThan(2)
  })

  it('stepIndividual, one plant step of a non-focus plant', () => {
    let ind = createPlot('sunflower')[1]
    report['stepIndividual'] = msPerCall(() => {
      ind = stepIndividual(ind, WEATHER, 'loam')
    })
    expect(report['stepIndividual']).toBeLessThan(2)
  })

  it('stepGarden (six individuals, six soil slices), one plant step', () => {
    let snap = bed()
    report['stepGarden (6 plants)'] = msPerCall(() => {
      snap = stepGarden(snap)
    })
    // 6 × a plant step; a generous ceiling
    expect(report['stepGarden (6 plants)']).toBeLessThan(10)
  })
})

describe('cost of one frame', () => {
  /** A frame of `dt` s at `speed`, through the same clock the store uses. */
  function frameCost(dt: number, speed: number): { ms: number; steps: number } {
    let snap = bed()
    let acc = 0
    let steps = 0
    let frames = 0
    const ms = msPerCall(() => {
      const r = advanceClock(snap, stepGarden, acc, { dt, speed, playing: true })
      snap = r.state
      acc = r.accumulator
      steps += r.steps
      frames++
    })
    return { ms, steps: steps / frames }
  }

  it('one 60 fps frame at the fastest slider speed (3 d/s) stays within the frame budget', () => {
    const { ms, steps } = frameCost(1 / 60, 3)
    report['frame 60 fps @ 3 d/s'] = ms
    report['  steps per frame'] = steps
    expect(steps).toBeCloseTo((3 / 60) / PLANT_STEP_DAYS, 1) // 2.4 fixed steps
    // A frame is 16.7 ms; the sim should leave nearly all of it to rendering. Ceiling = 40 % of a frame.
    expect(ms).toBeLessThan(6.5)
  })

  it('a worst-case clamped frame (0.1 s) at 3 d/s costs less than ~6 frames of that', () => {
    const { ms, steps } = frameCost(MAX_FRAME_SECONDS, 3)
    report['frame clamped 0.1 s @ 3 d/s'] = ms
    expect(steps).toBeCloseTo((MAX_FRAME_SECONDS * 3) / PLANT_STEP_DAYS, 1) // 14.4
    expect(ms).toBeLessThan(40)
  })

  it('a step costs the same at every speed: the speed changes how many run, not what one costs', () => {
    const per = (speed: number) => {
      const { ms, steps } = frameCost(1 / 30, speed)
      return ms / steps
    }
    const slow = per(0.5)
    const fast = per(3)
    expect(fast / slow).toBeLessThan(2)
    expect(slow / fast).toBeLessThan(2)
  })

  it('the crystal adds almost nothing to a frame: it steps once per 12 plant steps', () => {
    let crystal = createCrystalState('quartz', GEMS)
    let owed = 0
    // 0.0625 s × 1 d/s = 3 plant steps' worth of simulated time, i.e. a quarter of a crystal step
    const ms = msPerCall(() => {
      const r = advanceCrystal(crystal, 'quartz', GEMS, owed, { dt: 3 * PLANT_STEP_DAYS, speed: 1, playing: true })
      crystal = r.state
      owed = r.accumulator
    })
    report['crystal share of a 3-step frame'] = ms
    expect(ms).toBeLessThan(0.5)
  })

  it('prints the report', () => {
    const rows = Object.entries(report).map(([k, v]) => `  ${k.padEnd(34)} ${v.toFixed(v < 0.1 ? 4 : 3)}`)
    console.info(`\nsim cost (ms; fastest of 5 rounds):\n${rows.join('\n')}\n`)
    expect(rows.length).toBeGreaterThan(0)
  })
})
