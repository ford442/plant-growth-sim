/**
 * What a cut does with light (pure, deterministic): a small ray tracer over the faceted
 * polyhedron.
 *
 * Rays fall on the crown from a uniformly bright hemisphere above the girdle, as if the stone
 * were set in a ring. A convex stone never catches a ray again once it has left, so one ray needs
 * no branching: at every facet it meets, the part the Fresnel equations let through leaves
 * (refracted by Snell's law) and is counted there, and the rest carries on inside. Beyond the
 * critical angle nothing is let through. Nothing is absorbed here: this is the cut's doing alone,
 * and the stone's colour is graded separately (`grade.ts`).
 *
 * Rays are traced at three wavelengths with the index the material has there, so the red and blue
 * ends of one ray leave in different directions: that spread is the stone's fire.
 */
import { rand } from '../CrystalGrowth'
import { cross, dot, faceArea, normalize, sub, type Polyhedron, type Vec3 } from '../CrystalHabit'

/** Fraunhofer lines (nm). Gemmology's "dispersion" is the index interval between B and G. */
export const LINES = { B: 686.7, D: 589.3, G: 430.8 } as const

export interface Dispersive {
  /** Refractive index at the sodium D line. */
  ior: number
  /** n(G) − n(B). */
  dispersion: number
}

/** Cauchy's n(λ) = A + B / λ², fitted to the D-line index and the B–G interval. */
export function indexAt({ ior, dispersion }: Dispersive, nm: number): number {
  const inverseSquare = (l: number) => 1 / (l * l)
  const b = dispersion / (inverseSquare(LINES.G) - inverseSquare(LINES.B))
  return ior + b * (inverseSquare(nm) - inverseSquare(LINES.D))
}

/** Unpolarised Fresnel reflectance at an interface; 1 beyond the critical angle. `eta` = n(from) / n(to). */
export function fresnel(cosIn: number, eta: number): number {
  const sin2 = eta * eta * (1 - cosIn * cosIn)
  if (sin2 >= 1) return 1
  const cosOut = Math.sqrt(1 - sin2)
  const s = (eta * cosIn - cosOut) / (eta * cosIn + cosOut)
  const p = (cosIn - eta * cosOut) / (cosIn + eta * cosOut)
  return (s * s + p * p) / 2
}

export interface LightReturn {
  /** Share of the light that comes back up through the crown, weighted towards an overhead viewer. */
  brightness: number
  /** Mean spread between the red and blue ends of the returned light, in degrees. */
  fire: number
  /** Share lost through the pavilion and girdle. */
  leakage: number
  /** The part of that lost on the way in, before it ever got back to the crown: the see-through "window". */
  window: number
  /** Share reflected off the crown without entering. */
  glare: number
  /** Share that leaves through the crown at all, whatever its direction. */
  returned: number
  /** Share still inside when a ray is given up on (returned + leakage + glare + trapped = 1). */
  trapped: number
}

export interface LightOptions {
  rays?: number
  seed?: number
  /** Half-angle (degrees) of the cone the light comes from, about the table's normal: 90 = the hemisphere. */
  lightCone?: number
  /** Only light that enters through the table. */
  tableOnly?: boolean
}

export const DEFAULT_RAYS = 3000
const MAX_BOUNCES = 24
const MIN_ENERGY = 1e-3
/** Every n-th ray is also traced at the two ends of the spectrum. */
const FIRE_EVERY = 2
const BASES = [2, 3, 5, 7, 11] as const

/** Halton's low-discrepancy sequence: the noise of N rays is far below that of N random ones. */
function radicalInverse(i: number, base: number): number {
  let f = 1
  let r = 0
  for (let k = i; k > 0; k = Math.floor(k / base)) {
    f /= base
    r += f * (k % base)
  }
  return r
}

let halton = new Float64Array(0)
/** The first `rays` points (from i = 1), {@link BASES}.length numbers each; computed once. */
function sequence(rays: number): Float64Array {
  const size = rays * BASES.length
  if (halton.length < size) {
    halton = new Float64Array(size)
    for (let o = 0; o < size; o++) halton[o] = radicalInverse(Math.floor(o / BASES.length) + 1, BASES[o % BASES.length])
  }
  return halton
}

interface Facets {
  /** nx, ny, nz, d per facet. */
  planes: Float64Array
  count: number
}

function facetsOf(poly: Polyhedron): Facets {
  const planes = new Float64Array(poly.faces.length * 4)
  poly.faces.forEach((f, i) => planes.set([...f.normal, dot(f.normal, f.verts[0])], i * 4))
  return { planes, count: poly.faces.length }
}

interface Trace {
  returned: number
  seen: number
  leaked: number
  window: number
  trapped: number
  /** Direction of the strongest beam that left through the crown, its energy, and the facets on its way. */
  exit: Vec3
  exitEnergy: number
  exitPath: number
}

/**
 * Follow one refracted ray (unit direction, starting on facet `at`) until its light has left, or
 * with `strongest` only until no later exit can be stronger than the best so far.
 */
function follow({ planes, count }: Facets, start: Vec3, dir: Vec3, at: number, n: number, energy: number, out: Trace, strongest = false): void {
  let [px, py, pz] = start
  let [dx, dy, dz] = dir
  let from = at
  let path = 0
  let returning = false // has it met the crown from inside yet?
  out.returned = out.seen = out.leaked = out.window = out.exitEnergy = out.exitPath = 0
  for (let bounce = 0; bounce < MAX_BOUNCES && energy > (strongest ? Math.max(MIN_ENERGY, out.exitEnergy) : MIN_ENERGY); bounce++) {
    let t = Infinity
    let hit = -1
    for (let i = 0; i < count; i++) {
      if (i === from) continue
      const o = i * 4
      const along = planes[o] * dx + planes[o + 1] * dy + planes[o + 2] * dz
      if (along <= 1e-12) continue
      const s = (planes[o + 3] - planes[o] * px - planes[o + 1] * py - planes[o + 2] * pz) / along
      if (s < t) {
        t = s
        hit = i
      }
    }
    if (hit < 0) break
    t = Math.max(0, t)
    px += dx * t
    py += dy * t
    pz += dz * t
    const o = hit * 4
    const nx = planes[o]
    const ny = planes[o + 1]
    const nz = planes[o + 2]
    const cos = nx * dx + ny * dy + nz * dz
    const reflected = fresnel(cos, n)
    returning ||= ny > 1e-6
    path = (path * 131 + hit + 1) % 9007199254
    if (reflected < 1) {
      const leaving = energy * (1 - reflected)
      if (ny > 1e-6) {
        const k = Math.sqrt(1 - n * n * (1 - cos * cos)) - n * cos
        const ey = n * dy + k * ny
        out.returned += leaving
        // an overhead viewer: light leaving at a grazing angle passes them by
        if (ey > 0) out.seen += leaving * ey * ey
        if (leaving > out.exitEnergy) {
          out.exit = [n * dx + k * nx, ey, n * dz + k * nz]
          out.exitEnergy = leaving
          out.exitPath = path
        }
      } else {
        out.leaked += leaving
        if (!returning) out.window += leaving
      }
      energy *= reflected
    }
    dx -= 2 * cos * nx
    dy -= 2 * cos * ny
    dz -= 2 * cos * nz
    from = hit
  }
  out.trapped = energy
}

const newTrace = (): Trace => ({ returned: 0, seen: 0, leaked: 0, window: 0, trapped: 0, exit: [0, 1, 0], exitEnergy: 0, exitPath: 0 })

/** Trace a cut stone (its table facing +y) of this material. */
export function lightReturn(poly: Polyhedron, material: Dispersive, options: LightOptions = {}): LightReturn {
  const { rays = DEFAULT_RAYS, seed = 42, lightCone = 90, tableOnly = false } = options
  const facets = facetsOf(poly)
  const minCos = Math.cos((lightCone * Math.PI) / 180)

  // the crown, as triangles picked in proportion to their area
  const tris: { a: Vec3; u: Vec3; v: Vec3; face: number; upTo: number }[] = []
  let area = 0
  poly.faces.forEach((f, face) => {
    if (f.normal[1] <= (tableOnly ? 1 - 1e-9 : 1e-6)) return
    const total = faceArea(f)
    let fan = 0
    for (let i = 1; i < f.verts.length - 1; i++) {
      const u = sub(f.verts[i], f.verts[0])
      const v = sub(f.verts[i + 1], f.verts[0])
      const c = cross(u, v)
      fan += Math.hypot(c[0], c[1], c[2]) / 2
      tris.push({ a: f.verts[0], u, v, face, upTo: area + fan })
    }
    area += total
  })
  const none: LightReturn = { brightness: 0, fire: 0, leakage: 0, window: 0, glare: 0, returned: 0, trapped: 0 }
  if (tris.length === 0) return none

  // one random shift of the whole sequence per dimension: that is all the seed does
  const shift: number[] = []
  let state = seed >>> 0
  for (let k = 0; k < BASES.length; k++) {
    let r: number
    ;[r, state] = rand(state)
    shift.push(r)
  }

  const n = { d: indexAt(material, LINES.D), red: indexAt(material, LINES.B), blue: indexAt(material, LINES.G) }
  const sum = { light: 0, glare: 0, returned: 0, seen: 0, leaked: 0, window: 0, trapped: 0, spread: 0, spreadWeight: 0 }
  const trace = { d: newTrace(), red: newTrace(), blue: newTrace() }

  const points = sequence(rays)
  const r = [0, 0, 0, 0, 0]
  for (let i = 0; i < rays; i++) {
    for (let k = 0; k < r.length; k++) r[k] = (points[i * r.length + k] + shift[k]) % 1
    const pick = r[0] * area
    const tri = tris.find((t) => pick < t.upTo) ?? tris[tris.length - 1]
    // a point on it, and a direction to the light with the density of its flux through the facet
    const flip = r[1] + r[2] > 1
    const a = flip ? 1 - r[1] : r[1]
    const b = flip ? 1 - r[2] : r[2]
    const p: Vec3 = [0, 1, 2].map((k) => tri.a[k] + a * tri.u[k] + b * tri.v[k]) as Vec3
    const normal = poly.faces[tri.face].normal
    const cosIn = Math.sqrt(1 - r[3])
    const sinIn = Math.sqrt(r[3])
    const side = normalize(cross(Math.abs(normal[0]) < 0.9 ? [1, 0, 0] : [0, 0, 1], normal))
    const other = cross(normal, side)
    const c = sinIn * Math.cos(2 * Math.PI * r[4])
    const s = sinIn * Math.sin(2 * Math.PI * r[4])
    const toLight = [0, 1, 2].map((k) => cosIn * normal[k] + c * side[k] + s * other[k]) as Vec3
    if (toLight[1] < minCos) continue // from below the horizon, or outside the cone
    sum.light++

    const enter = (index: number, out: Trace, strongest = false): number => {
      const eta = 1 / index
      const reflected = fresnel(cosIn, eta)
      const cosOut = Math.sqrt(1 - eta * eta * (1 - cosIn * cosIn))
      const dir = [0, 1, 2].map((k) => -eta * toLight[k] + (eta * cosIn - cosOut) * normal[k]) as Vec3
      follow(facets, p, dir, tri.face, index, 1 - reflected, out, strongest)
      return reflected
    }
    sum.glare += enter(n.d, trace.d)
    sum.returned += trace.d.returned
    sum.seen += trace.d.seen
    sum.leaked += trace.d.leaked
    sum.window += trace.d.window
    sum.trapped += trace.d.trapped

    // fire: how far apart the two ends of the spectrum leave, where both took the same way out
    if (i % FIRE_EVERY !== 0) continue
    enter(n.red, trace.red, true)
    enter(n.blue, trace.blue, true)
    if (trace.red.exitEnergy > 0 && trace.red.exitPath === trace.blue.exitPath) {
      const weight = Math.min(trace.red.exitEnergy, trace.blue.exitEnergy)
      const apart = sub(trace.red.exit, trace.blue.exit)
      sum.spread += weight * 2 * Math.asin(Math.min(1, Math.hypot(...apart) / 2))
      sum.spreadWeight += weight
    }
  }
  if (sum.light === 0) return none
  return {
    brightness: sum.seen / sum.light,
    fire: sum.spreadWeight > 0 ? ((sum.spread / sum.spreadWeight) * 180) / Math.PI : 0,
    leakage: sum.leaked / sum.light,
    window: sum.window / sum.light,
    glare: sum.glare / sum.light,
    returned: sum.returned / sum.light,
    trapped: sum.trapped / sum.light,
  }
}
