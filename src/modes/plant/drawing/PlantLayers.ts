import * as THREE from 'three'
import type { SpeciesId } from '../../../simulation/species'
import { FLOWERS, FLOWER_PBR, flowerStep, getFlowerGeometry, writeFlowers } from './flowers'
import { hasFallen, isSummer, leafTurn, leafUnfold, seasonLook, writeLeafPigment, type SeasonLook } from './leafAppearance'
import { SUN_DIRECTION, writeLeafMatrix } from './leafMatrix'
import { LEAF_DRAWS } from './leafDraws'
import { getBranchGeometry, getLeafGeometry, type MorphedPlant } from './MorphedPlant'
import { CLUSTER_SEGMENTS } from './plantClusters'
import { leafFold, levelUnits, lodLevel, type PlantLodConfig } from './plantLod'

/**
 * What the camera of this frame means for a plant, shared by every plant in the view. Fill
 * it once a frame with {@link readView}.
 */
export interface PlantView {
  eye: THREE.Vector3
  viewProjection: THREE.Matrix4
  coordinateSystem: THREE.CoordinateSystem
  /** The projection above is a reversed-depth one, whose near and far planes are the other way round. */
  reversedDepth: boolean
  /** Pixels a length of 1 covers at distance 1, straight ahead. */
  pixels: number
  /** Unit vector towards the key light: where the shadows on the ground fall from. */
  sun: THREE.Vector3
}

export const createView = (): PlantView => ({
  eye: new THREE.Vector3(),
  viewProjection: new THREE.Matrix4(),
  coordinateSystem: THREE.WebGLCoordinateSystem,
  reversedDepth: false,
  pixels: 1,
  sun: new THREE.Vector3(...SUN_DIRECTION),
})

/** Read the camera into `view`. `height` is the viewport's height in CSS pixels. */
export function readView(view: PlantView, camera: THREE.PerspectiveCamera, height: number): void {
  // the controls and rigs moved it this frame; three only refreshes these when it renders
  camera.updateMatrixWorld()
  view.eye.setFromMatrixPosition(camera.matrixWorld)
  view.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  view.coordinateSystem = camera.coordinateSystem
  view.reversedDepth = camera.reversedDepth
  view.pixels = (height / 2) * camera.projectionMatrix.elements[5]
}

/** How finely one instance is meshed. The bed never brings a plant close, so it asks for less. */
export interface PlantDetail {
  /** Most sides a branch may have; end caps are dropped with fewer than {@link CAPPED_SIDES}. */
  branchSides: number
  leafRows: number
}

const CAPPED_SIDES = 8
export const HERO_DETAIL: PlantDetail = { branchSides: 10, leafRows: 8 }
export const BED_DETAIL: PlantDetail = { branchSides: 5, leafRows: 3 }

const HIDDEN = -32768

const frustum = new THREE.Frustum()
const matrix = new THREE.Matrix4()
const eye = new THREE.Vector3()
const sun = new THREE.Vector3()
const box = new THREE.Box3()

/**
 * One plant on screen: an instanced mesh of branches and one of leaves, holding only what
 * this camera can see of a shared {@link MorphedPlant}.
 *
 * Every frame each cluster (a bough) is tested against the view frustum and given a level
 * of detail from its distance; if any answer changed, or the plant was re-posed, the
 * visible instances are copied into the two draw buffers and `mesh.count` drops to what was
 * copied. Within a visible cluster, twigs too thin to see are skipped and leaves too small
 * to tell apart are folded into fewer, larger cards. The plant itself is only read, so the
 * export and every other view still have all of it.
 *
 * A bough that is out of the picture is kept while its **shadow** on the ground is in it.
 *
 * The season (`SeasonLook`) is applied in that copy too: a leaf that has fallen is left out,
 * one still unfolding is drawn smaller, and one that has turned carries its colour in the
 * `leafSeason` attribute. Flowers are a third mesh, whose geometry is the step the bloom is at.
 */
export class PlantLayers {
  readonly plant: MorphedPlant
  readonly branches: THREE.InstancedMesh
  readonly leaves: THREE.InstancedMesh
  /** Null for a species that does not flower. */
  readonly flowers: THREE.InstancedMesh | null

  private readonly taper: THREE.InstancedBufferAttribute
  private readonly girth: THREE.InstancedBufferAttribute
  private readonly leafId: THREE.InstancedBufferAttribute
  /** Linear r, g, b of the pigment and how far it covers the green, per drawn leaf (`writeLeafPigment`). */
  private readonly leafSeason: THREE.InstancedBufferAttribute
  /** Brightness of each drawn leaf, about 1; it stays with the leaf. */
  private readonly leafTone: THREE.InstancedBufferAttribute
  /** LOD level per cluster, `HIDDEN` when culled: what the draw buffers were filled for. */
  private readonly held: Int16Array
  private heldVersion = -1
  private heldLod: PlantLodConfig | null = null
  private heldSeason = ''
  /** Full leaf, no flowers: what a view that knows no seasons draws. */
  private readonly summer: SeasonLook

  constructor(plant: MorphedPlant, detail: PlantDetail) {
    this.plant = plant
    const segments = Math.max(1, plant.segmentCount)
    const leaves = Math.max(1, plant.leafCount)
    const dynamic = (count: number, size = 1) =>
      new THREE.InstancedBufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage)
    this.taper = dynamic(segments)
    this.girth = dynamic(segments)
    this.leafId = dynamic(leaves)
    this.leafSeason = dynamic(leaves, 4)
    this.leafTone = dynamic(leaves)

    // clones: the per-instance attributes belong to this plant, and disposing one plant's geometry must not touch another's
    const sides = Math.min(detail.branchSides, plant.branchSides)
    const cylinder = getBranchGeometry({ radialSegments: sides, capped: sides >= CAPPED_SIDES }).clone()
    cylinder.setAttribute('taper', this.taper)
    cylinder.setAttribute('girth', this.girth)
    const blade = getLeafGeometry(plant.leaf, Math.min(detail.leafRows, plant.leafRows)).clone()
    blade.setAttribute('leafId', this.leafId)
    blade.setAttribute('leafSeason', this.leafSeason)
    blade.setAttribute('leafTone', this.leafTone)

    this.branches = instanced('branches', cylinder, segments)
    this.leaves = instanced('leaves', blade, leaves)
    const species = plant.key.split(':')[0] as SpeciesId
    this.summer = seasonLook(species)
    const flower = FLOWERS[species]
    this.flowers = flower && instanced('flowers', getFlowerGeometry(species, 0), flower.count)
    if (this.flowers) this.flowers.material = new THREE.MeshStandardMaterial({ name: 'flower', vertexColors: true, side: THREE.DoubleSide, ...FLOWER_PBR })
    this.held = new Int16Array(plant.clusters.count).fill(HIDDEN)
  }

  /**
   * Bring the draw buffers up to date with the plant's pose and this view. `world` is the
   * plant's matrix (a uniform scale, a turn and the sway), `season` how it looks at this time
   * of the year. Returns whether anything was rewritten.
   */
  update(view: PlantView, world: THREE.Matrix4, lod: PlantLodConfig, season: SeasonLook = this.summer): boolean {
    const { plant, held } = this
    const bounds = plant.clusterBounds
    // everything is tested in plant units: planes and eye come to the plant, not its boxes to the world
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(view.viewProjection, world), view.coordinateSystem, view.reversedDepth)
    matrix.copy(world).invert()
    eye.copy(view.eye).applyMatrix4(matrix)
    sun.copy(view.sun).transformDirection(matrix)

    let stale = this.heldVersion !== plant.version || this.heldLod !== lod || this.heldSeason !== season.key
    for (let c = 0; c < plant.clusters.count; c++) {
      const o = c * 6
      box.min.set(bounds[o], bounds[o + 1], bounds[o + 2])
      box.max.set(bounds[o + 3], bounds[o + 4], bounds[o + 5])
      const units = box.distanceToPoint(eye) / view.pixels // scale cancels: both are in plant units
      const seen = frustum.intersectsBox(box) || frustum.intersectsBox(groundShadow(box, sun))
      const level = seen ? lodLevel(units, held[c] === HIDDEN ? NaN : held[c]) : HIDDEN
      if (level !== held[c]) {
        held[c] = level
        stale = true
      }
    }
    if (!stale) return false
    this.heldVersion = plant.version
    this.heldLod = lod
    this.heldSeason = season.key
    this.fill(lod, season)
    return true
  }

  private fill(lod: PlantLodConfig, season: SeasonLook): void {
    const { plant, held } = this
    const { count, segmentStart, leafStart } = plant.clusters
    const from = plant.branchMatrices.array as Float32Array
    const to = this.branches.instanceMatrix.array as Float32Array
    const taper = this.taper.array as Float32Array
    const girth = this.girth.array as Float32Array
    const leafFrom = plant.leafMatrices.array as Float32Array
    const leafTo = this.leaves.instanceMatrix.array as Float32Array
    const leafId = this.leafId.array as Float32Array
    const pigment = this.leafSeason.array as Float32Array
    const tone = this.leafTone.array as Float32Array
    const draws = plant.leafDraws
    const summer = isSummer(season)
    // a plant this small costs nothing to draw in full, and without its one thin stem it would fall apart
    const whole = plant.segmentCount <= CLUSTER_SEGMENTS

    let n = 0
    let m = 0
    for (let c = 0; c < count; c++) {
      if (held[c] === HIDDEN) continue
      const units = levelUnits(held[c])

      const thinnest = whole ? 1e-6 : Math.max(1e-6, (lod.twigPx * units) / plant.twigRadius)
      for (let i = segmentStart[c]; i < segmentStart[c + 1]; i++) {
        const g = plant.girths[i]
        if (g < thinnest) continue
        copyMatrix(from, i, to, n)
        taper[n] = plant.tapers[i]
        girth[n] = g
        n++
      }

      const fold = whole ? 1 : leafFold(plant.leafLength / units, lod)
      const grow = Math.sqrt(fold)
      for (let j = leafStart[c]; j < leafStart[c + 1]; j++) {
        if ((plant.leafRanks[j] & (fold - 1)) !== 0) continue
        if (leafFrom[j * 16 + 4] === 0 && leafFrom[j * 16 + 5] === 0 && leafFrom[j * 16 + 6] === 0) continue // not unfolded yet
        const d = j * LEAF_DRAWS
        if (summer) {
          copyMatrix(leafFrom, j, leafTo, m)
          pigment[m * 4 + 3] = 0
        } else if (!this.seasonalLeaf(j, m, season)) continue
        tone[m] = 0.88 + 0.24 * draws[d + 2]
        if (fold > 1) for (let k = m * 16; k < m * 16 + 11; k++) leafTo[k] *= grow
        leafId[m] = j
        m++
      }
    }

    show(this.branches, n)
    upload(this.taper, n)
    upload(this.girth, n)
    show(this.leaves, m)
    upload(this.leafId, m)
    upload(this.leafSeason, m)
    upload(this.leafTone, m)

    const { flowers } = this
    if (!flowers) return
    if (season.bloom !== null) flowers.geometry = getFlowerGeometry(season.species, flowerStep(season.bloom))
    show(flowers, writeFlowers(plant, season, flowers.instanceMatrix.array as Float32Array, plant.light))
  }

  /** Leaf `j` of the plant as it is this season, written as instance `m`. False: it is not there. */
  private seasonalLeaf(j: number, m: number, season: SeasonLook): boolean {
    const { plant } = this
    const from = plant.leafMatrices.array as Float32Array
    const to = this.leaves.instanceMatrix.array as Float32Array
    const d = j * LEAF_DRAWS
    const order = plant.leafDraws[d]
    if (hasFallen(order, season.shed)) return false
    const unfold = leafUnfold(order, season.leaf)
    if (unfold < 0.02) return false
    const turn = leafTurn(order, season.senescence)
    writeSeasonalLeaf(to, m * 16, from, j * 16, season, turn, unfold, plant.light)
    writeLeafPigment(this.leafSeason.array as Float32Array, m * 4, season, turn, unfold, plant.leafDraws[d + 1], plant.leafDraws[d + 2])
    return true
  }

  dispose(): void {
    for (const mesh of [this.branches, this.leaves]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    if (this.flowers) {
      ;(this.flowers.material as THREE.Material).dispose() // its geometry is shared
      this.flowers.dispose()
    }
  }
}

/**
 * Copy one leaf's matrix from `from` to `to` as the season has it: smaller while it unfolds,
 * shrunken and hanging once it has withered. Shared with the GLB export.
 */
export function writeSeasonalLeaf(
  to: Float32Array,
  o: number,
  from: ArrayLike<number>,
  i: number,
  season: SeasonLook,
  turn: number,
  unfold: number,
  light: readonly [number, number, number],
): void {
  const hang = season.palette.droop * Math.max(0, turn - 0.4) * 1.6
  if (hang > 0) {
    const size = Math.hypot(from[i + 4], from[i + 5], from[i + 6]) || 1
    // rolled back to the light about its new heading
    writeLeafMatrix(
      to,
      o,
      from[i + 12],
      from[i + 13],
      from[i + 14],
      from[i + 4] / size,
      from[i + 5] / size - 2 * hang,
      from[i + 6] / size,
      size * unfold * (1 - 0.3 * hang),
      light[0],
      light[1],
      light[2],
    )
    return
  }
  for (let k = 0; k < 16; k++) to[o + k] = from[i + k]
  if (unfold < 1) for (let k = 0; k < 11; k++) to[o + k] *= unfold
}

/** Where the light throws `b` on the ground (y = 0), as a box. Overwrites `b`. */
function groundShadow(b: THREE.Box3, light: THREE.Vector3): THREE.Box3 {
  const kx = light.x / light.y
  const kz = light.z / light.y
  const lo = Math.max(0, b.min.y)
  const hi = Math.max(0, b.max.y)
  b.min.x -= Math.max(kx * lo, kx * hi)
  b.max.x -= Math.min(kx * lo, kx * hi)
  b.min.z -= Math.max(kz * lo, kz * hi)
  b.max.z -= Math.min(kz * lo, kz * hi)
  b.min.y = b.max.y = 0
  return b
}

function copyMatrix(from: Float32Array, i: number, to: Float32Array, n: number): void {
  let a = i * 16
  let b = n * 16
  const end = a + 16
  while (a < end) to[b++] = from[a++]
}

function instanced(name: string, geometry: THREE.BufferGeometry, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, undefined, capacity)
  mesh.name = name
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
  mesh.frustumCulled = false // culled by cluster, above
  mesh.castShadow = true
  mesh.count = 0
  mesh.visible = false
  return mesh
}

/** Draw the first `n` instances. An empty mesh is hidden: the node renderer cannot compile a zero-count one (`useHideWhileEmpty`). */
function show(mesh: THREE.InstancedMesh, n: number): void {
  mesh.count = n
  mesh.visible = n > 0
  upload(mesh.instanceMatrix, n)
}

function upload(attribute: THREE.InstancedBufferAttribute, n: number): void {
  if (n === 0) return
  attribute.clearUpdateRanges()
  attribute.addUpdateRange(0, n * attribute.itemSize)
  attribute.needsUpdate = true
}

