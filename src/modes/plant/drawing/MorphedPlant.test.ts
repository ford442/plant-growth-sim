import { describe, expect, it } from 'vitest'
import { SPECIES_LSYSTEMS, architectureCap } from '../../../simulation/LSystem'
import { SPECIES_PLANS, createPlantMorphs } from '../../../simulation/architecture/species'
import { MAX_ITERATIONS } from '../../../simulation/LSystemMorph'
import { createPlot, slotSeed } from '../../../simulation/plot'
import { getMorphedPlant } from './MorphedPlant'

const SEED = slotSeed(0)

describe('MorphedPlant.top', () => {
  it('is the height of the highest branch vertex in the current pose', () => {
    const p = getMorphedPlant('sunflower', 3, SEED)
    p.setMorph(0)
    const t0 = p.top
    expect(t0).toBeGreaterThan(0)
    p.setMorph(1)
    expect(p.top).toBeGreaterThanOrEqual(t0) // growing towards the next stage never lowers the top
    // at t = 1 the pose is exactly the next generation's segment end points
    const pts = createPlantMorphs(SPECIES_PLANS.sunflower, SEED).morph(3).segmentsTo
    let max = -Infinity
    for (let i = 1; i < pts.length; i += 3) max = Math.max(max, pts[i])
    expect(p.top).toBeCloseTo(Math.max(0, max), 4)
  })

  it('is taller at a later stage', () => {
    const early = getMorphedPlant('oak', 2, SEED)
    const late = getMorphedPlant('oak', 5, SEED)
    early.setMorph(1)
    late.setMorph(1)
    expect(late.top).toBeGreaterThan(early.top)
  })
})

describe('getMorphedPlant: one interpretation per plant', () => {
  it('shares one plant between every view of the same species, seed and stage', () => {
    const a = getMorphedPlant('sunflower', 4, SEED)
    expect(getMorphedPlant('sunflower', 4, SEED)).toBe(a)
    expect(a.seed).toBe(SEED)
    expect(a.stage).toBe(4)
  })

  it('treats another seed as another plant: same branches, its own leaves', () => {
    const a = getMorphedPlant('sunflower', 4, slotSeed(0))
    const b = getMorphedPlant('sunflower', 4, slotSeed(1))
    expect(b).not.toBe(a)
    a.setMorph(1)
    b.setMorph(1)
    expect(b.segmentCount).toBe(a.segmentCount)
    expect(Array.from(b.branchMatrices.array)).toEqual(Array.from(a.branchMatrices.array))
    expect(Array.from(b.leafMatrices.array)).not.toEqual(Array.from(a.leafMatrices.array))
  })

  it('draws the same plant after a reload: the same seed gives byte-identical leaves', () => {
    const a = getMorphedPlant('oak', 5, SEED)
    a.setMorph(0.5)
    const leaves = Array.from(a.leafMatrices.array)
    const again = createPlantMorphs(SPECIES_PLANS.oak, SEED).morph(5) // a fresh page, no cache
    expect(again.leafCount).toBe(a.leafCount)
    const fresh = getMorphedPlant('oak', 5, SEED)
    fresh.setMorph(0.5)
    expect(Array.from(fresh.leafMatrices.array)).toEqual(leaves)
  })

  it('keeps the whole bed cached, so redrawing it (a focus change) rebuilds nothing', () => {
    const bed = createPlot()
    const stage = (species: string) => (species === 'bamboo' ? 5 : 4)
    const first = bed.map((ind) => getMorphedPlant(ind.species, stage(ind.species), ind.seed))
    expect(new Set(first).size).toBe(bed.length)
    // the bed's second pass, then the focused plant's architecture view (slot 0)
    const second = bed.map((ind) => getMorphedPlant(ind.species, stage(ind.species), ind.seed))
    second.forEach((p, i) => expect(p).toBe(first[i]))
    expect(getMorphedPlant(bed[0].species, stage(bed[0].species), bed[0].seed)).toBe(first[0])
  })

  it('never draws more than the species budget, however late the stage', () => {
    for (const id of ['bamboo', 'rose', 'fern'] as const) {
      const def = SPECIES_LSYSTEMS[id]
      const plant = getMorphedPlant(id, MAX_ITERATIONS, SEED)
      expect(plant.stage, id).toBe(architectureCap(def, MAX_ITERATIONS))
      expect(plant.segmentCount, id).toBeLessThanOrEqual(def.maxSegments ?? 8000)
    }
    expect(getMorphedPlant('bamboo', 7, SEED).segmentCount).toBe(3125) // not 78 125
  })
})
