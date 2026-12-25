import { describe, expect, it } from 'vitest'
import { dot, polyhedronVolume, type Polyhedron } from '../CrystalHabit'
import { CUT_DESIGNS, CUT_IDS, CUT_PARAM_RANGES, FACET_KINDS, cutPolyhedron, type CutParams, type FacetKind } from './cuts'

const RAD = Math.PI / 180
const facets = (p: Polyhedron, kind: FacetKind) => p.faces.filter((f) => f.family === FACET_KINDS.indexOf(kind))
const extent = (p: Polyhedron, axis: 0 | 1 | 2) => {
  const v = p.faces.flatMap((f) => f.verts.map((q) => q[axis]))
  return [Math.min(...v), Math.max(...v)]
}

/** Every edge of a closed polyhedron belongs to exactly two faces: ∑ area × normal = 0. */
function gap(p: Polyhedron): number {
  const sum = [0, 0, 0]
  for (const f of p.faces) {
    for (let i = 1; i < f.verts.length - 1; i++) {
      const [a, b, c] = [f.verts[0], f.verts[i], f.verts[i + 1]]
      const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
      const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]
      sum[0] += u[1] * v[2] - u[2] * v[1]
      sum[1] += u[2] * v[0] - u[0] * v[2]
      sum[2] += u[0] * v[1] - u[1] * v[0]
    }
  }
  return Math.hypot(sum[0], sum[1], sum[2])
}

describe('cut designs', () => {
  it.each(CUT_IDS)('%s is a closed convex stone with a unit girdle and its table up', (id) => {
    const design = CUT_DESIGNS[id]
    const p = cutPolyhedron(id, design.defaults)
    expect(p.faces.every((f) => f.family >= 0)).toBe(true) // no face of the clipper's own starting box
    expect(gap(p)).toBeLessThan(1e-6)
    expect(polyhedronVolume(p)).toBeGreaterThan(0.5)
    for (const f of p.faces) for (const g of p.faces) for (const v of g.verts) expect(dot(f.normal, v) - dot(f.normal, f.verts[0])).toBeLessThan(1e-6)
    const [x0, x1] = extent(p, 0)
    const [z0, z1] = extent(p, 2)
    // domes are drawn round by tangent planes, so their outline sits a hair outside
    expect(x1).toBeCloseTo(design.lengthRatio, 1)
    expect(x0).toBeCloseTo(-x1, 6)
    expect(z1).toBeCloseTo(1, 1)
    expect(z0).toBeCloseTo(-z1, 6)
  })

  it('the round brilliant has its 57 facets and culet, at the angles asked for', () => {
    const params = CUT_DESIGNS.roundBrilliant.defaults
    const p = cutPolyhedron('roundBrilliant', params)
    const count = Object.fromEntries(FACET_KINDS.map((k) => [k, facets(p, k).length]))
    expect(count).toMatchObject({ table: 1, star: 8, bezel: 8, upperGirdle: 16, lowerGirdle: 16, pavilion: 8, culet: 1, dome: 0 })
    for (const f of facets(p, 'bezel')) expect(Math.acos(f.normal[1]) / RAD).toBeCloseTo(params.crownAngle, 6)
    for (const f of facets(p, 'pavilion')) expect(Math.acos(-f.normal[1]) / RAD).toBeCloseTo(params.pavilionAngle, 6)
    // table corner to table corner is the table percentage of the girdle's width
    expect(Math.max(...facets(p, 'table')[0].verts.map((v) => Math.hypot(v[0], v[2])))).toBeCloseTo(params.table, 6)
    // the pavilion of a 40.75° stone is 43% of its width deep
    expect(-extent(p, 1)[0] / 2).toBeCloseTo(0.43 + params.girdle / 2, 2)
  })

  it('the emerald cut is all steps: every facet normal lies over one of the eight sides', () => {
    const p = cutPolyhedron('emerald', CUT_DESIGNS.emerald.defaults)
    expect(facets(p, 'star')).toHaveLength(0)
    expect(facets(p, 'bezel')).toHaveLength(24)
    expect(facets(p, 'girdle')).toHaveLength(8)
    for (const f of facets(p, 'bezel')) {
      const azimuth = Math.atan2(f.normal[2], f.normal[0]) / RAD
      expect(Math.abs(azimuth / 45 - Math.round(azimuth / 45))).toBeLessThan(1e-9)
    }
  })

  it.each(CUT_IDS)('%s stays closed at both ends of every slider', (id) => {
    const { defaults, controls } = CUT_DESIGNS[id]
    const corners: CutParams[] = [defaults]
    for (const c of controls) {
      const { min, max } = CUT_PARAM_RANGES[c]
      corners.push(...corners.flatMap((p) => [{ ...p, [c]: min }, { ...p, [c]: max }]))
      if (corners.length > 200) corners.splice(200)
    }
    for (const params of corners) {
      const p = cutPolyhedron(id, params)
      expect(gap(p)).toBeLessThan(1e-5)
      expect(p.faces.every((f) => f.family >= 0)).toBe(true)
    }
  })

  it('every slider a design lists changes its shape', () => {
    for (const id of CUT_IDS) {
      const { defaults, controls } = CUT_DESIGNS[id]
      const volume = polyhedronVolume(cutPolyhedron(id, defaults))
      for (const c of controls) {
        const { min } = CUT_PARAM_RANGES[c]
        expect(Math.abs(polyhedronVolume(cutPolyhedron(id, { ...defaults, [c]: min })) - volume), `${id}.${c}`).toBeGreaterThan(1e-4)
      }
    }
  })
})
