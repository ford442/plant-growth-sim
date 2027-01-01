/**
 * The canopy light field (pure): who shades whom.
 *
 * Every plant's leaves are put into one coarse grid of leaf area density over the bed, at the
 * places the plant's shape has them. Light then falls by Beer–Lambert along two rays from each
 * sampled leaf: one to the sun, one straight up (the sky's share, which is there on a cloudy day
 * too). A plant's `light` is the mean over its leaves, as a fraction of the light above the
 * canopy.
 *
 * Its **own leaves do not count**: the species' light response was tuned for whole plants in the
 * open, self-shading included, so a plant with no neighbours reads exactly 1 and grows as it
 * always did.
 */
import type { SpeciesForm } from '../architecture/form'
import { growArchitecture } from '../architecture/grow'
import { SPECIES_PLANS, isForm } from '../architecture/species'
import { BLADE_LENGTH, DEFAULT_PLANT_SEED, generateLSystem, hash01, interpretLSystem, type LSystemDef, type RuleSpecies, type Segment } from '../LSystem'
import { iterationCeiling, SPECIES_PHYSIOLOGY } from '../physiology'
import { stageOf } from '../LSystemMorph'
import type { SpeciesId } from '../species'
import { GARDEN_WIDTH } from './volume'

export const CANOPY_CELLS = 32
/** Height the grid covers, m (the tallest plant is an oak at 7). */
export const CANOPY_HEIGHT = 8
const N = CANOPY_CELLS
const CELL = GARDEN_WIDTH / N
const LAYER = CANOPY_HEIGHT / N
const VOLUME = CELL * CELL * LAYER

/** Leaves put into the grid per plant: enough that a big crown is foliage and not a cloud of dots. */
export const CROWN_SAMPLES = 128
/** Every how many of them the light is looked up at. */
const LOOK_EVERY = 4
/** Later stages of an L-system only divide the twigs of this one. */
const CROWN_STAGE = 5

/** Extinction per unit leaf area index (leaves at every angle). */
const EXTINCTION = 0.5
/** Share of the light that comes from the sun's direction; the rest is the sky overhead. */
const SUN_SHARE = 0.7

/** Leaf area of a full crown per m² of ground under it. */
const LEAF_AREA_INDEX: Record<SpeciesId, number> = {
  sunflower: 2.5,
  oak: 5.5,
  rose: 3.5,
  fern: 3,
  bamboo: 5,
  ivy: 4,
}

/**
 * How much broader a crown is than the turtle draws it. The L-systems grow slim, columnar plants;
 * a real oak covers about as much ground as it is tall. Leaves keep the places the L-system gives
 * them, moved outwards by this much. A plant grown from its form needs none: its crown is the one drawn.
 */
const CROWN_BREADTH: Record<RuleSpecies, number> = {
  oak: 2.6,
  rose: 1.6,
  fern: 1.6,
  bamboo: 2.2,
  ivy: 1,
}

interface Crown {
  /** x, y, z per sample, in units of the plant's height. */
  points: Float32Array
  /** Crown radius in the same units. */
  radius: number
}

const crowns = new Map<string, Crown>()

const topOf = (segments: readonly Segment[]) => segments.reduce((top, s) => Math.max(top, s.end[1]), 1e-6)

/** Sample `i` of the crown, stratified: a draw from the `i`th of equal stretches of [0, 1). */
const stratum = (i: number) => (i + hash01(i)) / CROWN_SAMPLES

/** The leaves an L-system grows, moved outwards by `breadth`. */
function ruleCrown(def: LSystemDef, stage: number, breadth: number): Float32Array {
  const { leaves, segments } = interpretLSystem(generateLSystem(def.axiom, def.rules, stage), def)
  const top = topOf(segments)
  const points = new Float32Array(CROWN_SAMPLES * 3)
  const out = breadth / top
  for (let i = 0; i < CROWN_SAMPLES; i++) {
    const { position } = leaves[Math.floor(stratum(i) * leaves.length)]
    points[i * 3] = position[0] * out
    points[i * 3 + 1] = Math.max(0, position[1] / top)
    points[i * 3 + 2] = position[2] * out
  }
  return points
}

/** Points along the blades that are drawn, as many on each as it has area. */
function formCrown(form: SpeciesForm, stage: number): Float32Array {
  const { leaves, segments } = growArchitecture(form, DEFAULT_PLANT_SEED, stage)
  const top = topOf(segments)
  const area = leaves.reduce((sum, l) => sum + l.size * l.size, 0)
  const points = new Float32Array(CROWN_SAMPLES * 3)
  let leaf = 0
  let before = 0 // area of the leaves up to this one
  for (let i = 0; i < CROWN_SAMPLES; i++) {
    while (leaf < leaves.length - 1 && before + leaves[leaf].size ** 2 < stratum(i) * area) before += leaves[leaf++].size ** 2
    const { position, direction, size } = leaves[leaf]
    const reach = size * BLADE_LENGTH * hash01(CROWN_SAMPLES + i)
    for (let c = 0; c < 3; c++) points[i * 3 + c] = (position[c] + direction[c] * reach) / top
    points[i * 3 + 1] = Math.max(0, points[i * 3 + 1])
  }
  return points
}

/**
 * Where a species' leaves are at a stage, in units of the plant's height. Leaf *positions* do not
 * depend on the plant's seed (only leaf sizes do), so one crown serves every plant of a species.
 */
export function crownOf(species: SpeciesId, progress: number): Crown {
  const plan = SPECIES_PLANS[species]
  const stage = Math.min(stageOf(progress), iterationCeiling(SPECIES_PHYSIOLOGY[species]), isForm(plan) ? Infinity : CROWN_STAGE)
  const key = `${species}:${stage}`
  let crown = crowns.get(key)
  if (!crown) {
    const points = isForm(plan) ? formCrown(plan, stage) : ruleCrown(plan, stage, CROWN_BREADTH[species as RuleSpecies])
    let r2 = 0
    for (let i = 0; i < points.length; i += 3) r2 += points[i] ** 2 + points[i + 2] ** 2
    crown = { points, radius: Math.max(0.08, Math.sqrt((2 * r2) / CROWN_SAMPLES)) }
    crowns.set(key, crown)
  }
  return crown
}

/** What the light field needs to know of a plant. */
export interface CanopyPlant {
  species: SpeciesId
  x: number
  z: number
  yaw: number
  height: number
  lsystemProgress: number
  /** Working leaf area, 0–1 (`leafArea`): a bare oak shades nothing. */
  leaves: number
}

/** Shares of the light above the canopy. */
export interface CanopyField {
  /** Mean light at a plant's leaves (index in the list it was built from), 0–1. */
  plant(i: number): number
  /** Light at a point (m), 0–1: what a seed there would get. */
  at(x: number, y: number, z: number): number
}

/** Leaf area of a plant, m². */
export function plantLeafArea(p: CanopyPlant): number {
  const r = crownOf(p.species, p.lsystemProgress).radius * p.height
  return LEAF_AREA_INDEX[p.species] * Math.PI * r * r * p.leaves
}

// scratch (synchronous, never re-entered): density in m² of leaf per m³, and every sampled leaf in grid units
const density = new Float64Array(N * N * N)
let spots = new Float64Array(0)

/** Add `amount` of density at a point (grid units), shared between the eight cells round it. */
function deposit(gx: number, gy: number, gz: number, amount: number): void {
  const x = gx - 0.5
  const y = gy - 0.5
  const z = gz - 0.5
  const i = Math.floor(x)
  const j = Math.floor(y)
  const k = Math.floor(z)
  for (let b = 0; b < 2; b++) {
    const yi = j + b < 0 ? 0 : j + b
    if (yi >= N) continue
    const wy = amount * (b ? y - j : 1 - y + j)
    for (let e = 0; e < 2; e++) {
      const zi = k + e
      if (zi < 0 || zi >= N) continue
      const wz = wy * (e ? z - k : 1 - z + k)
      const row = (yi * N + zi) * N
      if (i >= 0 && i < N) density[row + i] += wz * (1 - x + i)
      if (i + 1 >= 0 && i + 1 < N) density[row + i + 1] += wz * (x - i)
    }
  }
}

/** Leaf area per m² crossed on the way out of the canopy from a point (grid units), one layer a step or finer. */
function depth(gx: number, gy: number, gz: number, sx: number, sy: number, sz: number, top: number): number {
  let sum = 0
  // half a step in, so that a leaf is not under itself
  let x = gx + sx / 2
  let y = gy + sy / 2
  let z = gz + sz / 2
  while (y < top && x >= 0 && x < N && z >= 0 && z < N) {
    sum += density[((y | 0) * N + (z | 0)) * N + (x | 0)]
    x += sx
    y += sy
    z += sz
  }
  return sum > 0 ? sum * LAYER : 0
}

/** Below this the sun's ray would leave through the side of the bed anyway. */
const LOWEST_SUN = 0.12

/**
 * The light field over `plants` with the sun in direction `sun` (a unit vector towards it).
 * The field reads shared scratch: use it before building the next one.
 */
export function canopyField(plants: readonly CanopyPlant[], sun: readonly [number, number, number]): CanopyField {
  density.fill(0)
  const direct = Math.max(sun[1], LOWEST_SUN)
  const flat = Math.hypot(sun[0], sun[2])
  // the same bearing, lifted to the lowest elevation the grid can resolve; a step is one layer long
  const across = flat > 0 ? (Math.sqrt(1 - direct * direct) / flat) * (LAYER / CELL) : 0
  const sx = sun[0] * across
  const sz = sun[2] * across

  const stride = CROWN_SAMPLES * 3
  if (spots.length < plants.length * stride) spots = new Float64Array(plants.length * stride)
  let top = 0
  plants.forEach((p, n) => {
    const { points } = crownOf(p.species, p.lsystemProgress)
    // the same turn about the stem as the view's `rotation-y`
    const c = Math.cos(p.yaw) * p.height
    const s = Math.sin(p.yaw) * p.height
    for (let i = 0, o = n * stride; i < stride; i += 3, o += 3) {
      spots[o] = (p.x + c * points[i] + s * points[i + 2] + GARDEN_WIDTH / 2) / CELL
      spots[o + 1] = (points[i + 1] * p.height) / LAYER
      spots[o + 2] = (p.z + c * points[i + 2] - s * points[i] + GARDEN_WIDTH / 2) / CELL
    }
    if (p.height > top) top = p.height
  })
  const spread = (n: number, sign: 1 | -1) => {
    const each = (sign * plantLeafArea(plants[n])) / CROWN_SAMPLES / VOLUME
    if (each === 0) return
    for (let o = n * stride; o < (n + 1) * stride; o += 3) deposit(spots[o], spots[o + 1], spots[o + 2], each)
  }
  for (let n = 0; n < plants.length; n++) spread(n, 1)
  const ceiling = Math.min(N, Math.ceil(top / LAYER) + 1)
  const light = (x: number, y: number, z: number) =>
    SUN_SHARE * Math.exp(-EXTINCTION * depth(x, y, z, sx, direct, sz, ceiling)) + (1 - SUN_SHARE) * Math.exp(-EXTINCTION * depth(x, y, z, 0, 1, 0, ceiling))

  return {
    plant(n) {
      if (plants.length === 1) return 1
      // lift its own leaves out of the grid, look, and put them back
      spread(n, -1)
      let sum = 0
      for (let o = n * stride; o < (n + 1) * stride; o += 3 * LOOK_EVERY) sum += light(spots[o], spots[o + 1], spots[o + 2])
      spread(n, 1)
      return Math.min(1, (sum * LOOK_EVERY) / CROWN_SAMPLES)
    },
    at: (x, y, z) => light((x + GARDEN_WIDTH / 2) / CELL, y / LAYER, (z + GARDEN_WIDTH / 2) / CELL),
  }
}
