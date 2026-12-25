/**
 * Facet designs — the lapidary counterpart of `GEMSTONE_PRESETS`. Pure data and geometry.
 *
 * A cut stone is a convex polyhedron, so a design is a set of half-spaces n·x ≤ d, exactly like a
 * crystal habit: the same clipper (`CrystalHabit.ts`) builds both. A design is written in a unit
 * frame: the girdle lies in the plane y = 0 with half-width 1 along z (and half-length
 * `lengthRatio` along x), the table faces +y, and the origin is inside the stone.
 *
 * Proportions are given the way a grading report gives them: angles from the girdle plane, and
 * lengths as fractions of the girdle width.
 *
 * To add a cut: extend `CutId` and add an entry to `CUT_DESIGNS`.
 */
import { cross, dot, intersectHalfSpaces, normalize, sub, type HalfSpace, type Polyhedron, type Vec3 } from '../CrystalHabit'

export type CutId = 'roundBrilliant' | 'oval' | 'emerald' | 'cushion' | 'cabochon' | 'sugarloaf'

export interface CutParams {
  /** Angle of the main crown facets from the girdle plane, degrees. For a domed stone: how steep the dome is. */
  crownAngle: number
  /** Angle of the main pavilion facets, degrees. */
  pavilionAngle: number
  /** Table width as a fraction of the girdle width. */
  table: number
  /** Girdle thickness as a fraction of the girdle width. */
  girdle: number
  /** How far the star facets reach from the table's edge to the girdle, seen from above. */
  star: number
  /** How far the lower girdle facets reach from the girdle to the culet, seen from below. */
  lowerHalf: number
}

/** A polyhedron face's `family` is an index into this list. */
export const FACET_KINDS = [
  'table',
  'star',
  'bezel',
  'upperGirdle',
  'girdle',
  'lowerGirdle',
  'pavilion',
  'culet',
  'dome',
  'base',
] as const
export type FacetKind = (typeof FACET_KINDS)[number]

export interface CutDesign {
  id: CutId
  name: string
  /** `cabochon` stones are domed and polished smooth: judged by their body and star, not by brilliance. */
  style: 'brilliant' | 'step' | 'cabochon'
  blurb: string
  /** Girdle length ÷ width. */
  lengthRatio: number
  /** The standard proportions: what a cutter aims for, and what the cut grade compares with. */
  defaults: CutParams
  /** The parameters that change this design, in the order the panel lists them. */
  controls: readonly (keyof CutParams)[]
  halfSpaces: (p: CutParams) => HalfSpace[]
}

const rad = (deg: number) => (deg * Math.PI) / 180
const tan = (deg: number) => Math.tan(rad(deg))

/** The culet is a polished point 1% of the girdle width across. */
const CULET = 0.01

// ---------------------------------------------------------------------------
// Planes
// ---------------------------------------------------------------------------

/** The half-space with the origin inside whose surface has this (unnormalised) normal and passes through `p`. */
function through(p: Vec3, normal: Vec3, kind: FacetKind): HalfSpace {
  const n = normalize(normal)
  const d = dot(n, p)
  const family = FACET_KINDS.indexOf(kind)
  return d < 0 ? { normal: [-n[0], -n[1], -n[2]], d: -d, family } : { normal: n, d, family }
}

const through3 = (a: Vec3, b: Vec3, c: Vec3, kind: FacetKind) => through(a, cross(sub(b, a), sub(c, a)), kind)

/** Where three planes meet. */
function meet(a: HalfSpace, b: HalfSpace, c: HalfSpace): Vec3 {
  const bc = cross(b.normal, c.normal)
  const ca = cross(c.normal, a.normal)
  const ab = cross(a.normal, b.normal)
  const det = dot(a.normal, bc)
  const at = (i: 0 | 1 | 2) => (a.d * bc[i] + b.d * ca[i] + c.d * ab[i]) / det
  return [at(0), at(1), at(2)]
}

// ---------------------------------------------------------------------------
// Girdle outlines: |x/a|ⁿ + |z|ⁿ = 1 (n = 2: an ellipse; larger: squarer)
// ---------------------------------------------------------------------------

interface Outline {
  /** The point `k` of the way from the axis to the outline at azimuth `deg`, at height y. */
  at: (deg: number, y: number, k?: number) => Vec3
  /** Outward normal there, scaled so that normal · point = 1. */
  normal: (deg: number) => Vec3
}

function outline(ratio: number, exponent: number): Outline {
  const snap = (v: number) => (Math.abs(v) < 1e-12 ? 0 : v)
  const point = (deg: number): [number, number] => {
    const c = snap(Math.cos(rad(deg)))
    const s = snap(Math.sin(rad(deg)))
    const r = Math.pow(Math.abs(c) ** exponent + Math.abs(s) ** exponent, -1 / exponent)
    return [r * c, r * s]
  }
  return {
    at: (deg, y, k = 1) => {
      const [x, z] = point(deg)
      return [k * ratio * x, y, k * z]
    },
    normal: (deg) => {
      const [x, z] = point(deg)
      return [(Math.sign(x) * Math.abs(x) ** (exponent - 1)) / ratio, 0, Math.sign(z) * Math.abs(z) ** (exponent - 1)]
    },
  }
}

function girdle(o: Outline, count: number): HalfSpace[] {
  return Array.from({ length: count }, (_, i) => {
    const deg = (i * 360) / count
    return through(o.at(deg, 0), o.normal(deg), 'girdle')
  })
}

// ---------------------------------------------------------------------------
// Brilliants: the 57-facet standard brilliant, stretched onto any outline
// ---------------------------------------------------------------------------

/**
 * Table, 8 stars, 8 bezels, 16 upper girdles; 16 lower girdles, 8 pavilion mains, culet. Every
 * facet is a plane through the points where the facets really meet, so on a round outline the
 * crown and pavilion mains have exactly the angles asked for, and on a longer one they flatten
 * towards the ends the way an oval's do (its bow tie comes from that).
 */
function brilliant(ratio: number, exponent: number) {
  const o = outline(ratio, exponent)
  return (p: CutParams): HalfSpace[] => {
    const half = p.girdle // half the girdle's thickness (the width is 2)
    const top = half + (1 - p.table) * tan(p.crownAngle)
    const depth = tan(p.pavilionAngle)
    const apex: Vec3 = [0, -half - depth, 0]
    const out: HalfSpace[] = [through([0, top, 0], [0, 1, 0], 'table')]

    /** Contains the girdle's tangent at `deg` (height y) and the point `to`. */
    const main = (deg: number, y: number, to: Vec3, kind: FacetKind) => {
      const n = o.normal(deg)
      const a = o.at(deg, y)
      return through3(a, [a[0] - n[2], y, a[2] + n[0]], to, kind)
    }
    const upright = (dir: Vec3, at: Vec3): HalfSpace => ({ normal: dir, d: dot(dir, at), family: -1 })

    for (let k = 0; k < 8; k++) {
      const a = k * 45
      const b = a + 45
      const mid = a + 22.5
      const corners: [Vec3, Vec3] = [o.at(a, top, p.table), o.at(b, top, p.table)]
      const bezel = main(a, half, corners[0], 'bezel')
      const nextBezel = main(b, half, corners[1], 'bezel')
      const rim = o.at(mid, half)
      // the point where a star, two bezels and two upper girdle facets meet
      const edge: Vec3 = [(corners[0][0] + corners[1][0]) / 2, 0, (corners[0][2] + corners[1][2]) / 2]
      const outward: Vec3 = [rim[0] - edge[0], 0, rim[2] - edge[2]]
      const tip = meet(bezel, nextBezel, upright(outward, [edge[0] + p.star * outward[0], 0, edge[2] + p.star * outward[2]]))
      out.push(bezel, through3(corners[0], corners[1], tip, 'star'))
      out.push(through3(tip, o.at(a, half), rim, 'upperGirdle'), through3(tip, o.at(b, half), rim, 'upperGirdle'))

      const pavilion = main(a, -half, apex, 'pavilion')
      const nextPavilion = main(b, -half, apex, 'pavilion')
      const under = o.at(mid, -half)
      const foot = meet(pavilion, nextPavilion, upright([under[0], 0, under[2]], o.at(mid, 0, 1 - p.lowerHalf)))
      out.push(pavilion)
      out.push(through3(foot, o.at(a, -half), under, 'lowerGirdle'), through3(foot, o.at(b, -half), under, 'lowerGirdle'))
    }
    out.push(...girdle(o, 32), through([0, -half - depth * (1 - CULET), 0], [0, -1, 0], 'culet'))
    return out
  }
}

// ---------------------------------------------------------------------------
// Step cut: rows of facets parallel to the girdle, cropped corners, a keel
// ---------------------------------------------------------------------------

/** How much of each corner is cropped off, in half-widths. */
const CROP = 0.35
/** Each row's angle against the main one (girdle row first), and how far in from the girdle it begins. */
const CROWN_ROWS = { angle: [7, 0, -7], from: [0, 0.32, 0.66] }
const PAVILION_ROWS = { angle: [8, 0, -5], from: [0, 0.3, 0.62] }

function stepCut(ratio: number) {
  const s = Math.SQRT1_2
  const corner = (ratio + 1 - CROP) * s
  const sides: { n: [number, number]; d: number }[] = [
    { n: [1, 0], d: ratio },
    { n: [s, s], d: corner },
    { n: [0, 1], d: 1 },
    { n: [-s, s], d: corner },
    { n: [-1, 0], d: ratio },
    { n: [-s, -s], d: corner },
    { n: [0, -1], d: 1 },
    { n: [s, -s], d: corner },
  ]
  return (p: CutParams): HalfSpace[] => {
    const half = p.girdle
    const out: HalfSpace[] = []
    /** Three rows from the girdle inwards over `inset`; returns the height they reach. */
    const rows = (def: typeof CROWN_ROWS, angle: number, inset: number, up: 1 | -1, kind: FacetKind): number => {
      let y = half
      def.angle.forEach((offset, j) => {
        const slope = tan(angle + offset)
        const from = def.from[j] * inset
        for (const { n, d } of sides) out.push(through([n[0] * (d - from), up * y, n[1] * (d - from)], [n[0] * slope, up, n[1] * slope], kind))
        y += ((def.from[j + 1] ?? 1) * inset - from) * slope
      })
      return y
    }
    const top = rows(CROWN_ROWS, p.crownAngle, 1 - p.table, 1, 'bezel')
    const keel = rows(PAVILION_ROWS, p.pavilionAngle, 1 - CULET, -1, 'pavilion')
    out.push(through([0, top, 0], [0, 1, 0], 'table'), through([0, -keel, 0], [0, -1, 0], 'culet'))
    for (const { n, d } of sides) out.push(through([n[0] * d, 0, n[1] * d], [n[0], 0, n[1]], 'girdle'))
    return out
  }
}

// ---------------------------------------------------------------------------
// Domes: tangent planes of a smooth surface (drawn with smooth normals)
// ---------------------------------------------------------------------------

interface DomeProfile {
  /** Height (fraction of the dome's) and slope at `k` of the way from the axis to the girdle. */
  height: (k: number) => number
  slope: (k: number) => number
  rings: readonly number[]
}

const HEMISPHERE: DomeProfile = {
  height: (k) => Math.sqrt(1 - k * k),
  slope: (k) => -k / Math.sqrt(1 - k * k),
  rings: [15, 30, 45, 58, 70, 80].map((deg) => Math.cos(rad(deg))),
}
const PEAK = 1.3
const SUGARLOAF: DomeProfile = {
  height: (k) => 1 - k ** PEAK,
  slope: (k) => -PEAK * k ** (PEAK - 1),
  rings: [0.92, 0.72, 0.52, 0.34, 0.19, 0.08, 0.025],
}

function dome(ratio: number, exponent: number, profile: DomeProfile, around: number) {
  const o = outline(ratio, exponent)
  // evenly spaced in the direction the outline faces, so tight corners get as many planes as flat sides
  const azimuths = Array.from({ length: around }, (_, i) => {
    const facing = ((i + 0.5) * 2 * Math.PI) / around
    const pull = 1 / (exponent - 1)
    const x = Math.sign(Math.cos(facing)) * Math.abs(ratio * Math.cos(facing)) ** pull
    const z = Math.sign(Math.sin(facing)) * Math.abs(Math.sin(facing)) ** pull
    return (Math.atan2(z, x) * 180) / Math.PI
  })
  return (p: CutParams): HalfSpace[] => {
    const half = p.girdle
    const h = tan(p.crownAngle)
    const out: HalfSpace[] = [through([0, half + h, 0], [0, 1, 0], 'dome'), through([0, -half, 0], [0, -1, 0], 'base')]
    for (const deg of azimuths) {
      const n = o.normal(deg)
      out.push(through(o.at(deg, 0), n, 'girdle'))
      for (const k of profile.rings) {
        const slope = -h * profile.slope(k)
        out.push(through(o.at(deg, half + h * profile.height(k), k), [n[0] * slope, 1, n[2] * slope], 'dome'))
      }
    }
    return out
  }
}

// ---------------------------------------------------------------------------
// Designs
// ---------------------------------------------------------------------------

const FACETED = ['crownAngle', 'pavilionAngle', 'table', 'girdle', 'star', 'lowerHalf'] as const
const STEPPED = ['crownAngle', 'pavilionAngle', 'table', 'girdle'] as const
const DOMED = ['crownAngle', 'girdle'] as const

const IDEAL: CutParams = { crownAngle: 34.5, pavilionAngle: 40.75, table: 0.57, girdle: 0.03, star: 0.5, lowerHalf: 0.77 }

export const CUT_DESIGNS: Record<CutId, CutDesign> = {
  roundBrilliant: {
    id: 'roundBrilliant',
    name: 'Round brilliant',
    style: 'brilliant',
    blurb: '57 facets and a culet, worked out to send light that enters the crown back out of it.',
    lengthRatio: 1,
    defaults: IDEAL,
    controls: FACETED,
    halfSpaces: brilliant(1, 2),
  },
  oval: {
    id: 'oval',
    name: 'Oval',
    style: 'brilliant',
    blurb: 'A brilliant stretched along one axis. Follows long rough; the flatter ends leak a dark bow tie.',
    lengthRatio: 1.35,
    defaults: { ...IDEAL, table: 0.58 },
    controls: FACETED,
    halfSpaces: brilliant(1.35, 2),
  },
  emerald: {
    id: 'emerald',
    name: 'Emerald cut',
    style: 'step',
    blurb: 'Rows of long steps and cropped corners. Shows colour and wastes little of a prism, but hides no inclusion.',
    lengthRatio: 1.4,
    defaults: { ...IDEAL, crownAngle: 36, pavilionAngle: 43, table: 0.6 },
    controls: STEPPED,
    halfSpaces: stepCut(1.4),
  },
  cushion: {
    id: 'cushion',
    name: 'Cushion',
    style: 'brilliant',
    blurb: 'A brilliant on a pillow-shaped outline: keeps more of squarish rough than a round.',
    lengthRatio: 1.1,
    defaults: { ...IDEAL, table: 0.58 },
    controls: FACETED,
    halfSpaces: brilliant(1.1, 2.8),
  },
  cabochon: {
    id: 'cabochon',
    name: 'Cabochon',
    style: 'cabochon',
    blurb: 'A polished dome on a flat base. The cut for silky rough: with the c-axis upright, a silky ruby shows its star.',
    lengthRatio: 1.2,
    defaults: { ...IDEAL, crownAngle: 40, girdle: 0.06 },
    controls: DOMED,
    halfSpaces: dome(1.2, 2, HEMISPHERE, 48),
  },
  sugarloaf: {
    id: 'sugarloaf',
    name: 'Sugarloaf',
    style: 'cabochon',
    blurb: 'A cabochon drawn up into a soft four-sided peak: deep colour from pale or included rough.',
    lengthRatio: 1,
    defaults: { ...IDEAL, crownAngle: 48, girdle: 0.08 },
    controls: DOMED,
    halfSpaces: dome(1, 4, SUGARLOAF, 48),
  },
}

export const CUT_IDS = Object.keys(CUT_DESIGNS) as CutId[]

/** What the panel's sliders allow. Every combination is a closed convex stone. */
export const CUT_PARAM_RANGES: Record<keyof CutParams, { min: number; max: number; step: number }> = {
  crownAngle: { min: 15, max: 55, step: 0.5 },
  pavilionAngle: { min: 30, max: 55, step: 0.25 },
  table: { min: 0.4, max: 0.8, step: 0.01 },
  girdle: { min: 0.01, max: 0.1, step: 0.005 },
  star: { min: 0.35, max: 0.7, step: 0.01 },
  lowerHalf: { min: 0.55, max: 0.9, step: 0.01 },
}

/** The finished stone in the design's unit frame. */
export function cutPolyhedron(cut: CutId, params: CutParams): Polyhedron {
  const spaces = CUT_DESIGNS[cut].halfSpaces(params)
  return intersectHalfSpaces(spaces, Math.max(...spaces.map((s) => s.d)))
}
