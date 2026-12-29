import * as THREE from 'three'
import type { SpeciesId } from '../../../simulation/species'
import { linearRgb, type SeasonLook } from './leafAppearance'
import { SUN_DIRECTION, writeLeafMatrix } from './leafMatrix'

/**
 * Flowers: what each species carries at its shoot tips while it blooms, as data
 * ({@link FLOWERS}) and one small procedural mesh per species and opening step.
 *
 * A flower stands on the origin along +Y and is `1` across when full open. A plant shows the
 * mesh of the step its bloom is at, instanced over its first `count` flower sites
 * (`MorphedPlant.flowerSites`: the tip and the oldest shoots), so opening and wilting is a
 * change of geometry, never of instances. The views and the GLB read the same meshes and matrices.
 */

export type FlowerForm = 'daisy' | 'rose' | 'catkin' | 'umbel'

export interface FlowerSpec {
  form: FlowerForm
  /** Most flowers on one plant. */
  count: number
  /** Width of the open flower (length, for a catkin), in leaf lengths. */
  size: number
  /** …but at least this fraction of the plant's height: foliage is drawn finer as a plant grows, a flower head is not. */
  ofHeight: number
  /** Petals in each whorl, outermost first. Empty: no petals to speak of. */
  petals: number[]
  /** Petal length ÷ width. */
  petalAspect: number
  petal: string
  petalWithered: string
  centre: string
  centreWithered: string
  /** Width of the centre, as a fraction of the flower's. */
  centreSize: number
  /** Which way it looks: at the sun, along its shoot, or hanging. */
  faces: 'sun' | 'shoot' | 'down'
}

export const FLOWERS: Record<SpeciesId, FlowerSpec | null> = {
  // one capitulum on the main tip: two whorls of ray florets round a wide disc that becomes the seed head
  sunflower: {
    form: 'daisy',
    count: 1,
    size: 0, // its leaves differ tenfold, so the head goes by the plant's height alone
    ofHeight: 0.24,
    petals: [21, 21],
    petalAspect: 3.2,
    petal: '#f5b912',
    petalWithered: '#8c6322',
    centre: '#4a2c14',
    centreWithered: '#2c1f16',
    centreSize: 0.46,
    faces: 'sun',
  },
  // a double bloom: whorls that open from the outside in
  rose: {
    form: 'rose',
    count: 22,
    size: 0.95,
    ofHeight: 0.055,
    petals: [6, 6, 5, 4],
    petalAspect: 1.05,
    petal: '#d6344f',
    petalWithered: '#7c4a3a',
    centre: '#e3b23c',
    centreWithered: '#6d4f2c',
    centreSize: 0.16,
    faces: 'shoot',
  },
  // male catkins, hanging among the young leaves
  oak: {
    form: 'catkin',
    count: 70,
    size: 0.85,
    ofHeight: 0.03,
    petals: [],
    petalAspect: 1,
    petal: '#c8c25a',
    petalWithered: '#8a7340',
    centre: '#a9ad4c',
    centreWithered: '#7a6238',
    centreSize: 0.13,
    faces: 'down',
  },
  // round umbels of small green-yellow flowers
  ivy: {
    form: 'umbel',
    count: 36,
    size: 0.7,
    ofHeight: 0.045,
    petals: [],
    petalAspect: 1,
    petal: '#d3d977',
    petalWithered: '#5a5236',
    centre: '#8fa04a',
    centreWithered: '#4b4630',
    centreSize: 0.2,
    faces: 'shoot',
  },
  fern: null, // spores, no flowers
  bamboo: null, // flowers once in decades; not here
}

// --- the bloom ------------------------------------------------------------------

export interface FlowerPose {
  /** Bud → full size, 0–1. */
  size: number
  /** Petals closed → open, 0–1. */
  open: number
  /** Fresh → withered, 0–1. */
  wilt: number
}

const ramp = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** A flower at `bloom` ∈ [0, 1] of its flowering: a bud swells, opens, stands, then withers. */
export function flowerPose(bloom: number): FlowerPose {
  return { size: 0.25 + 0.75 * ramp(0, 0.3, bloom), open: ramp(0.1, 0.35, bloom), wilt: ramp(0.72, 1, bloom) }
}

/** Steps the bloom is meshed in. */
export const FLOWER_STEPS = 24
export const flowerStep = (bloom: number) => Math.round(Math.min(1, Math.max(0, bloom)) * FLOWER_STEPS)

// --- geometry ---------------------------------------------------------------------

type Vec3 = readonly [number, number, number]
const mixed = (a: Vec3, b: Vec3, t: number, k = 1): Vec3 => [
  (a[0] + (b[0] - a[0]) * t) * k,
  (a[1] + (b[1] - a[1]) * t) * k,
  (a[2] + (b[2] - a[2]) * t) * k,
]

/** Collects a mesh as plain numbers. */
class Mesh {
  readonly positions: number[] = []
  readonly colors: number[] = []
  readonly indices: number[] = []

  vertex(x: number, y: number, z: number, c: Vec3): number {
    this.positions.push(x, y, z)
    this.colors.push(c[0], c[1], c[2])
    return this.positions.length / 3 - 1
  }
  quad(a: number, b: number, c: number, d: number) {
    this.indices.push(a, b, c, a, c, d)
  }
}

/** Width of a petal along its length: narrow at the claw, round at the tip. */
const petalWidth = (s: number) => Math.pow(Math.sin(Math.PI * Math.min(0.97, 0.12 + 0.85 * s)), 0.7)

/**
 * One petal: a strip that leaves the axis at `radius`, `lean` radians from upright, and bends
 * outwards by `bend` more towards its tip.
 */
function petal(m: Mesh, turn: number, radius: number, y0: number, length: number, width: number, lean: number, bend: number, base: Vec3, tip: Vec3) {
  const ROWS = 4
  const c = Math.cos(turn)
  const s = Math.sin(turn)
  let out = radius
  let y = y0
  let last: number[] = []
  for (let r = 0; r <= ROWS; r++) {
    const t = r / ROWS
    const half = (petalWidth(t) * width) / 2
    const color = mixed(base, tip, t)
    // two edges and a slightly sunken middle, so a petal catches the light as a surface
    const row = [-1, 0, 1].map((e) => {
      const sunk = e === 0 ? 0.12 * half : 0
      const a = lean + bend * t
      const px = out - sunk * Math.cos(a)
      const py = y - sunk * Math.sin(a)
      return m.vertex(px * c - e * half * s, py, px * s + e * half * c, color)
    })
    if (r > 0) {
      m.quad(last[0], last[1], row[1], row[0])
      m.quad(last[1], last[2], row[2], row[1])
    }
    last = row
    const a = lean + bend * t
    out += (Math.sin(a) * length) / ROWS
    y += (Math.cos(a) * length) / ROWS
  }
}

/** A surface of revolution about +Y: `profile` is (radius, y, colour) from the bottom up. */
function lathe(m: Mesh, profile: { r: number; y: number; c: Vec3 }[], sides: number) {
  let last: number[] = []
  profile.forEach(({ r, y, c }, i) => {
    const ring = Array.from({ length: sides + 1 }, (_, k) => {
      const a = (k / sides) * 2 * Math.PI
      return m.vertex(r * Math.cos(a), y, r * Math.sin(a), c)
    })
    if (i > 0) for (let k = 0; k < sides; k++) m.quad(last[k], ring[k], ring[k + 1], last[k + 1])
    last = ring
  })
}

const GREEN = '#4f7d3a'
const GREEN_WITHERED = '#6b5a36'

/** The mesh of one flower as plain arrays. Pure, so its shape can be tested. */
export function buildFlower(spec: FlowerSpec, pose: FlowerPose): Mesh {
  const m = new Mesh()
  const { open, wilt } = pose
  const fresh = linearRgb(spec.petal)
  const petalColor = mixed(fresh, linearRgb(spec.petalWithered), wilt)
  const centre = mixed(linearRgb(spec.centre), linearRgb(spec.centreWithered), wilt)
  const green = mixed(linearRgb(GREEN), linearRgb(GREEN_WITHERED), wilt)
  const cr = spec.centreSize / 2

  switch (spec.form) {
    case 'daisy': {
      // the receptacle behind, then the disc: a low dome, paler where the florets are open
      const rim = mixed(centre, fresh, 0.35 * (1 - wilt))
      const dome = 0.16 + 0.1 * wilt
      lathe(m, [{ r: 0, y: -0.06, c: green }, { r: cr * 0.85, y: -0.02, c: green }, { r: cr * 1.04, y: 0.03, c: green }], 14)
      lathe(
        m,
        [0, 0.35, 0.65, 0.9, 1].map((t) => ({ r: cr * Math.cos((t * Math.PI) / 2), y: 0.03 + dome * 0.4 * Math.sin((t * Math.PI) / 2), c: mixed(rim, centre, Math.min(1, t * 1.6)) })),
        14,
      )
      spec.petals.forEach((n, whorl) => {
        const length = (0.5 - cr) * (1 - 0.35 * wilt) * (1 - 0.12 * whorl)
        // folded over the disc in bud, flat out when open, hanging back when withered
        const lean = -0.75 + (1.45 + 0.75 - 0.22 * whorl) * open + 0.7 * wilt
        for (let k = 0; k < n; k++) {
          const turn = ((k + 0.5 * whorl) / n) * 2 * Math.PI
          petal(m, turn, cr * 0.97, 0.035 + 0.008 * whorl, length, length / spec.petalAspect, lean, 0.25 * (1 - open) + 0.5 * wilt, mixed(petalColor, centre, 0.2), petalColor)
        }
      })
      // bracts
      for (let k = 0; k < 10; k++) petal(m, (k / 10) * 2 * Math.PI, cr * 0.9, 0, 0.16, 0.09, 0.2 + 1.2 * open, 0.3, green, green)
      break
    }
    case 'rose': {
      lathe(m, [{ r: 0, y: -0.02, c: green }, { r: 0.09, y: 0.04, c: green }, { r: 0.07, y: 0.1, c: green }], 8)
      const whorls = spec.petals.length
      spec.petals.forEach((n, w) => {
        const inner = w / (whorls - 1)
        const length = 0.52 * (1 - 0.4 * inner) * (1 - 0.25 * wilt)
        const lean = (0.12 + 1.05 * (1 - inner * 0.85) * open) * (1 + 0.5 * wilt)
        for (let k = 0; k < n; k++) {
          const turn = ((k + 0.37 * w) / n) * 2 * Math.PI
          // the heart of the flower is darker
          const c = mixed(petalColor, petalColor, 0, 1 - 0.35 * inner)
          petal(m, turn, 0.05 * (1 - inner), 0.06 + 0.02 * w, length, length / spec.petalAspect, lean, -0.55 * (1 - open) + 0.35 * open, mixed(c, c, 0, 0.8), c)
        }
      })
      if (open > 0.6) lathe(m, [{ r: cr, y: 0.1, c: centre }, { r: cr * 0.7, y: 0.16, c: centre }, { r: 0, y: 0.18, c: centre }], 8)
      for (let k = 0; k < 5; k++) petal(m, ((k + 0.5) / 5) * 2 * Math.PI, 0.06, 0.05, 0.28, 0.12, 0.15 + 1.5 * open, 0.3, green, green)
      break
    }
    case 'catkin': {
      // a thread of beads, lengthening as it opens
      const length = 0.45 + 0.55 * open
      const beads = 7
      const profile: { r: number; y: number; c: Vec3 }[] = [{ r: 0.012, y: 0, c: green }]
      for (let b = 0; b < beads; b++) {
        const y = length * (0.08 + (0.92 * b) / beads)
        const step = (length * 0.92) / beads
        const r = cr * (1 - 0.35 * (b / beads)) * (1 - 0.3 * wilt)
        profile.push({ r: r * 0.35, y, c: centre }, { r, y: y + step * 0.45, c: petalColor })
      }
      profile.push({ r: 0, y: length, c: petalColor })
      lathe(m, profile, 5)
      break
    }
    case 'umbel': {
      // spokes to a globe of small florets
      const heads = 19
      const reach = 0.5 * (0.7 + 0.3 * open)
      const r = 0.075 * (0.6 + 0.4 * open)
      for (let k = 0; k < heads; k++) {
        const y = 1 - (1.35 * (k + 0.5)) / heads // down to a little below the middle
        const ring = Math.sqrt(1 - y * y)
        const a = k * 2.39996
        const [dx, dy, dz] = [ring * Math.cos(a), y, ring * Math.sin(a)]
        const [x, h, z] = [dx * reach, 0.35 + dy * reach * 0.8, dz * reach]
        // the stalk: a sliver from the hub
        const hub = [m.vertex(-dz * 0.012, 0.35, dx * 0.012, green), m.vertex(dz * 0.012, 0.35, -dx * 0.012, green)]
        const end = m.vertex(x, h, z, green)
        m.indices.push(hub[0], hub[1], end)
        // the floret: an octahedron
        const p = [m.vertex(x + r, h, z, petalColor), m.vertex(x, h, z + r, petalColor), m.vertex(x - r, h, z, petalColor), m.vertex(x, h, z - r, petalColor)]
        const top = m.vertex(x, h + r, z, mixed(petalColor, centre, 0.5))
        const bottom = m.vertex(x, h - r, z, centre)
        for (let q = 0; q < 4; q++) m.indices.push(p[q], top, p[(q + 1) % 4], p[(q + 1) % 4], bottom, p[q])
      }
      lathe(m, [{ r: 0.014, y: 0, c: green }, { r: 0.014, y: 0.35, c: green }], 5)
      break
    }
  }
  return m
}

const meshes = new Map<string, THREE.BufferGeometry>()

/** The flower of `species` at one step of its bloom; shared by every plant, so it lives for the page. */
export function getFlowerGeometry(species: SpeciesId, step: number): THREE.BufferGeometry {
  const key = `${species}:${step}`
  let g = meshes.get(key)
  if (!g) {
    const spec = FLOWERS[species]
    if (!spec) throw new Error(`${species} has no flowers`)
    const m = buildFlower(spec, flowerPose(step / FLOWER_STEPS))
    g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute(m.colors, 3))
    g.setIndex(m.indices)
    g.computeVertexNormals()
    meshes.set(key, g)
  }
  return g
}

/** PBR parameters of the flower material; its colour is in the vertices. */
export const FLOWER_PBR = { roughness: 0.75, metalness: 0 } as const

// --- placing them -------------------------------------------------------------------

/** What of a `MorphedPlant` the flowers hang on. */
export interface FlowerHost {
  readonly leafMatrices: { readonly array: ArrayLike<number> }
  readonly flowerSites: Int32Array
  readonly leafLength: number
  /** Height of the plant, plant units. */
  readonly top: number
}

const EPS = 1e-6

/**
 * Write the instance matrices of a plant's open flowers to `out` (16 floats each) and return how
 * many there are. A flower sits where its shoot's leaf does. `light` is the unit vector towards
 * the sun in the plant's axes: a capitulum faces it, and nods as it goes to seed.
 */
export function writeFlowers(plant: FlowerHost, look: SeasonLook, out: Float32Array, light: Vec3 = SUN_DIRECTION): number {
  const spec = FLOWERS[look.species]
  if (!spec || look.bloom === null) return 0
  const { size, wilt } = flowerPose(flowerStep(look.bloom) / FLOWER_STEPS)
  const s = Math.max(spec.size * plant.leafLength, spec.ofHeight * plant.top) * size
  if (!(s > EPS)) return 0
  const m = plant.leafMatrices.array
  let n = 0
  for (let k = 0; k < plant.flowerSites.length && n < spec.count; k++) {
    const o = plant.flowerSites[k] * 16
    let [dx, dy, dz] = [m[o + 4], m[o + 5], m[o + 6]]
    const l = Math.hypot(dx, dy, dz)
    if (l < EPS) continue // its shoot is not out yet
    dx /= l
    dy /= l
    dz /= l
    if (spec.faces === 'sun') {
      const nod = 1.1 * wilt
      dx = 0.3 * dx + light[0]
      dy = 0.3 * dy + 0.35 + light[1] - nod
      dz = 0.3 * dz + light[2]
    } else if (spec.faces === 'down') {
      dx *= 0.35
      dz *= 0.35
      dy = -1
    } else {
      dy += 0.5 - 1.1 * wilt
    }
    writeLeafMatrix(out, n * 16, m[o + 12], m[o + 13], m[o + 14], dx, dy, dz, s, light[0], light[1], light[2])
    n++
  }
  return n
}

