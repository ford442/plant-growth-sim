import { describe, expect, it } from 'vitest'
import { CLIMATE_PRESETS, createClimate } from '../simulation/climate'
import { solarPosition, sunVector } from '../simulation/solar'
import { KEY_LIGHT_POSITION } from './keyLight'
import { MIN_LIGHT_ELEVATION, STUDIO, skyColor, skyDistance, skyLight, timeLapse } from './sky'

const at = (day: number, over = {}) => createClimate({ day, ...over })
const SLOW = 0.02
const DEFAULT = 0.5
const luminance = (c: number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

describe('skyLight', () => {
  it('is the old studio light under manual weather', () => {
    const s = skyLight(at(200, { manual: true }), SLOW)
    expect(s).toBe(STUDIO)
    const l = Math.hypot(...KEY_LIGHT_POSITION)
    KEY_LIGHT_POSITION.forEach((x, k) => expect(s.direction[k]).toBeCloseTo(x / l, 12))
  })

  it('stands where the climate’s sun does when a day can be watched', () => {
    const day = 172 + 15 / 24
    const sun = sunVector(solarPosition(day, CLIMATE_PRESETS.temperate.latitude))
    const s = skyLight(at(day), SLOW)
    for (let k = 0; k < 3; k++) {
      expect(s.sun[k]).toBeCloseTo(sun[k], 10)
      expect(s.direction[k]).toBeCloseTo(sun[k], 10)
    }
  })

  it('is dim at night, never black, and never lit from below', () => {
    for (let h = 0; h < 24; h++) {
      const s = skyLight(at(20 + h / 24), SLOW)
      expect(s.direction[1]).toBeGreaterThanOrEqual(Math.sin(MIN_LIGHT_ELEVATION) - 1e-9)
      expect(s.key.intensity + s.ambient).toBeGreaterThan(0.5)
    }
    const [night, noon] = [skyLight(at(172), SLOW), skyLight(at(172.5), SLOW)]
    expect(night.daylight).toBe(0)
    expect(noon.daylight).toBe(1)
    expect(night.key.intensity).toBeLessThan(0.6 * noon.key.intensity)
    expect(luminance(night.horizon)).toBeLessThan(0.5 * luminance(noon.horizon))
  })

  it('does not strobe at time-lapse speed: through a day it barely moves, through a year it does', () => {
    expect(timeLapse(SLOW)).toBe(0)
    expect(timeLapse(DEFAULT)).toBe(1)
    const start = skyLight(at(100), DEFAULT)
    for (let h = 0; h < 30; h++) expect(skyDistance(start, skyLight(at(100 + h / 24), DEFAULT))).toBeLessThan(0.02)
    const [june, december] = [skyLight(at(172), DEFAULT), skyLight(at(355), DEFAULT)]
    expect(june.direction[1]).toBeGreaterThan(december.direction[1] + 0.3)
  })
})

describe('skyColor', () => {
  it('is a colour in every direction, brighter at the horizon than overhead', () => {
    for (const h of [0, 6, 12, 18]) {
      const s = skyLight(at(100 + h / 24), SLOW)
      const c = [0, 0, 0]
      for (const [x, y, z] of [[1, 0, 0], [0, 1, 0], [0, -1, 0], s.sun]) {
        skyColor(s, x, y, z, c)
        for (const v of c) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(1)
        }
      }
      const [low, high] = [[0, 0, 0], [0, 0, 0]]
      skyColor(s, 0, 0, -1, low)
      skyColor(s, 0, 1, 0, high)
      expect(luminance(low)).toBeGreaterThan(luminance(high))
    }
  })
})
