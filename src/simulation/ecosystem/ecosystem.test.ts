import { describe, expect, it } from 'vitest'
import { deepFreeze, expectNotMutated } from '../../testing/deepFreeze'
import { createClimate, MANUAL_CLIMATE, type ClimateState } from '../climate'
import { createIndividual, type Individual } from '../individual'
import { BED_LAYOUT } from '../plot'
import { applyPlantEvent, createPlantSession, journalEvent, replayPlant, stepSession, type PlantEvent, type PlantJournal, type PlantSession } from '../plantSession'
import { dayOfYear } from '../solar'
import type { SpeciesId } from '../species'
import { canopyField, crownOf, type CanopyPlant } from './canopy'
import { ECO_STEPS, jsKernelFor, ownedEngine } from './ecosystem'
import { loadWasmKernel, wasmKernelBuilt } from './kernels/wasm'
import { createMember, SPECIES_ECOLOGY } from './member'
import { childSeed, disperse, POPULATION_CAP, seedCount, STEM_SPACING } from './population'
import { GARDEN_GRID, type SoilGrid } from './soilKernel'
import { GARDEN_RADIUS, porosityField } from './volume'

const GRID: SoilGrid = { nx: 16, nz: 16, nk: 8 }
const FAIR = { temperature: 20, humidity: 0.6, light: 0.85, precipitation: 0.1, wind: 1.2 }

const garden = (climate: ClimateState = createClimate(), grid = GRID) =>
  createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather: FAIR, climate, ecosystem: true }, grid)

/** A bed of exactly these plants; the first is the focus. */
function bedOf(plants: { species: SpeciesId; x: number; z: number; grown?: Partial<Individual>; rootDepth?: number }[], climate = createClimate()): PlantSession {
  const s = garden(climate)
  const plot = plants.map(({ species, x, z, grown, rootDepth }, i) => ({
    ...createIndividual({ id: `p${i}`, species, seed: 1000 + i, x, z }, 'loam'),
    ...grown,
    eco: createMember(SPECIES_ECOLOGY[species], 1000 + i, rootDepth ? { rootDepth } : {}),
  }))
  // (selecting is what puts a plant's fields at the top level, so start on another)
  return applyPlantEvent({ ...s, plot: [...plot], focusId: 'nobody' }, { kind: 'focus', id: 'p0' })
}

const run = (s: PlantSession, days: number, options?: Parameters<typeof stepSession>[2]) => {
  for (let i = 0; i < days * 48; i++) s = stepSession(s, 1 / 48, options)
  return s
}
const plant = (s: PlantSession, id: string) => s.plot.find((p) => p.id === id)!
/** What the population is, without the pictures of the focused plant. */
const community = (s: PlantSession) => ({ plot: s.plot.map((p) => ({ ...p, soil: null, tissue: null })), ecosystem: s.ecosystem })

const GROWN_OAK = { height: 6.5, biomass: 30, lsystemProgress: 7 }
const YOUNG_FERN = { height: 0.5, biomass: 2, lsystemProgress: 5 }
const JUNE = createClimate({ day: 160 })

describe('canopy light', () => {
  const at = (species: SpeciesId, x: number, z: number, height: number): CanopyPlant => ({ species, x, z, yaw: 0, height, lsystemProgress: 6, leaves: 1 })
  const noon = [0, 0.8, 0.6] as const // from the south (+z)

  it('reads 1 in the open and less behind or under a neighbour', () => {
    const fern = at('fern', 0, 0, 0.6)
    expect(canopyField([fern], noon).plant(0)).toBe(1)
    const light = (z: number) => canopyField([fern, at('oak', 0, z, 6)], noon).plant(0)
    expect(light(5.8)).toBeGreaterThan(0.95) // its shadow falls short
    expect(light(3.5)).toBeLessThan(0.5) // to the sunny side
    expect(light(-3)).toBeGreaterThan(0.97) // to the shady side
    expect(light(0)).toBeLessThan(0.75)
  })

  it('does not count a plant’s own leaves, and a bare neighbour shades nothing', () => {
    const [oak, fern] = [at('oak', 0, 1, 6), at('fern', 0, 0, 0.6)]
    expect(canopyField([oak, at('fern', 5, -5, 0.6)], noon).plant(0)).toBeGreaterThan(0.999)
    expect(canopyField([fern, { ...oak, leaves: 0 }], noon).plant(0)).toBeGreaterThan(0.999)
  })

  it('gives every species a crown about as high as it is (a seedling holds its leaves up past its bud)', () => {
    for (const { species } of BED_LAYOUT) {
      for (const progress of [2, 4, 7]) {
        const { points, radius } = crownOf(species, progress)
        expect(radius).toBeGreaterThan(0.05)
        expect(radius).toBeLessThan(1)
        expect(points.every((v, i) => Number.isFinite(v) && (i % 3 !== 1 || (v >= 0 && v <= (progress < 3 ? 1.2 : 1.05))))).toBe(true)
      }
    }
  })
})

describe('competition', () => {
  it('a tall oak beside a fern cuts its growth, and felling the oak restores it', () => {
    const fern = { species: 'fern' as const, x: 0, z: 0, grown: YOUNG_FERN }
    const oak = { species: 'oak' as const, x: 0, z: 0.35, grown: GROWN_OAK, rootDepth: 1.8 }
    const gain = (s: PlantSession, days = 6) => {
      const after = run(s, days)
      return { after, gain: plant(after, 'p0').biomass - plant(s, 'p0').biomass, light: plant(after, 'p0').eco!.lightMean }
    }
    const open = gain(bedOf([fern], JUNE))
    const shaded = gain(bedOf([fern, oak], JUNE))
    expect(open.light).toBe(1)
    expect(shaded.light).toBeLessThan(0.87)
    // (a fern is built for shade: a rose or a sunflower there loses far more)
    expect(shaded.gain).toBeLessThan(open.gain * 0.9)

    // the same six June days again, a week on: with the oak standing, and with it gone
    const still = gain(shaded.after)
    const felled = gain(applyPlantEvent(shaded.after, { kind: 'remove', id: 'p1' }))
    const never = gain(open.after)
    expect(felled.after.plot).toHaveLength(1)
    expect(still.gain).toBeLessThan(never.gain * 0.95)
    expect(felled.gain).toBeGreaterThan(never.gain * 0.99)
  })

  it('roots in the same ground share its water', () => {
    // a dry spell under a hand-set sun
    const drought = { ...MANUAL_CLIMATE }
    const thirsty = (x: number) => ({ species: 'bamboo' as const, x, z: 0, grown: { height: 2, biomass: 3, lsystemProgress: 5 }, rootDepth: 0.8 })
    const dry = (s: PlantSession) => run(applyPlantEvent(s, { kind: 'weather', weather: { temperature: 30, humidity: 0.35, light: 0.9, precipitation: 0, wind: 3 } }), 16)
    const alone = dry(bedOf([thirsty(-5)], drought))
    const crowded = dry(bedOf([thirsty(-5), thirsty(-4.6), thirsty(-4.2), thirsty(-3.8)], drought))
    const apart = dry(bedOf([thirsty(-5), thirsty(5)], drought))
    expect(plant(alone, 'p0').waterStatus).toBeLessThan(0.99)
    // (each plant's stomata shut as it dries, so the crowd shares the shortage as well as the water)
    expect(plant(crowded, 'p0').eco!.supply).toBeLessThan(plant(alone, 'p0').eco!.supply * 0.85)
    expect(plant(apart, 'p0').eco!.supply).toBeCloseTo(plant(alone, 'p0').eco!.supply, 2)
    // …and it is drier under them than across the bed
    const { water } = crowded.ecosystem!.fields
    const pore = porosityField(GRID, 'loam', crowded.ecosystem!.seed)
    const sat = (x: number) => water[(2 * 16 + 8) * 16 + x] / pore[(2 * 16 + 8) * 16 + x]
    expect(sat(2)).toBeLessThan(sat(13) - 0.05)
  })
})

describe('the ecosystem step', () => {
  it('is pure, and every backend and picture setting gives the same community', async () => {
    const s = run(garden(createClimate({ day: 150 })), 1)
    const start = { ...s, ecosystem: { ...s.ecosystem!, tick: ECO_STEPS } }
    const frozen = deepFreeze(structuredClone(start))
    stepSession(frozen)
    expectNotMutated(frozen)

    const pure = community(run(start, 3))
    expect(community(run(start, 3, { portraits: false }))).toEqual(pure)
    const copy = () => ({ ...start, ecosystem: { ...start.ecosystem, fields: structuredClone(start.ecosystem.fields) } })
    expect(community(run(copy(), 3, { engine: ownedEngine(jsKernelFor(GRID)) }))).toEqual(pure)
    const wasm = await loadWasmKernel(GRID)
    if (wasmKernelBuilt()) expect(community(run(copy(), 3, { engine: ownedEngine(wasm!) }))).toEqual(pure)
  })

  it('does not depend on which plant is selected', () => {
    let s = garden()
    const other = run(s, 6)
    for (const id of ['p3', 'p1', 'p5']) s = run(applyPlantEvent(s, { kind: 'focus', id }), 2)
    expect(community(s)).toEqual(community(other))
    // the selected plant's slice shows the shared soil
    expect(s.soil.supply).toBe(plant(s, 'p5').eco!.supply)
    expect(s.soil).toBe(plant(s, 'p5').soil)
    expect(s.soil.rootDepth).toBeCloseTo(plant(s, 'p5').eco!.rootDepth, 1)
  })

  it('replays bit for bit from its journal, every kind of input included', () => {
    const origin = { species: 'rose' as const, soilProfile: 'loam' as const, weather: FAIR, climate: createClimate(), ecosystem: true }
    let live = createPlantSession(origin)
    let journal: PlantJournal = { origin, events: [] }
    const inputs: PlantEvent[] = [
      { kind: 'focus', id: 'p1' },
      { kind: 'species', species: 'fern' },
      { kind: 'replant', species: 'ivy' },
      { kind: 'remove', id: 'p1' },
      { kind: 'sow', species: 'oak', x: -0.4, z: 4.6 },
      { kind: 'water', x: -0.4, z: 4.6, pours: 4 },
      { kind: 'soil', soilProfile: 'limestone' },
      { kind: 'ecosystem', on: false },
      { kind: 'ecosystem', on: true },
    ]
    for (const ev of inputs) {
      for (let i = 0; i < 9; i++) live = stepSession(live)
      journal = journalEvent(journal, ev, live.steps)
      live = applyPlantEvent(live, ev)
    }
    for (let i = 0; i < 9; i++) live = stepSession(live)
    expect(live.ecosystem!.grid).toEqual(GARDEN_GRID)
    expect(live.plot.map((p) => p.id)).toEqual(['p0', 'p2', 'p3', 'p4', 'p5', 'p6'])
    expect(replayPlant(journal, live.steps)).toEqual(live)
  })

  it('leaves the bed as it was when it is turned off', () => {
    const s = run(garden(), 2)
    const off = applyPlantEvent(s, { kind: 'ecosystem', on: false })
    expect(off.ecosystem).toBeNull()
    expect(off.plot.every((p) => p.eco === undefined)).toBe(true)
    expect(off.plot.map((p) => p.height)).toEqual(s.plot.map((p) => p.height))
    expect(run(off, 1).plot).toHaveLength(6)
  })
})

describe('life and death', () => {
  it('derives a child from its parent and its place among the children', () => {
    expect(childSeed(5, 0)).toBe(childSeed(5, 0))
    const seeds = new Set(Array.from({ length: 2000 }, (_, i) => childSeed(5 + (i % 40), Math.floor(i / 40))))
    expect(seeds.size).toBe(2000)
    expect(seeds.has(0)).toBe(false)
  })

  it('throws seeds the way the species does: at its feet, down the wind, or by a runner', () => {
    const away = (species: SpeciesId, wind = 2.6, height = 1.5) => {
      const r = Array.from({ length: 400 }, (_, n) => disperse(7, n, SPECIES_ECOLOGY[species], height, wind))
      const mean = r.reduce((a, [x, z]) => [a[0] + x / 400, a[1] + z / 400], [0, 0])
      return { mean: r.reduce((a, [x, z]) => a + Math.hypot(x, z) / 400, 0), drift: Math.hypot(...mean), max: Math.max(...r.map(([x, z]) => Math.hypot(x, z))) }
    }
    expect(away('sunflower').mean).toBeLessThan(1.6)
    expect(away('bamboo').max).toBeLessThan(1.5)
    expect(away('oak').mean).toBeGreaterThan(2.5)
    expect(away('fern').drift).toBeGreaterThan(0.25 * away('fern').mean) // spores go downwind
    expect(away('oak').drift).toBeLessThan(0.15 * away('oak').mean) // jays do not
    expect(away('fern', 6).mean).toBeGreaterThan(away('fern', 1).mean * 1.5)
  })

  it('makes seed in proportion to its size and its reserve', () => {
    const s = bedOf([{ species: 'rose', x: 0, z: 0, grown: { biomass: 6 } }])
    const p = plant(s, 'p0')
    const at = (biomass: number, reserve: number) => seedCount({ ...p, biomass, eco: { ...p.eco!, reserve } })
    expect(at(6, 1)).toBe(5)
    expect(at(6, 0.5)).toBe(2)
    expect(at(100, 1)).toBe(SPECIES_ECOLOGY.rose.maxSeeds)
  })

  it('starves in deep shade, and the last plant’s remains stay', () => {
    const poor = { ...bedOf([{ species: 'rose', x: 0, z: 0, grown: YOUNG_FERN }, { species: 'fern', x: 3, z: 0, grown: YOUNG_FERN }], JUNE) }
    const starving = { ...poor, plot: poor.plot.map((p) => ({ ...p, eco: { ...p.eco!, reserve: p.id === 'p0' ? 0 : 1 } })), weather: FAIR }
    // (the reserve is only looked at once a day, at midnight)
    const night = { ...starving, climate: { ...JUNE, offsets: { ...JUNE.offsets, light: 0 } } }
    const after = run(night, 2)
    expect(after.plot.map((p) => p.id)).toEqual(['p1'])
    expect(after.focusId).toBe('p1')
    expect(after.species).toBe('fern')
    expect(after.ecosystem!.log.at(-1)).toMatchObject({ id: 'p0', what: 'starved' })
    const last = run({ ...after, plot: after.plot.map((p) => ({ ...p, eco: { ...p.eco!, reserve: 0 } })) }, 2)
    expect(last.plot).toHaveLength(1)
  })

  it('raises seedlings in spring, apart from each other and inside the bed, up to the cap', () => {
    // one summer's worth of seed scattered over an otherwise empty bed
    const s = bedOf([{ species: 'oak', x: 0, z: 0 }], createClimate({ day: 90 + 365 }))
    const seedBank = Array.from({ length: 230 }, (_, n) => ({
      n,
      species: 'sunflower' as const,
      seed: childSeed(9, n),
      parent: 'p0',
      generation: 1,
      x: ((n * 37) % 100) / 12 - 4,
      z: ((n * 61) % 100) / 12 - 4,
      day: 300,
    }))
    let next: PlantSession = { ...s, ecosystem: { ...s.ecosystem!, seedBank } }
    next = run(next, 85, { portraits: false })
    const { births } = next.ecosystem!
    expect(births).toBeGreaterThan(20)
    expect(next.plot.length).toBeLessThanOrEqual(POPULATION_CAP)
    expect(next.plot.length).toBe(1 + births)
    for (const p of next.plot) {
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(GARDEN_RADIUS)
      for (const q of next.plot) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(STEM_SPACING)
      if (p.id !== 'p0') expect(p.eco).toMatchObject({ parent: 'p0', generation: 1 })
    }
    expect(new Set(next.plot.map((p) => p.id)).size).toBe(next.plot.length)
    // nothing came up before the ground was warm enough
    expect(next.ecosystem!.log.every((e) => dayOfYear(e.day) > 80)).toBe(true)
  })

  it('has no births or deaths without a calendar', () => {
    const s = garden(MANUAL_CLIMATE)
    const after = run(s, 20, { portraits: false })
    expect(after.plot).toHaveLength(6)
    expect(after.ecosystem).toMatchObject({ births: 0, deaths: 0, seedBank: [] })
    expect(after.plot.every((p) => p.eco!.reserve === 0.6)).toBe(true)
  })
})
