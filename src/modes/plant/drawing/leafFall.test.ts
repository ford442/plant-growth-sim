import { describe, expect, it } from 'vitest'
import { IN_LEAF, type PhenologyState } from '../../../simulation/phenology'
import { seasonLook } from './leafAppearance'
import { FALL_CAPACITY, LITTER_DAYS, LeafFall, type LeafSource } from './leafFall'
import { getMorphedPlant } from './MorphedPlant'
import { dropAt, dropCount, easeRain, MAX_DROPS, RAIN_HEIGHT, type Drop } from './rain'

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
const CALM = { wind: 0, windX: 1, windZ: 0 }

function oak(stage = 3): LeafSource {
  const plant = getMorphedPlant('oak', stage, 5)
  plant.setMorph(0)
  return { leafCount: plant.leafCount, matrices: plant.leafMatrices.array, draws: plant.leafDraws, world: IDENTITY }
}
const autumn = (shed: number, over: Partial<PhenologyState> = {}) => seasonLook('oak', { ...IN_LEAF, stage: 'senescing', senescence: 1, shed, ...over })

/** Heights of the instances that are there. */
const heights = (f: LeafFall) =>
  Array.from({ length: f.count }, (_, i) => i)
    .filter((i) => f.matrices[i * 16 + 15] !== 0)
    .map((i) => f.matrices[i * 16 + 13])

describe('falling leaves', () => {
  it('does nothing in summer', () => {
    const f = new LeafFall()
    const summer = seasonLook('oak')
    expect(f.update(1 / 60, 100, oak(), summer, CALM)).toBe(false)
    expect(f.count).toBe(0)
  })

  it('takes a leaf from where it hung, lets it tumble for a few seconds and lays it on the ground', () => {
    const f = new LeafFall()
    const source = oak()
    f.update(1 / 60, 200, source, autumn(0), CALM)
    f.update(1 / 60, 200, source, autumn(0.1), CALM)
    expect(f.falling).toBeGreaterThan(0)
    const start = Math.max(...heights(f))
    expect(start).toBeGreaterThan(0.5)
    let seconds = 0
    while (f.falling > 0 && seconds < 60) {
      f.update(1 / 60, 200, source, autumn(0.1), CALM)
      seconds += 1 / 60
    }
    expect(seconds).toBeGreaterThan(1)
    expect(seconds).toBeLessThan(15)
    expect(f.count).toBeGreaterThan(0)
    for (const y of heights(f)) {
      expect(y).toBeGreaterThan(0)
      expect(y).toBeLessThan(0.05)
    }
    expect(f.matrices.every(Number.isFinite)).toBe(true)
  })

  it('hangs in the air while the clock is paused', () => {
    const f = new LeafFall()
    const source = oak()
    f.update(1 / 60, 200, source, autumn(0), CALM)
    f.update(1 / 60, 200, source, autumn(0.1), CALM)
    const held = f.matrices.slice()
    expect(f.update(0, 200, source, autumn(0.1), CALM)).toBe(false)
    expect(f.matrices).toEqual(held)
  })

  it('drops each leaf once, however the year is cut into frames', () => {
    const fell = (steps: number) => {
      const f = new LeafFall()
      const source = oak()
      f.update(1 / 60, 200, source, autumn(0), CALM)
      for (let i = 1; i <= steps; i++) f.update(1 / 60, 200, source, autumn((0.8 * i) / steps), CALM)
      for (let i = 0; i < 60; i++) f.update(1 / 60, 200, source, autumn(0.8), CALM)
      return f.count
    }
    // every leaf that is out (at t = 0 the next generation's are still in the bud) and whose turn has come
    const { leafCount, matrices, draws } = oak()
    let expected = 0
    for (let j = 0; j < leafCount; j++) if (draws[j * 3] < 0.8 && matrices[j * 16 + 5] ** 2 + matrices[j * 16 + 4] ** 2 + matrices[j * 16 + 6] ** 2 > 0) expected++
    expect(expected).toBeGreaterThan(10)
    expect(fell(40)).toBe(expected)
    expect(fell(400)).toBe(expected)
  })

  it('misses none when more let go than one frame can take', () => {
    // a made-up plant of 300 leaves shedding a tenth of them a frame
    const f = new LeafFall()
    const leafCount = 300
    const matrices = new Float32Array(leafCount * 16)
    const draws = new Float32Array(leafCount * 3)
    for (let j = 0; j < leafCount; j++) {
      matrices.set([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.1, 0, 0, 2, 0, 1], j * 16)
      draws.set([(j * 0.618034) % 1, 0.5, 0.5], j * 3)
    }
    const source: LeafSource = { leafCount, matrices, draws, world: IDENTITY }
    f.update(1 / 60, 200, source, autumn(0), CALM)
    let shed = 0
    while (shed < 0.99) f.update(1 / 60, 200, source, autumn((shed = Math.min(1, shed + 0.1))), CALM)
    for (let i = 0; i < 60; i++) f.update(1 / 60, 200, source, autumn(shed), CALM)
    expect(f.count).toBe(leafCount)

    // …and none twice when the timeline jumps while a pass is under way
    const g = new LeafFall()
    const fewer = { ...source, leafCount: 250 } // all of them fit on the ground
    const due = (shed: number) => Array.from({ length: fewer.leafCount }, (_, j) => draws[j * 3]).filter((o) => o < shed).length
    g.update(1 / 60, 200, fewer, autumn(0), CALM)
    g.update(1 / 60, 200, fewer, autumn(0.115), CALM)
    expect(g.count).toBeGreaterThan(0)
    expect(g.count).toBeLessThan(due(0.115)) // cut short
    g.update(1 / 60, 230, fewer, autumn(0.7), CALM)
    expect(g.count).toBe(due(0.7))
  })

  it('is already on the ground when the plant is first seen half bare', () => {
    const f = new LeafFall()
    f.update(1 / 60, 250, oak(), autumn(0.7), CALM)
    expect(f.falling).toBe(0)
    expect(f.count).toBeGreaterThan(0)
    expect(Math.max(...heights(f))).toBeLessThan(0.05)
  })

  it('rots away by the next summer', () => {
    const f = new LeafFall()
    f.update(1 / 60, 250, oak(), autumn(0.7), CALM)
    const bare = autumn(1, { stage: 'dormant', leaf: 0 })
    f.update(1 / 60, 251, oak(), bare, CALM)
    for (let day = 251; day < 252 + LITTER_DAYS; day += 5) f.update(1, day, oak(), bare, CALM)
    f.update(1, 253 + LITTER_DAYS, oak(), bare, CALM)
    expect(heights(f)).toEqual([])
  })

  it('stays inside its buffer under a big tree', () => {
    const f = new LeafFall()
    const source = oak(6)
    expect(source.leafCount).toBeGreaterThan(FALL_CAPACITY)
    f.update(1 / 60, 200, source, autumn(0), CALM)
    for (let i = 1; i <= 100; i++) f.update(1 / 60, 200 + i / 2, source, autumn(i / 100), { wind: 8, windX: 1, windZ: 0 })
    expect(f.count).toBeLessThanOrEqual(FALL_CAPACITY)
    expect(f.falling).toBeLessThanOrEqual(FALL_CAPACITY)
    expect(f.matrices.every(Number.isFinite)).toBe(true)
  })
})

describe('rain', () => {
  const drop: Drop = { x: 0, y: 0, z: 0, splash: -1 }

  it('draws more drops the harder it rains, and none when it is dry', () => {
    expect(dropCount(0)).toBe(0)
    const counts = [0.2, 1, 4, 12, 40].map(dropCount)
    expect(counts).toEqual([...counts].sort((a, b) => a - b))
    expect(counts[0]).toBeGreaterThan(0)
    expect(counts[4]).toBeLessThanOrEqual(MAX_DROPS)
  })

  it('falls to the ground inside the disc and splashes there', () => {
    let splashes = 0
    for (let i = 0; i < 60; i++) {
      let above = true
      for (let t = 0; t < 2; t += 1 / 120) {
        dropAt(i, t, 0, drop)
        expect(drop.y).toBeGreaterThanOrEqual(0)
        expect(drop.y).toBeLessThanOrEqual(RAIN_HEIGHT)
        expect(Math.hypot(drop.x, drop.z)).toBeLessThanOrEqual(1)
        if (drop.splash >= 0) {
          expect(drop.y).toBe(0)
          if (above) splashes++
        }
        above = drop.splash < 0
      }
    }
    expect(splashes).toBeGreaterThan(60)
  })

  it('comes on fast, lingers, and stops', () => {
    expect(easeRain(0, 8, 0.2)).toBeGreaterThan(5)
    expect(easeRain(8, 0, 0.2)).toBeGreaterThan(5)
    let r = 8
    for (let i = 0; i < 600; i++) r = easeRain(r, 0, 1 / 60)
    expect(r).toBe(0)
  })
})
