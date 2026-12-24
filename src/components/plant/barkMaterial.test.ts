import { describe, expect, it } from 'vitest'
import { barkHeight } from './barkMaterial'

describe('barkHeight', () => {
  it('tiles around the stem and along it, so the normal map shows no seam', () => {
    for (let i = 0; i <= 20; i++) {
      const x = i / 20
      expect(barkHeight(0, x)).toBeCloseTo(barkHeight(1, x), 6)
      expect(barkHeight(x, 0)).toBeCloseTo(barkHeight(x, 1), 6)
    }
  })
})
