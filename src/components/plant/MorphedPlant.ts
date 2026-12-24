import * as THREE from 'three'
import { SPECIES_LSYSTEMS, architectureCap, hash01, leafSpec, type LSystemDef, type LeafSpec } from '../../simulation/LSystem'
import { BED_LAYOUT } from '../../simulation/plot'
import type { SpeciesId } from '../../simulation/species'
import {
  LEAF_STRIDE,
  MAX_ITERATIONS,
  createMorphBuilder,
  sampleEndThickness,
  sampleLeaves,
  sampleSegments,
  sampleThickness,
  type LSystemMorph,
  type MorphBuilder,
} from '../../simulation/LSystemMorph'
import { createBranchGeometry } from './branchGeometry'
import { RADIUS_PER_THICKNESS, branchDetail, writeBranchMatrices, writeBranchShapes, type BranchDetail } from './branchMatrix'
import { foliageScale } from './heroScale'
import { LEAF_LENGTH, createLeafGeometry, leafRows } from './leafGeometry'
import { writeLeafMatrices } from './leafMatrix'
import { buildClusters, type PlantClusters } from './plantClusters'
import { MAX_FOLD } from './plantLod'

/** Re-posing is skipped when the factor moved less than this (stalled growth costs nothing). */
const T_EPSILON = 1e-4

/**
 * The drawable form of one L-system morph: the instance matrices, tapers and girths of
 * every branch and leaf, re-posed in place for any t. A branch is one instance of a shared
 * cylinder, a leaf one of the species' shared blade (`leafGeometry`).
 *
 * It is the **whole** plant in plant units, whatever is on screen: a view draws from it
 * through its own `PlantLayers`, which copies out the clusters and detail that view needs,
 * and the GLB export (plantExport.ts) reads it directly. It is shared by every view of the
 * same plant (species + seed) at the same stage, so a frame costs one re-pose per plant
 * rather than one per view; `setMorph` is a no-op for a t it already holds.
 */
export class MorphedPlant {
  /** Whole iteration shown at t = 0 (t = 1 is the next one). */
  readonly stage: number
  /** The plant seed its leaf sizes were drawn from. */
  readonly seed: number
  readonly key: string
  readonly leafCount: number
  readonly segmentCount: number
  /** The unit cylinder every branch instances; shared between plants, so not owned (never disposed) here. */
  readonly branchGeometry: THREE.BufferGeometry
  readonly branchSides: number
  readonly branchMatrices: THREE.InstancedBufferAttribute
  /** Far-end radius ÷ near-end radius of each branch (see `writeBranchShapes`). */
  readonly tapers: Float32Array
  /** Radius ÷ twig radius of each branch. */
  readonly girths: Float32Array
  /** Radius of a twig tip, plant units: `girth × twigRadius` is a branch's radius. */
  readonly twigRadius: number
  /** The species' blade, simplified for the number of leaves; shared between plants, so not owned (never disposed) here. */
  readonly leafGeometry: THREE.BufferGeometry
  readonly leaf: LeafSpec
  readonly leafRows: number
  readonly leafMatrices: THREE.InstancedBufferAttribute
  /**
   * A fixed draw per leaf from `[0, MAX_FOLD)`: a view folding `k` leaves into one keeps those
   * whose rank is a multiple of `k`, so a coarser set is always a subset of a finer one.
   */
  readonly leafRanks: Uint8Array

  readonly clusters: PlantClusters
  /** Box of each cluster in the current pose, branches and leaves: min x, y, z, max x, y, z. */
  readonly clusterBounds: Float32Array
  /** Box of the whole plant in the current pose, plant units. */
  readonly bounds = new THREE.Box3()
  /**
   * Height of the highest branch point in the current pose, plant units: what the display
   * scale normalises (`heroScale`).
   */
  top = 0
  /** Length of a typical leaf in the current pose, plant units. */
  leafLength = 0
  /** Counts re-poses, so a view knows when what it copied is stale. */
  version = 0

  private readonly def: LSystemDef
  private readonly morph: LSystemMorph
  private readonly segmentPose: Float32Array
  private readonly thicknessPose: Float32Array
  private readonly endThicknessPose: Float32Array
  private readonly leafPose: Float32Array
  private lastT = NaN

  constructor(key: string, seed: number, morph: LSystemMorph, def: LSystemDef) {
    this.leaf = leafSpec(def)
    this.key = key
    this.seed = seed
    this.def = def
    this.morph = morph
    this.stage = morph.iterations
    this.leafCount = morph.leafCount

    this.segmentCount = morph.segmentCount
    const detail = branchDetail(morph.segmentCount)
    this.branchGeometry = getBranchGeometry(detail)
    this.branchSides = detail.radialSegments
    this.branchMatrices = new THREE.InstancedBufferAttribute(new Float32Array(morph.segmentCount * 16), 16)
    this.segmentPose = new Float32Array(morph.segmentsTo.length)
    this.thicknessPose = new Float32Array(morph.segmentCount)
    this.endThicknessPose = new Float32Array(morph.segmentCount)
    this.tapers = new Float32Array(morph.segmentCount)
    this.girths = new Float32Array(morph.segmentCount)
    this.twigRadius = def.thickness * RADIUS_PER_THICKNESS

    this.leafRows = leafRows(morph.leafCount)
    this.leafGeometry = getLeafGeometry(this.leaf, this.leafRows)
    this.leafMatrices = new THREE.InstancedBufferAttribute(new Float32Array(morph.leafCount * 16), 16)
    this.leafPose = new Float32Array(morph.leafCount * LEAF_STRIDE)
    this.leafRanks = Uint8Array.from({ length: morph.leafCount }, (_, j) => Math.floor(hash01(j) * MAX_FOLD))

    this.clusters = buildClusters(morph.segmentParent, morph.leafSegment)
    this.clusterBounds = new Float32Array(this.clusters.count * 6)
  }

  /** Pose the plant `t ∈ [0, 1]` of the way from `stage` to `stage + 1`. */
  setMorph(t: number): void {
    const k = this.morph.isStatic ? 0 : Math.min(1, Math.max(0, t))
    if (k === this.lastT || (Math.abs(k - this.lastT) < T_EPSILON && k !== 0 && k !== 1)) return
    this.lastT = k

    sampleSegments(this.morph, k, this.segmentPose)
    sampleThickness(this.morph, k, this.thicknessPose)
    sampleEndThickness(this.morph, k, this.endThicknessPose)
    sampleLeaves(this.morph, k, this.leafPose)
    const n = this.segmentCount
    writeBranchMatrices(this.segmentPose, this.thicknessPose, n, this.branchMatrices.array as Float32Array, this.endThicknessPose)
    writeBranchShapes(this.thicknessPose, this.endThicknessPose, this.def.thickness, n, this.tapers, this.girths)

    this.measureBranches()
    const foliage = foliageScale(this.top)
    this.leafLength = 0.16 * this.leaf.size * LEAF_LENGTH * foliage // 0.16: the middle of the turtle's size band
    writeLeafMatrices(this.leafPose, this.leafCount, this.leafMatrices.array as Float32Array, undefined, foliage)
    this.measureLeaves(foliage)
    this.version++
  }

  /** One pass over the posed segments: every cluster's box, and the top of the stem. */
  private measureBranches(): void {
    const p = this.segmentPose
    const w = this.thicknessPose
    const b = this.clusterBounds
    const { count, segmentStart } = this.clusters
    let top = 0
    for (let c = 0; c < count; c++) {
      let x0 = Infinity
      let y0 = Infinity
      let z0 = Infinity
      let x1 = -Infinity
      let y1 = -Infinity
      let z1 = -Infinity
      let widest = 0
      for (let i = segmentStart[c]; i < segmentStart[c + 1]; i++) {
        if (w[i] > widest) widest = w[i]
        for (let o = i * 6; o < i * 6 + 6; o += 3) {
          const x = p[o]
          const y = p[o + 1]
          const z = p[o + 2]
          if (x < x0) x0 = x
          if (x > x1) x1 = x
          if (y < y0) y0 = y
          if (y > y1) y1 = y
          if (z < z0) z0 = z
          if (z > z1) z1 = z
        }
      }
      if (y1 > top) top = y1
      const pad = widest * RADIUS_PER_THICKNESS
      const o = c * 6
      b[o] = x0 - pad
      b[o + 1] = y0 - pad
      b[o + 2] = z0 - pad
      b[o + 3] = x1 + pad
      b[o + 4] = y1 + pad
      b[o + 5] = z1 + pad
    }
    this.top = top
  }

  /** …then grown to hold the leaves, base to tip, and joined into `bounds`. */
  private measureLeaves(foliage: number): void {
    const p = this.leafPose
    const b = this.clusterBounds
    const { count, leafStart } = this.clusters
    const all = this.bounds.makeEmpty()
    for (let c = 0; c < count; c++) {
      const o = c * 6
      for (let j = leafStart[c]; j < leafStart[c + 1]; j++) {
        const s = j * LEAF_STRIDE
        const len = p[s + 6] * foliage * LEAF_LENGTH
        if (len === 0) continue
        for (let a = 0; a < 3; a++) {
          // half a blade's width (and its droop) is under half its length for every species
          const base = p[s + a]
          const mid = base + p[s + 3 + a] * len * 0.5
          const lo = Math.min(base, mid - len * 0.6)
          const hi = Math.max(base, mid + len * 0.6)
          if (lo < b[o + a]) b[o + a] = lo
          if (hi > b[o + 3 + a]) b[o + 3 + a] = hi
        }
      }
      all.min.x = Math.min(all.min.x, b[o])
      all.min.y = Math.min(all.min.y, b[o + 1])
      all.min.z = Math.min(all.min.z, b[o + 2])
      all.max.x = Math.max(all.max.x, b[o + 3])
      all.max.y = Math.max(all.max.y, b[o + 4])
      all.max.z = Math.max(all.max.z, b[o + 5])
    }
  }

  /** Nothing to release: the geometry is shared and the buffers are plain typed arrays. */
  dispose(): void {}
}

// --- shared branch cylinder ---------------------------------------------------

const cylinders = new Map<string, THREE.BufferGeometry>()

/**
 * Unit cylinder (radius 1, height 1) standing on the origin along +Y, which
 * `writeBranchMatrix` stretches onto each segment; `endRadius` < 1 is a frustum (only the
 * GLB export uses one, the views taper in the shader). One per detail level, shared by
 * every plant, so it lives for the page.
 */
export function getBranchGeometry({ radialSegments, capped }: BranchDetail, endRadius = 1): THREE.BufferGeometry {
  const key = `${radialSegments}:${capped}:${endRadius}`
  let g = cylinders.get(key)
  if (!g) {
    g = createBranchGeometry(radialSegments, capped, endRadius)
    cylinders.set(key, g)
  }
  return g
}

// --- shared leaf blades -------------------------------------------------------

const blades = new Map<string, THREE.BufferGeometry>()

/** One blade per shape and level of detail, shared by every plant, so it lives for the page. */
export function getLeafGeometry(leaf: LeafSpec, rows: number): THREE.BufferGeometry {
  const key = `${leaf.shape}:${leaf.aspect}:${leaf.fold}:${leaf.curl}:${rows}`
  let g = blades.get(key)
  if (!g) {
    g = createLeafGeometry(leaf, rows)
    blades.set(key, g)
  }
  return g
}

// --- shared cache -----------------------------------------------------------

/**
 * Every individual of the bed can be drawn at two stages at once (the one it is
 * leaving and the one it just reached), and the focused plant's architecture view
 * shares its bed entry. Holding fewer than that would rebuild plants that are
 * still on screen every time the focus or a stage changes.
 */
const MAX_CACHED = BED_LAYOUT.length * 2
const builders = new Map<string, MorphBuilder>() // insertion order = least → most recently used
const plants = new Map<string, MorphedPlant>() // insertion order = least → most recently used

/**
 * The morph for the plant `species` grown from `seed`, starting at `stage`, built
 * once and shared. The seed is part of the identity: it decides each leaf's size,
 * so two individuals of one species are two plants (each interpreted once, under
 * the species' segment budget), and a plant that is redrawn — focus moves, the
 * view changes, React re-renders — is the same plant. The strings, lineage and
 * geometry are the expensive part and only happen when the stage steps, never per
 * frame.
 */
export function getMorphedPlant(species: SpeciesId, stage: number, seed: number): MorphedPlant {
  const def = SPECIES_LSYSTEMS[species] ?? SPECIES_LSYSTEMS.sunflower
  // past the species' segment budget every stage draws the same capped plant: share one entry
  const n = Math.max(0, Math.min(architectureCap(def, MAX_ITERATIONS), Math.floor(stage)))
  const plantKey = `${species}:${seed}`
  const key = `${plantKey}:${n}`

  const hit = plants.get(key)
  if (hit) {
    plants.delete(key) // refresh recency
    plants.set(key, hit)
    return hit
  }

  let builder = builders.get(plantKey)
  if (builder) builders.delete(plantKey)
  else builder = createMorphBuilder(def, seed)
  builders.set(plantKey, builder)
  while (builders.size > MAX_CACHED * 2) builders.delete(builders.keys().next().value as string)

  const plant = new MorphedPlant(key, seed, builder.morph(n), def)
  plants.set(key, plant)

  while (plants.size > MAX_CACHED) {
    const oldest = plants.keys().next().value as string
    plants.get(oldest)?.dispose()
    plants.delete(oldest)
  }
  return plant
}
