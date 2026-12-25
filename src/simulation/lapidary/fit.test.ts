import { describe, expect, it } from 'vitest'
import { createCrystalState, specimenPolyhedron, stepCrystal } from '../CrystalGrowth'
import { dot, intersectHalfSpaces, polyhedronVolume, type Polyhedron, type Vec3 } from '../CrystalHabit'
import { GEMSTONE_PRESETS, type GemstoneId } from '../GemstonePresets'
import { CUT_DESIGNS, CUT_IDS, cutPolyhedron, type CutId } from './cuts'
import { bestOrientation, candidateOrientations, cornersOf, fitCut, maximise, orientationMatrix, orientationOf, placeCut, type CutOrientation } from './fit'

/** A box with these half-sizes. */
const box = (x: number, y: number, z: number): Polyhedron =>
  intersectHalfSpaces(
    ([[1, 0, 0], [0, 1, 0], [0, 0, 1]] as Vec3[]).flatMap((n, i) => [
      { normal: n, d: [x, y, z][i], family: i },
      { normal: n.map((v) => -v) as Vec3, d: [x, y, z][i], family: i },
    ]),
    Math.max(x, y, z),
  )

function grown(id: GemstoneId, days = 20) {
  const env = GEMSTONE_PRESETS[id].defaults
  let s = createCrystalState(id, env)
  for (let t = 0; t < days; t += 0.25) s = stepCrystal(s, id, env, 0.25)
  return specimenPolyhedron(GEMSTONE_PRESETS[id], s.h)
}
const cut = (id: CutId) => cutPolyhedron(id, CUT_DESIGNS[id].defaults)

/** How far the furthest corner sticks out of the rough, mm (negative: inside). */
function protrusion(rough: Polyhedron, piece: Polyhedron): number {
  let worst = -Infinity
  for (const f of rough.faces) for (const v of cornersOf(piece)) worst = Math.max(worst, dot(f.normal, v) - dot(f.normal, f.verts[0]))
  return worst
}

describe('the linear programme', () => {
  it('solves a textbook case', () => {
    // max 3x + 5y, x ≤ 4, 2y ≤ 12, 3x + 2y ≤ 18
    expect(maximise([3, 5], [[1, 0], [0, 2], [3, 2]], [4, 12, 18])).toEqual([2, 6])
  })
})

describe('orientations', () => {
  it('orientationOf inverts orientationMatrix', () => {
    for (const o of [{ tilt: 35, azimuth: 250, spin: 70 }, { tilt: 90, azimuth: 10, spin: 330 }, { tilt: 0, azimuth: 0, spin: 45 }]) {
      const back = orientationOf(orientationMatrix(o))
      for (const k of ['tilt', 'azimuth', 'spin'] as const) expect(back[k]).toBeCloseTo(o[k], 5)
    }
  })

  it('tilt 0 looks down c, tilt 90 has c in the table', () => {
    const rough = box(1, 1, 1)
    expect(fitCut(rough, cut('emerald'), { tilt: 0, azimuth: 0, spin: 0 }).tableToC).toBeCloseTo(90, 6)
    expect(fitCut(rough, cut('emerald'), { tilt: 90, azimuth: 40, spin: 0 }).tableToC).toBeCloseTo(0, 6)
  })
})

describe('fitCut', () => {
  it('a box fits into a box exactly, wherever there is room', () => {
    const f = fitCut(box(4, 1, 3), box(1, 1, 1), { tilt: 0, azimuth: 0, spin: 0 })
    expect(f.scale).toBeCloseTo(1, 6)
    expect(f.volume).toBeCloseTo(8, 5)
    expect(f.yield).toBeCloseTo(1 / 12, 6)
    // free to slide along x and z: it stays at the middle, the oldest growth
    for (const v of f.offset) expect(v).toBeCloseTo(0, 5)
  })

  it('a stone grown on one side only is found there: the offset is part of the solution', () => {
    const wedge = intersectHalfSpaces([...box(1, 1, 1).faces.map((f) => ({ normal: f.normal, d: f.normal[0] > 0.5 ? 5 : 1, family: 0 }))], 5)
    const f = fitCut(wedge, box(1, 1, 1), { tilt: 0, azimuth: 0, spin: 0 })
    expect(f.scale).toBeCloseTo(1, 6)
    expect(f.offset[0]).toBeGreaterThanOrEqual(-1e-6)
  })

  const tilts: CutOrientation[] = [{ tilt: 0, azimuth: 0, spin: 0 }, { tilt: 50, azimuth: 20, spin: 35 }, { tilt: 90, azimuth: 30, spin: 90 }]
  it.each(CUT_IDS)('%s: inside every rough, touching it, and no larger copy fits', (id) => {
    const design = cut(id)
    for (const gem of ['quartz', 'diamond', 'ruby', 'emerald'] as const) {
      const rough = grown(gem)
      for (const o of tilts) {
        const f = fitCut(rough, design, o)
        expect(protrusion(rough, placeCut(design, f))).toBeLessThan(1e-6)
        expect(f.yield).toBeGreaterThan(0.01)
        expect(f.yield).toBeLessThan(0.75)
        expect(f.volume).toBeCloseTo(polyhedronVolume(placeCut(design, f)), 6)
        // 1% bigger: whichever way it is nudged, something sticks out
        for (const nudge of [[0, 0, 0], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as Vec3[]) {
          const offset = f.offset.map((v, i) => v + nudge[i] * f.scale * 0.01) as Vec3
          expect(protrusion(rough, placeCut(design, { rotation: f.rotation, scale: f.scale * 1.01, offset }))).toBeGreaterThan(0)
        }
      }
    }
  })

  it('nothing fits in nothing', () => {
    expect(fitCut({ faces: [] }, cut('oval'), tilts[0])).toMatchObject({ scale: 0, volume: 0, yield: 0 })
  })
})

describe('bestOrientation', () => {
  it('is at least as good as every candidate, and yield alone follows the long axis of long rough', () => {
    const rough = box(1, 5, 1)
    const design = cut('oval')
    const best = bestOrientation(rough, design)
    for (const c of candidateOrientations(rough)) expect(best.fit.yield).toBeGreaterThanOrEqual(fitCut(rough, design, c.orientation).yield - 1e-9)
    expect(best.fit.tableToC).toBeLessThan(45)
  })

  it('gives up yield for an orientation that is worth it', () => {
    const rough = box(1, 5, 1)
    const design = cut('oval')
    const best = bestOrientation(rough, design, (f) => (f.tableToC > 80 ? 1 : 0.01))
    expect(best.fit.tableToC).toBeCloseTo(90, 5)
    expect(best.fit.yield).toBeLessThan(bestOrientation(rough, design).fit.yield)
    expect(best.score).toBeCloseTo(best.fit.yield, 9)
  })
})
