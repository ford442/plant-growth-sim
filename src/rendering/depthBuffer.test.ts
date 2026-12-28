import { describe, expect, it } from 'vitest'
import { GEM_SCALE_CAMERA, SCALE_CAMERA, type ScaleCamera } from '../simulation/scales'
import { depthFlags, describeDepth, fittedNear, fixedPointStep, pickDepthMode } from './depthBuffer'

describe('which depth buffer', () => {
  it('is reversed where it can be, logarithmic where it cannot or the URL says so', () => {
    expect(pickDepthMode(true, '')).toBe('reversed')
    expect(pickDepthMode(false, '')).toBe('log')
    expect(pickDepthMode(true, '?quality=low&depth=log')).toBe('log')
    // nothing can ask for what the device does not have
    expect(pickDepthMode(false, '?depth=reversed')).toBe('log')
  })

  it('asks three for exactly one kind', () => {
    for (const mode of ['reversed', 'log'] as const) {
      const flags = depthFlags(mode)
      expect(flags.reversedDepthBuffer).not.toBe(flags.logarithmicDepthBuffer)
    }
  })

  it('reads what either renderer got', () => {
    expect(describeDepth({ capabilities: { reversedDepthBuffer: true, logarithmicDepthBuffer: false } })).toBe('reversed')
    expect(describeDepth({ capabilities: { reversedDepthBuffer: false, logarithmicDepthBuffer: true } })).toBe('log')
    expect(describeDepth({ isWebGPURenderer: true, reversedDepthBuffer: true })).toBe('reversed')
    expect(describeDepth({ isWebGPURenderer: true, logarithmicDepthBuffer: true })).toBe('log')
    expect(describeDepth({ isWebGPURenderer: true })).toBe(null)
  })
})

/**
 * The canvas's depth buffer is commonly 24-bit fixed point, where reversed depth is no more precise
 * than ordinary depth. The software GL of the browser tests cannot show a loss there: it reports 24
 * bits and stores floats. So the precision is held here, by the arithmetic.
 */
describe('the near plane that follows the camera', () => {
  /** Closest two layers of any view are drawn: the root lines in front of the soil slice (`SoilView`). */
  const CLOSEST_LAYERS = 0.004
  const PARASITE: ScaleCamera = { position: [0, 0, 34], target: [0, 0, 0], fov: 45, near: 0.05, far: 300, minDistance: 1.5, maxDistance: 45 }
  const scales = Object.entries<ScaleCamera>({ ...SCALE_CAMERA, ...GEM_SCALE_CAMERA, parasite: PARASITE })

  it.each(scales)('%s: layers stay apart on a 24-bit buffer, at any zoom', (_, c) => {
    for (const distance of [c.minDistance, Math.hypot(...c.position), c.maxDistance]) {
      const near = fittedNear('reversed', c.near, distance)
      expect(near).toBeLessThanOrEqual(Math.max(c.near, distance / 50)) // cuts into nothing a person looks at
      expect(fixedPointStep(distance, near, c.far)).toBeLessThan(CLOSEST_LAYERS / 10)
    }
  })

  it('is needed: with its own near plane the cellular view could not tell its layers apart', () => {
    const { near, far } = SCALE_CAMERA.cellular
    expect(fixedPointStep(10, near, far)).toBeGreaterThan(0.005)
  })

  it('never comes nearer than the scale asks for, and leaves log depth alone', () => {
    expect(fittedNear('reversed', 0.05, 1)).toBe(0.05)
    expect(fittedNear(null, 0.001, 10)).toBeCloseTo(0.1)
    expect(fittedNear('log', 0.001, 10)).toBe(0.001)
  })
})
