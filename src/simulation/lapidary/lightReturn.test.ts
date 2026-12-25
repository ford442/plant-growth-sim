import { describe, expect, it } from 'vitest'
import { GEMSTONE_PRESETS } from '../GemstonePresets'
import { CUT_DESIGNS, cutPolyhedron, type CutParams } from './cuts'
import { LINES, fresnel, indexAt, lightReturn, type LightOptions } from './lightReturn'

const { diamond, quartz, ruby, emerald, topaz } = GEMSTONE_PRESETS
const brilliant = (over: Partial<CutParams> = {}) => cutPolyhedron('roundBrilliant', { ...CUT_DESIGNS.roundBrilliant.defaults, ...over })
const trace = (over: Partial<CutParams>, gem = diamond, options?: LightOptions) => lightReturn(brilliant(over), gem.optics, options)
/** A viewer (and lamp) looking straight down: a window is seen as see-through from here. */
const FACE_ON: LightOptions = { lightCone: 10, tableOnly: true }

describe('the material', () => {
  it('the index interval between the B and G lines is the published dispersion', () => {
    const published = [
      [diamond, 0.044],
      [quartz, 0.013],
      [ruby, 0.018],
      [emerald, 0.014],
      [topaz, 0.014],
    ] as const
    for (const [def, dispersion] of published) {
      expect(def.optics.dispersion).toBeCloseTo(dispersion, 3)
      expect(indexAt(def.optics, LINES.G) - indexAt(def.optics, LINES.B)).toBeCloseTo(dispersion, 3)
      expect(indexAt(def.optics, LINES.D)).toBe(def.optics.ior)
    }
  })

  it('Fresnel: 17% off a diamond head-on, all of it past the critical angle', () => {
    expect(fresnel(1, 1 / 2.417)).toBeCloseTo(0.172, 3)
    expect(fresnel(1, 2.417)).toBeCloseTo(0.172, 3) // the same from inside
    const critical = Math.asin(1 / 2.417)
    expect(fresnel(Math.cos(critical + 0.01), 2.417)).toBe(1)
    expect(fresnel(Math.cos(critical - 0.01), 2.417)).toBeLessThan(1)
  })
})

describe('light return', () => {
  it('accounts for every bit of light', () => {
    for (const def of [diamond, quartz]) {
      const r = trace({}, def)
      expect(r.returned + r.leakage + r.glare + r.trapped).toBeCloseTo(1, 9)
      expect(r.trapped).toBeLessThan(0.05) // a diamond holds on to a little for more than the 24 bounces followed
      expect(r.brightness).toBeLessThan(r.returned)
    }
  })

  it('is deterministic per seed, and the seed is only sampling noise', () => {
    const a = trace({}, diamond, { seed: 1 })
    expect(trace({}, diamond, { seed: 1 })).toEqual(a)
    const b = trace({}, diamond, { seed: 2 })
    expect(b).not.toEqual(a)
    expect(Math.abs(b.brightness / a.brightness - 1)).toBeLessThan(0.05)
  })

  it('no light falling on the table leaks through the pavilion of a well-proportioned diamond', () => {
    expect(trace({}, diamond, FACE_ON).window).toBe(0)
  })

  it('a flat pavilion is a window', () => {
    const flat = trace({ pavilionAngle: 0.5 }, diamond, FACE_ON)
    expect(flat.window).toBeGreaterThan(0.6)
    expect(flat.brightness).toBeLessThan(0.3 * trace({}, diamond, FACE_ON).brightness)
  })

  it('quartz cut to a diamond’s angles leaks more: it needs a deeper pavilion', () => {
    expect(trace({}, quartz).leakage).toBeGreaterThan(1.3 * trace({}, diamond).leakage)
  })

  it('brightness: the ideal pavilion beats a shallow one, which beats a deep one', () => {
    for (const seed of [1, 42]) {
      const ideal = trace({ crownAngle: 34.5, pavilionAngle: 40.75 }, diamond, { seed }).brightness
      const shallow = trace({ crownAngle: 34.5, pavilionAngle: 36 }, diamond, { seed }).brightness
      const deep = trace({ crownAngle: 34.5, pavilionAngle: 50 }, diamond, { seed }).brightness
      expect(ideal).toBeGreaterThan(1.05 * shallow)
      expect(shallow).toBeGreaterThan(1.02 * deep)
    }
  })

  it('fire: diamond shows more than every other stone here, and quartz least', () => {
    const fire = (gem: typeof diamond) => trace({}, gem).fire
    expect(fire(diamond)).toBeGreaterThan(1.5 * fire(quartz))
    for (const gem of [ruby, emerald, topaz]) expect(fire(diamond)).toBeGreaterThan(fire(gem))
  })

  it('no dispersion, no fire', () => {
    expect(lightReturn(brilliant(), { ior: 2.417, dispersion: 0 }).fire).toBe(0)
  })
})
