import { describe, expect, it } from 'vitest'
import { LEAF_STRIDE } from '../../../simulation/LSystemMorph'
import { IN_LEAF } from '../../../simulation/phenology'
import type { SpeciesId } from '../../../simulation/species'
import { seasonLook } from '../drawing/leafAppearance'
import { getMorphedPlant } from '../drawing/MorphedPlant'
import { ShootPath } from './shootPath'

const SEED = 11
const summer = seasonLook('oak')

function pathOf(species: SpeciesId, stage: number, t = 0.4) {
  const plant = getMorphedPlant(species, stage, SEED)
  plant.setMorph(t)
  const path = new ShootPath(plant)
  path.measure(seasonLook(species))
  return { plant, path }
}

describe('ShootPath', () => {
  it.each(['sunflower', 'oak', 'bamboo', 'fern', 'rose', 'ivy'] as const)('%s: from the stem base to the blade without a jump', (species) => {
    const { plant, path } = pathOf(species, 4)
    path.scale = 0.3
    const a = new Float32Array(3)
    const b = new Float32Array(3)
    const reach = plant.top * path.scale
    for (const u of [0.05, 0.5, 0.95]) {
      const leaf = path.pick(u)
      const length = path.length(leaf)
      path.at(leaf, 0, a)
      expect(Math.hypot(a[0], a[1], a[2]), 'starts at the base').toBeLessThan(0.02 * reach)
      const step = length / 400
      for (let d = step; d <= length; d += step) {
        path.at(leaf, d, b)
        expect(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2])).toBeLessThan(0.06 * reach)
        a.set(b)
      }
      // …and ends on that leaf, out along the blade
      path.at(leaf, length, b)
      const o = leaf * LEAF_STRIDE
      const base = [0, 1, 2].map((k) => plant.leafPose[o + k] * path.scale)
      const off = Math.hypot(b[0] - base[0], b[1] - base[1], b[2] - base[2])
      expect(off).toBeGreaterThan(0)
      expect(off).toBeLessThan(0.5 * reach)
    }
  })

  it('sends water to leaves in proportion to their area, and to none that are gone', () => {
    const { plant, path } = pathOf('oak', 4)
    const hits = new Map<number, number>()
    const N = 20_000
    for (let i = 0; i < N; i++) {
      const j = path.pick((i + 0.5) / N)
      hits.set(j, (hits.get(j) ?? 0) + 1)
    }
    const size = (j: number) => plant.leafPose[j * LEAF_STRIDE + 6]
    const area = Array.from({ length: plant.leafCount }, (_, j) => size(j) ** 2).reduce((x, y) => x + y)
    for (const [j, n] of hits) expect(n / N).toBeCloseTo(size(j) ** 2 / area, 3)

    path.measure({ ...summer, shed: 1 })
    expect(path.pick(0.5)).toBe(-1)
    path.measure(seasonLook('oak', { ...IN_LEAF, stage: 'dormant', leaf: 0 }))
    expect(path.pick(0.5)).toBe(-1)
  })

  it('knows a leaf again at the next stage, in the same place', () => {
    const { path: young, plant } = pathOf('oak', 3, 1)
    const { path: older } = pathOf('oak', 4, 0)
    const a = new Float32Array(3)
    const b = new Float32Array(3)
    for (const u of [0.1, 0.5, 0.9]) {
      const leaf = young.pick(u)
      const same = older.find(plant, leaf)
      expect(same).toBeGreaterThanOrEqual(0)
      young.at(leaf, young.length(leaf) / 2, a)
      older.at(same, older.length(same) / 2, b)
      expect(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])).toBeLessThan(0.05 * plant.top)
    }
  })
})
