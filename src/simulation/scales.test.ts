import { describe, expect, it } from 'vitest'
import { GEM_SCALE_CAMERA, SCALE_CAMERA } from './scales'

describe('scale cameras', () => {
  it('defines valid framing and orbit limits for every plant and gem scale', () => {
    for (const camera of [...Object.values(SCALE_CAMERA), ...Object.values(GEM_SCALE_CAMERA)]) {
      const distance = Math.hypot(...camera.position.map((v, i) => v - camera.target[i]))
      expect(camera.near).toBeGreaterThan(0)
      expect(camera.far).toBeGreaterThan(camera.near)
      expect(camera.minDistance).toBeGreaterThan(0)
      expect(distance).toBeGreaterThanOrEqual(camera.minDistance)
      expect(distance).toBeLessThanOrEqual(camera.maxDistance)
    }
    expect(SCALE_CAMERA.cellular.near).toBeLessThan(SCALE_CAMERA.architecture.near)
    expect(GEM_SCALE_CAMERA.lattice.near).toBeLessThan(GEM_SCALE_CAMERA.crystal.near)
  })
})
