import * as THREE from 'three'
import { SUN_DIRECTION } from './leafMatrix'
import { getBranchGeometry, getLeafGeometry, type MorphedPlant } from './MorphedPlant'
import { leafFold, levelUnits, lodLevel, type PlantLodConfig } from './plantLod'

/**
 * What the camera of this frame means for a plant, shared by every plant in the view. Fill
 * it once a frame with {@link readView}.
 */
export interface PlantView {
  eye: THREE.Vector3
  viewProjection: THREE.Matrix4
  coordinateSystem: THREE.CoordinateSystem
  /** Pixels a length of 1 covers at distance 1, straight ahead. */
  pixels: number
}

export const createView = (): PlantView => ({
  eye: new THREE.Vector3(),
  viewProjection: new THREE.Matrix4(),
  coordinateSystem: THREE.WebGLCoordinateSystem,
  pixels: 1,
})

/** Read the camera into `view`. `height` is the viewport's height in CSS pixels. */
export function readView(view: PlantView, camera: THREE.PerspectiveCamera, height: number): void {
  // the controls and rigs moved it this frame; three only refreshes these when it renders
  camera.updateMatrixWorld()
  view.eye.setFromMatrixPosition(camera.matrixWorld)
  view.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  view.coordinateSystem = camera.coordinateSystem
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
 */
export class PlantLayers {
  readonly plant: MorphedPlant
  readonly branches: THREE.InstancedMesh
  readonly leaves: THREE.InstancedMesh

  private readonly taper: THREE.InstancedBufferAttribute
  private readonly girth: THREE.InstancedBufferAttribute
  private readonly leafId: THREE.InstancedBufferAttribute
  /** LOD level per cluster, `HIDDEN` when culled: what the draw buffers were filled for. */
  private readonly held: Int16Array
  private heldVersion = -1
  private heldLod: PlantLodConfig | null = null

  constructor(plant: MorphedPlant, detail: PlantDetail) {
    this.plant = plant
    const segments = Math.max(1, plant.segmentCount)
    const leaves = Math.max(1, plant.leafCount)
    const dynamic = (size: number) => new THREE.InstancedBufferAttribute(new Float32Array(size), 1).setUsage(THREE.DynamicDrawUsage)
    this.taper = dynamic(segments)
    this.girth = dynamic(segments)
    this.leafId = dynamic(leaves)

    // clones: the per-instance attributes belong to this plant, and disposing one plant's geometry must not touch another's
    const sides = Math.min(detail.branchSides, plant.branchSides)
    const cylinder = getBranchGeometry({ radialSegments: sides, capped: sides >= CAPPED_SIDES }).clone()
    cylinder.setAttribute('taper', this.taper)
    cylinder.setAttribute('girth', this.girth)
    const blade = getLeafGeometry(plant.leaf, Math.min(detail.leafRows, plant.leafRows)).clone()
    blade.setAttribute('leafId', this.leafId)

    this.branches = instanced('branches', cylinder, segments)
    this.leaves = instanced('leaves', blade, leaves)
    this.held = new Int16Array(plant.clusters.count).fill(HIDDEN)
  }

  /**
   * Bring the draw buffers up to date with the plant's pose and this view. `world` is the
   * plant's matrix (a uniform scale, a turn and the sway). Returns whether anything was rewritten.
   */
  update(view: PlantView, world: THREE.Matrix4, lod: PlantLodConfig): boolean {
    const { plant, held } = this
    const bounds = plant.clusterBounds
    // everything is tested in plant units: planes and eye come to the plant, not its boxes to the world
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(view.viewProjection, world), view.coordinateSystem)
    matrix.copy(world).invert()
    eye.copy(view.eye).applyMatrix4(matrix)
    sun.set(SUN_DIRECTION[0], SUN_DIRECTION[1], SUN_DIRECTION[2]).transformDirection(matrix)

    let stale = this.heldVersion !== plant.version || this.heldLod !== lod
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
    this.fill(lod)
    return true
  }

  private fill(lod: PlantLodConfig): void {
    const { plant, held } = this
    const { count, segmentStart, leafStart } = plant.clusters
    const from = plant.branchMatrices.array as Float32Array
    const to = this.branches.instanceMatrix.array as Float32Array
    const taper = this.taper.array as Float32Array
    const girth = this.girth.array as Float32Array
    const leafFrom = plant.leafMatrices.array as Float32Array
    const leafTo = this.leaves.instanceMatrix.array as Float32Array
    const leafId = this.leafId.array as Float32Array

    let n = 0
    let m = 0
    for (let c = 0; c < count; c++) {
      if (held[c] === HIDDEN) continue
      const units = levelUnits(held[c])

      const thinnest = Math.max(1e-6, (lod.twigPx * units) / plant.twigRadius)
      for (let i = segmentStart[c]; i < segmentStart[c + 1]; i++) {
        const g = plant.girths[i]
        if (g < thinnest) continue
        copyMatrix(from, i, to, n)
        taper[n] = plant.tapers[i]
        girth[n] = g
        n++
      }

      const fold = leafFold(plant.leafLength / units, lod)
      const grow = Math.sqrt(fold)
      for (let j = leafStart[c]; j < leafStart[c + 1]; j++) {
        if ((plant.leafRanks[j] & (fold - 1)) !== 0) continue
        if (leafFrom[j * 16 + 4] === 0 && leafFrom[j * 16 + 5] === 0 && leafFrom[j * 16 + 6] === 0) continue // not unfolded yet
        copyMatrix(leafFrom, j, leafTo, m)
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
  }

  dispose(): void {
    for (const mesh of [this.branches, this.leaves]) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
  }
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

