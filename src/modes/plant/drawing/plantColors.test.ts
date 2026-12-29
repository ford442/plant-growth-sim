import { describe, expect, it } from 'vitest'
import { SPECIES_PLANS } from '../../../simulation/architecture/species'
import { DEFAULT_LEAF_COLOR, DRY_LEAF, DRY_STEM, WILT, plantColors } from './plantColors'

describe('plantColors', () => {
  it('draws a watered plant in its species colours', () => {
    for (const def of Object.values(SPECIES_PLANS)) {
      const c = plantColors(def, 1)
      expect(c.stem).toBe(def.color)
      expect(c.leaf).toBe(def.leafColor ?? DEFAULT_LEAF_COLOR)
      expect(c.healthyLeaf).toBe(c.leaf)
    }
  })

  it('switches to the dry colours below the wilting threshold, and only below it', () => {
    const def = SPECIES_PLANS.sunflower
    expect(plantColors(def, WILT - 0.01)).toMatchObject({ stem: DRY_STEM, twig: DRY_STEM, leaf: DRY_LEAF })
    expect(plantColors(def, WILT)).toMatchObject({ stem: def.color, leaf: def.leafColor })
  })

  it('keeps the healthy leaf colour available for the node material while wilting', () => {
    const def = SPECIES_PLANS.oak
    expect(plantColors(def, 0).healthyLeaf).toBe(def.leafColor)
  })

  it('falls back to the default leaf colour for a preset without one', () => {
    expect(plantColors({ color: '#123456' }, 1).leaf).toBe(DEFAULT_LEAF_COLOR)
  })
})
