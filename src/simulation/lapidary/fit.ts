/**
 * Fitting a cut into the rough (pure).
 *
 * The rough is convex, {x : nᵢ·x ≤ hᵢ}, so a cut that is scaled by s, turned by R and moved to t
 * is inside it exactly when every face plane clears the cut's furthest vertex that way:
 *
 *     s · support(cut, Rᵀnᵢ) + nᵢ·t ≤ hᵢ     for every face i
 *
 * That is linear in (s, t), so the largest copy for a given orientation is a linear programme in
 * four unknowns, solved exactly. Where the best position is not unique (a cut can slide along a
 * long prism) it stays as near the crystal's centre as it can: the oldest growth.
 */
import { dot, equivalentRadius, mul, normalize, polyhedronVolume, rotY, sub, type Mat3, type Polyhedron, type Vec3 } from '../CrystalHabit'

/** Which way the cut sits in the crystal, in degrees. */
export interface CutOrientation {
  /** Between the table's normal and the c-axis: 0 looks down c, 90 has c lying in the table. */
  tilt: number
  /** Which side it leans to, about the c-axis. */
  azimuth: number
  /** Turn of the outline about the table's own normal. */
  spin: number
}

export interface CutFit {
  orientation: CutOrientation
  /** Design frame → crystal frame. */
  rotation: Mat3
  /** mm per unit of the design frame (= half the finished width). */
  scale: number
  /** Where the design's origin sits in the crystal, mm. */
  offset: Vec3
  /** mm³ of the finished stone. */
  volume: number
  /** Finished volume ÷ rough volume. */
  yield: number
  /** Angle between the table's plane and the c-axis, degrees (90 = looking straight down c). */
  tableToC: number
}

const matMul = (a: Mat3, b: Mat3): Mat3 =>
  a.map((row) => [0, 1, 2].map((j) => row[0] * b[0][j] + row[1] * b[1][j] + row[2] * b[2][j])) as Mat3
const transpose = (m: Mat3): Mat3 => [0, 1, 2].map((i) => [m[0][i], m[1][i], m[2][i]]) as Mat3

/** Turns +y towards +x by `deg`. */
function lean(deg: number): Mat3 {
  const c = Math.cos((deg * Math.PI) / 180)
  const s = Math.sin((deg * Math.PI) / 180)
  return [
    [c, s, 0],
    [-s, c, 0],
    [0, 0, 1],
  ]
}

export const orientationMatrix = (o: CutOrientation): Mat3 => matMul(rotY(o.azimuth), matMul(lean(o.tilt), rotY(o.spin)))

/** The orientation of a rotation matrix (the inverse of {@link orientationMatrix}). */
export function orientationOf(m: Mat3): CutOrientation {
  const deg = (r: number) => (r * 180) / Math.PI
  const turn = (r: number) => ((deg(r) % 360) + 360) % 360
  const n = [m[0][1], m[1][1], m[2][1]] // where the table's normal goes
  const tilt = deg(Math.acos(Math.min(1, Math.max(-1, n[1]))))
  const azimuth = tilt < 1e-6 || tilt > 180 - 1e-6 ? 0 : turn(Math.atan2(-n[2], n[0]))
  const rest = matMul(transpose(matMul(rotY(azimuth), lean(tilt))), m)
  return { tilt, azimuth, spin: turn(Math.atan2(rest[0][2], rest[0][0])) }
}

/** Every distinct corner of a polyhedron. */
export function cornersOf(p: Polyhedron): Vec3[] {
  const seen = new Map<string, Vec3>()
  for (const f of p.faces) for (const v of f.verts) seen.set(v.map((x) => Math.round(x * 1e7)).join(), v)
  return [...seen.values()]
}

/**
 * Maximise c·x subject to A x ≤ b, x ≥ 0, with every b ≥ 0 (so x = 0 is a feasible start): the
 * simplex method on a dense tableau, with Bland's rule, which cannot cycle on the many ties a
 * symmetric crystal gives. The programmes here have 7 unknowns and a few dozen rows.
 */
export function maximise(c: readonly number[], A: readonly (readonly number[])[], b: readonly number[]): number[] {
  const n = c.length
  const m = A.length
  const width = n + m + 1
  const rows = A.map((row, i) => {
    const r = new Float64Array(width)
    r.set(row)
    r[n + i] = 1
    r[width - 1] = b[i]
    return r
  })
  const cost = new Float64Array(width)
  c.forEach((v, j) => (cost[j] = -v))
  const basis = A.map((_, i) => n + i)
  for (let guard = 0; guard < 2000; guard++) {
    const enter = cost.findIndex((v, j) => j < width - 1 && v < -1e-12)
    if (enter < 0) break
    let leave = -1
    let best = Infinity
    for (let i = 0; i < m; i++) {
      if (rows[i][enter] <= 1e-12) continue
      const ratio = rows[i][width - 1] / rows[i][enter]
      if (ratio < best - 1e-12 || (ratio <= best + 1e-12 && leave >= 0 && basis[i] < basis[leave])) {
        best = Math.min(best, ratio)
        leave = i
      }
    }
    if (leave < 0) throw new Error('unbounded programme')
    const pivot = rows[leave]
    const p = pivot[enter]
    for (let j = 0; j < width; j++) pivot[j] /= p
    for (const row of [...rows.filter((r) => r !== pivot), cost]) {
      const k = row[enter]
      if (k !== 0) for (let j = 0; j < width; j++) row[j] -= k * pivot[j]
    }
    basis[leave] = enter
  }
  const x = new Array<number>(n).fill(0)
  basis.forEach((j, i) => {
    if (j < n) x[j] = rows[i][width - 1]
  })
  return x
}

/** What a millimetre away from the crystal's centre costs, in millimetres of stone: a tie-break only. */
const OFF_CENTRE = 1e-4

/** The largest copy of `cut` (design frame) inside `rough` (crystal frame, mm) at this orientation. */
export function fitCut(rough: Polyhedron, cut: Polyhedron, orientation: CutOrientation, corners: readonly Vec3[] = cornersOf(cut)): CutFit {
  const rotation = orientationMatrix(orientation)
  const turned = corners.map((v) => mul(rotation, v))
  const roughVolume = polyhedronVolume(rough)
  const unit = equivalentRadius(roughVolume) || 1 // so the programme's numbers are near 1 at any size
  const A: number[][] = []
  const b: number[] = []
  for (const f of rough.faces) {
    const n = f.normal
    let support = -Infinity
    for (const v of turned) support = Math.max(support, dot(n, v))
    A.push([support, n[0], -n[0], n[1], -n[1], n[2], -n[2]])
    b.push(Math.max(0, dot(n, f.verts[0]) / unit))
  }
  const e = -OFF_CENTRE
  const x = rough.faces.length > 0 ? maximise([1, e, e, e, e, e, e], A, b) : [0, 0, 0, 0, 0, 0, 0]
  const scale = x[0] * unit
  const volume = polyhedronVolume(cut) * scale ** 3
  return {
    orientation,
    rotation,
    scale,
    offset: [(x[1] - x[2]) * unit, (x[3] - x[4]) * unit, (x[5] - x[6]) * unit],
    volume,
    yield: roughVolume > 0 ? volume / roughVolume : 0,
    tableToC: 90 - (Math.acos(Math.min(1, Math.abs(rotation[1][1]))) * 180) / Math.PI,
  }
}

/** The fitted stone in the crystal's frame, mm. */
export function placeCut(cut: Polyhedron, fit: Pick<CutFit, 'rotation' | 'scale' | 'offset'>): Polyhedron {
  const { rotation, scale, offset } = fit
  return {
    faces: cut.faces.map((f) => ({
      family: f.family,
      normal: mul(rotation, f.normal),
      verts: f.verts.map((v) => {
        const r = mul(rotation, v)
        return [r[0] * scale + offset[0], r[1] * scale + offset[1], r[2] * scale + offset[2]] as Vec3
      }),
    })),
  }
}

// ---------------------------------------------------------------------------
// Choosing the orientation
// ---------------------------------------------------------------------------

/** Why an orientation was tried: the c-axis across the table, in the table, or the outline along the rough's longest line. */
export type OrientationPlan = 'c-perpendicular' | 'c-parallel' | 'longest'

const TURNS = (count: number, step: number) => Array.from({ length: count }, (_, i) => i * step)

/** The two corners furthest apart, as a direction. */
function longestLine(corners: readonly Vec3[]): Vec3 {
  let best: Vec3 = [0, 1, 0]
  let length = 0
  for (let i = 0; i < corners.length; i++) {
    for (let j = i + 1; j < corners.length; j++) {
      const d = sub(corners[j], corners[i])
      const l = dot(d, d)
      if (l > length * (1 + 1e-9)) {
        length = l
        best = d
      }
    }
  }
  return normalize(best)
}

/** The orientations a cutter would consider for this rough. */
export function candidateOrientations(rough: Polyhedron): { plan: OrientationPlan; orientation: CutOrientation }[] {
  const out: { plan: OrientationPlan; orientation: CutOrientation }[] = []
  for (const spin of TURNS(12, 15)) out.push({ plan: 'c-perpendicular', orientation: { tilt: 0, azimuth: 0, spin } })
  for (const azimuth of TURNS(12, 30)) for (const spin of [0, 45, 90]) out.push({ plan: 'c-parallel', orientation: { tilt: 90, azimuth, spin } })
  // the outline's long axis along the rough's longest line, rolled about it
  const along = longestLine(cornersOf(rough))
  const side = normalize(Math.abs(along[1]) < 0.9 ? [along[2], 0, -along[0]] : [0, along[2], -along[1]])
  const up: Vec3 = [along[1] * side[2] - along[2] * side[1], along[2] * side[0] - along[0] * side[2], along[0] * side[1] - along[1] * side[0]]
  for (const roll of TURNS(12, 30)) {
    const c = Math.cos((roll * Math.PI) / 180)
    const s = Math.sin((roll * Math.PI) / 180)
    const normal = [0, 1, 2].map((k) => c * up[k] + s * side[k])
    const third = [along[1] * normal[2] - along[2] * normal[1], along[2] * normal[0] - along[0] * normal[2], along[0] * normal[1] - along[1] * normal[0]]
    out.push({ plan: 'longest', orientation: orientationOf([0, 1, 2].map((k) => [along[k], normal[k], third[k]]) as Mat3) })
  }
  return out
}

export interface OrientationChoice {
  plan: OrientationPlan
  fit: CutFit
  score: number
}

/**
 * The best of those by yield × `worth` (how good the stone would look seen through its table,
 * 0–1: `orientationWorth` in `grade.ts`).
 */
export function bestOrientation(rough: Polyhedron, cut: Polyhedron, worth: (fit: CutFit) => number = () => 1): OrientationChoice {
  const corners = cornersOf(cut)
  let best: OrientationChoice | null = null
  for (const { plan, orientation } of candidateOrientations(rough)) {
    const fit = fitCut(rough, cut, orientation, corners)
    const score = fit.yield * worth(fit)
    if (!best || score > best.score * (1 + 1e-9)) best = { plan, fit, score }
  }
  return best!
}
