import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { createClimate } from '../simulation/climate'
import { ENVIRONMENT_MEAN, STUDIO, skyDistance, skyLight, skyRadiance } from './sky'
import { QUALITY, QUALITY_TIERS } from './quality'
import { SkyEnvironment, type EnvironmentFilter } from './skyEnvironment'

const SLOW = 0.02
const at = (hour: number) => skyLight(createClimate({ day: 172 + hour / 24 }), SLOW)
const luminance = (c: ArrayLike<number>, i: number) => 0.2126 * c[i] + 0.7152 * c[i + 1] + 0.0722 * c[i + 2]
const sphere = new THREE.SphereGeometry(1, 48, 24).attributes['position'].array

describe('the sky as a light source', () => {
  it('is as bright as the map the lights were balanced with, whatever the hour', () => {
    const out = new Float32Array(sphere.length)
    for (const hour of [0, 5, 8, 12, 19.5]) {
      skyRadiance(at(hour), sphere, out)
      let [sum, weights] = [0, 0]
      for (let i = 0; i < out.length; i += 3) {
        const w = Math.sqrt(Math.max(0, 1 - sphere[i + 1] ** 2))
        sum += w * luminance(out, i)
        weights += w
      }
      expect(sum / weights).toBeCloseTo(ENVIRONMENT_MEAN, 4)
      expect(out.every((c) => c >= 0 && Number.isFinite(c))).toBe(true)
    }
  })

  it('is brightest on the sun’s side, morning and evening', () => {
    for (const hour of [6, 18.5]) {
      const light = at(hour)
      const out = new Float32Array(sphere.length)
      skyRadiance(light, sphere, out)
      let best = 0
      for (let i = 0; i < out.length; i += 3) if (luminance(out, i) > luminance(out, best)) best = i
      const towards = sphere[best] * light.sun[0] + sphere[best + 1] * light.sun[1] + sphere[best + 2] * light.sun[2]
      expect(towards, `${hour} h`).toBeGreaterThan(0.9)
    }
  })
})

describe('SkyEnvironment', () => {
  const filter = () => {
    const disposed = vi.fn()
    const own: EnvironmentFilter = { fromScene: () => ({ texture: new THREE.Texture(), dispose: disposed }), dispose: () => {} }
    return { own, disposed }
  }

  it('bakes once, and again only when the sky has moved past the step', () => {
    const { own, disposed } = filter()
    const env = new SkyEnvironment(own)
    const step = QUALITY.high.skyStep
    for (let i = 0; i < 100; i++) env.follow(at(12), step) // (a new object each time, as the climate gives)
    expect(env.bakes).toBe(1)
    const first = env.texture
    expect(skyDistance(at(12), at(12.02))).toBeLessThan(step)
    env.follow(at(12.02), step)
    expect(env.texture).toBe(first)
    env.follow(at(19), step)
    expect(env.bakes).toBe(2)
    expect(env.texture).not.toBe(first)
    expect(disposed).toHaveBeenCalledTimes(1)
  })

  it('follows a day in a few dozen bakes at every tier, not one a frame', () => {
    for (const tier of QUALITY_TIERS) {
      const env = new SkyEnvironment(filter().own)
      for (let minute = 0; minute < 24 * 60; minute++) env.follow(at(minute / 60), QUALITY[tier].skyStep)
      expect(env.bakes, tier).toBeGreaterThan(3)
      expect(env.bakes, tier).toBeLessThan(80)
    }
  })

  it('has nothing to do under manual weather, whose light is one object', () => {
    const env = new SkyEnvironment(filter().own)
    env.follow(STUDIO, 0)
    env.follow(STUDIO, 0)
    expect(env.bakes).toBe(1)
  })
})
