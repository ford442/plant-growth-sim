import { describe, expect, it } from 'vitest'
import { deepFreeze, expectNotMutated } from '../../testing/deepFreeze'
import { createCrystalState, specimenPolyhedron, stepCrystal, type CrystalState } from '../CrystalGrowth'
import { polyhedronVolume } from '../CrystalHabit'
import { gemAppearance } from '../GemOptics'
import { GEMSTONE_IDS, GEMSTONE_PRESETS, type GemstoneId, type GeologyState } from '../GemstonePresets'
import { CUT_DESIGNS, cutPolyhedron, type CutId, type CutParams } from './cuts'
import { bestOrientation, fitCut, placeCut, type CutOrientation } from './fit'
import { CLARITY_GRADES, gradeCut, gradeColour, gradeStone, orientationWorth, starStrength, throughMaterial, zoneVolumes } from './grade'
import { absorbance, zoneProfile } from './zoning'

type Phase = Partial<GeologyState> & { days: number }
const conditions = ({ temperature, pressure, saturation, impurity }: Phase) =>
  Object.fromEntries(Object.entries({ temperature, pressure, saturation, impurity }).filter(([, v]) => v !== undefined)) as Partial<GeologyState>

/** Grow a stone through phases of conditions (over its own defaults). */
function grow(id: GemstoneId, phases: Phase[]): { crystal: CrystalState; env: GeologyState } {
  const base = GEMSTONE_PRESETS[id].defaults
  let env = { ...base, ...conditions(phases[0]) }
  let crystal = createCrystalState(id, env)
  for (const phase of phases) {
    env = { ...base, ...conditions(phase) }
    for (let t = 0; t < phase.days; t += 0.25) crystal = stepCrystal(crystal, id, env, 0.25)
  }
  return { crystal, env }
}

const UPRIGHT: CutOrientation = { tilt: 0, azimuth: 0, spin: 0 }
const FLAT: CutOrientation = { tilt: 90, azimuth: 0, spin: 0 }

function cutStone(id: GemstoneId, grown: ReturnType<typeof grow>, cut: CutId = 'roundBrilliant', o = UPRIGHT, shrink = 1) {
  const def = GEMSTONE_PRESETS[id]
  const poly = cutPolyhedron(cut, CUT_DESIGNS[cut].defaults)
  const full = fitCut(specimenPolyhedron(def, grown.crystal.h), poly, o)
  const fit = { ...full, scale: full.scale * shrink, volume: full.volume * shrink ** 3, offset: full.offset }
  const placed = placeCut(poly, fit)
  return { fit, placed, poly, grade: gradeStone(def, grown.crystal, grown.env, cut, fit, poly, placed) }
}

const SLOW = 1.12
const FAST = 1.9

describe('clarity comes from the zones the cut contains', () => {
  const slow = grow('emerald', [{ days: 30, saturation: SLOW }])
  const fast = grow('emerald', [{ days: 8, saturation: FAST }])
  const rimmed = grow('emerald', [{ days: 30, saturation: SLOW }, { days: 5, saturation: FAST }])

  it('zone volumes add up to the stone', () => {
    const { placed } = cutStone('emerald', rimmed)
    const volumes = zoneVolumes(GEMSTONE_PRESETS.emerald, rimmed.crystal, placed)
    expect(volumes).toHaveLength(rimmed.crystal.zones.length)
    expect(volumes.reduce((a, b) => a + b, 0)).toBeCloseTo(polyhedronVolume(placed), 6)
    expect(volumes.filter((v) => v > 0).length).toBeGreaterThan(1)
  })

  it('slow growth grades better than fast growth', () => {
    const a = cutStone('emerald', slow).grade.clarity
    const b = cutStone('emerald', fast).grade.clarity
    expect(a.trapped).toBe(0)
    expect(b.trapped).toBeGreaterThan(0.9)
    expect(CLARITY_GRADES.indexOf(a.grade)).toBeLessThan(CLARITY_GRADES.indexOf(b.grade))
  })

  it('a cut that avoids the fast-grown rim grades better than one that reaches into it', () => {
    const whole = cutStone('emerald', rimmed).grade.clarity
    const inner = cutStone('emerald', rimmed, 'roundBrilliant', UPRIGHT, 0.6).grade.clarity
    expect(whole.trapped).toBeGreaterThan(0)
    expect(whole.worstZone!.index).toBeGreaterThan(0)
    expect(inner.trapped).toBeLessThan(whole.trapped)
    expect(inner.index).toBeLessThan(whole.index)
  })
})

describe('colour comes from growth and orientation', () => {
  it('a ruby looks redder down the c-axis than across it, and the grade says so', () => {
    const ruby = grow('ruby', [{ days: 25 }])
    const down = cutStone('ruby', ruby, 'oval', UPRIGHT).grade.colour
    const across = gradeColour(GEMSTONE_PRESETS.ruby, cutStone('ruby', ruby, 'oval', UPRIGHT).grade.appearance, { tableToC: 0 }, 2)
    const same = gradeColour(GEMSTONE_PRESETS.ruby, cutStone('ruby', ruby, 'oval', UPRIGHT).grade.appearance, { tableToC: 90 }, 2)
    expect(down.saturation).toBeGreaterThan(0.6)
    expect(same.faceUp).not.toBe(across.faceUp)
  })

  it('an undoped diamond is near the top of the D–Z scale, a nitrogen-rich one is fancy', () => {
    const pure = cutStone('diamond', grow('diamond', [{ days: 25, impurity: 0 }])).grade.colour
    const yellow = cutStone('diamond', grow('diamond', [{ days: 25, impurity: 1 }])).grade.colour
    expect('DEFGH').toContain(pure.grade)
    expect(yellow.grade).toMatch(/^Fancy/)
  })

  it('Beer–Lambert: twice the depth squares the transmission', () => {
    expect(throughMaterial('#80ff40', 1)).toBe('#80ff40')
    expect(throughMaterial('#80ff40', 2)).toBe('#40ff10')
    expect(throughMaterial('#80ff40', 0)).toBe('#ffffff')
  })
})

describe('the star', () => {
  const ruby = GEMSTONE_PRESETS.ruby
  const silk = ruby.look.inclusions.density
  it('needs a silky stone, a dome and an upright c-axis', () => {
    expect(starStrength(ruby, 'cabochon', silk, 90)).toBe(1)
    expect(starStrength(ruby, 'cabochon', silk, 60)).toBeGreaterThan(0)
    expect(starStrength(ruby, 'cabochon', silk, 60)).toBeLessThan(1)
    expect(starStrength(ruby, 'cabochon', silk, 0)).toBe(0)
    expect(starStrength(ruby, 'cabochon', 0, 90)).toBe(0)
    expect(starStrength(ruby, 'roundBrilliant', silk, 90)).toBe(0)
    expect(starStrength(GEMSTONE_PRESETS.emerald, 'cabochon', 1, 90)).toBe(0)
  })

  it('makes the search set a ruby cabochon upright', () => {
    const { crystal, env } = grow('ruby', [{ days: 20, saturation: FAST }])
    const poly = cutPolyhedron('cabochon', CUT_DESIGNS.cabochon.defaults)
    const best = bestOrientation(specimenPolyhedron(ruby, crystal.h), poly, orientationWorth(ruby, 'cabochon', gemAppearance(ruby, crystal, env), poly))
    expect(best.fit.tableToC).toBeCloseTo(90, 5)
  })
})

describe('the cut grade', () => {
  const at = (over: Partial<CutParams>) => gradeCut(GEMSTONE_PRESETS.diamond, 'roundBrilliant', { ...CUT_DESIGNS.roundBrilliant.defaults, ...over })
  it('standard proportions are Excellent by definition; a pavilion far off is not', () => {
    expect(at({})).toMatchObject({ grade: 'Excellent', ratio: 1 })
    const deep = at({ pavilionAngle: 52 })
    expect(deep.ratio).toBeLessThan(0.9)
    expect(deep.grade).not.toBe('Excellent')
  })
  it('a domed stone is not graded for brilliance', () => {
    expect(gradeCut(GEMSTONE_PRESETS.ruby, 'cabochon', CUT_DESIGNS.cabochon.defaults)).toEqual({ grade: null, ratio: 1, light: null })
  })
})

describe('gradeStone', () => {
  it('every gem can be cut in every design, and leaves the crystal untouched', () => {
    for (const id of GEMSTONE_IDS) {
      const g = deepFreeze(grow(id, [{ days: 10 }]))
      for (const cut of Object.keys(CUT_DESIGNS) as CutId[]) {
        const { grade, fit } = cutStone(id, g, cut, FLAT)
        expect(grade.carats).toBeGreaterThan(0)
        expect(grade.width).toBeCloseTo(2 * fit.scale, 9)
        expect(grade.length / grade.width).toBeCloseTo(CUT_DESIGNS[cut].lengthRatio, 9)
        for (const v of [grade.clarity.index, grade.colour.score, grade.star]) {
          expect(v).toBeGreaterThanOrEqual(0)
          expect(v).toBeLessThanOrEqual(1)
        }
      }
      expectNotMutated(g)
    }
  })

  it('carats: 0.2 g each, at the mineral’s density', () => {
    const { grade, fit } = cutStone('diamond', grow('diamond', [{ days: 20 }]))
    expect(grade.carats).toBeCloseTo((fit.volume * 3.52) / 200, 1)
  })
})

describe('zoneProfile', () => {
  const def = GEMSTONE_PRESETS.amethyst
  const banded = grow('amethyst', [{ days: 15, impurity: 0.1 }, { days: 6, impurity: 0.9 }])
  const { grade, placed } = cutStone('amethyst', banded)
  const volumes = zoneVolumes(def, banded.crystal, placed)
  const p = zoneProfile(def, banded.crystal, grade.appearance, volumes)

  it('the iron-rich rim absorbs more than the pale core', () => {
    expect(p.along[(p.samples - 1) * 4 + 1]).toBeGreaterThan(2 * p.along[1])
  })

  it('averaged over the stone it is exactly the appearance the other materials use', () => {
    const one = grow('emerald', [{ days: 10 }])
    const e = cutStone('emerald', one)
    const flat = zoneProfile(GEMSTONE_PRESETS.emerald, one.crystal, e.grade.appearance, zoneVolumes(GEMSTONE_PRESETS.emerald, one.crystal, e.placed))
    const along = absorbance(e.grade.appearance.alongC, e.grade.appearance.attenuationMm)
    const across = absorbance(e.grade.appearance.acrossC, e.grade.appearance.attenuationMm)
    for (let s = 0; s < flat.samples; s++) {
      for (let k = 0; k < 3; k++) {
        expect(flat.along[s * 4 + k]).toBeCloseTo(along[k], 5)
        expect(flat.across[s * 4 + k]).toBeCloseTo(across[k], 5)
      }
    }
  })
})
