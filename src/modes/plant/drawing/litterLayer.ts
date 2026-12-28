import * as THREE from 'three'
import type { SeasonLook } from './leafAppearance'
import { FALL_CAPACITY, LeafFall, type Air } from './leafFall'
import { getLeafGeometry, type MorphedPlant } from './MorphedPlant'
import { LEAF_PBR } from './plantColors'
import { plantSun } from './plantSun'

/** Rows of the blade a fallen leaf is drawn with. */
const LITTER_ROWS = 3

/** One plant's falling and fallen leaves on screen: the pure model and the mesh it fills. */
export class LitterLayer {
  readonly mesh: THREE.InstancedMesh
  private readonly model = new LeafFall()

  constructor(plant: MorphedPlant) {
    const colors = new THREE.InstancedBufferAttribute(this.model.colors, 3).setUsage(THREE.DynamicDrawUsage)
    const material = new THREE.MeshStandardMaterial({ name: 'litter', side: THREE.DoubleSide, ...LEAF_PBR })
    this.mesh = new THREE.InstancedMesh(getLeafGeometry(plant.leaf, LITTER_ROWS), material, FALL_CAPACITY)
    this.mesh.name = 'litter'
    this.mesh.instanceMatrix = new THREE.InstancedBufferAttribute(this.model.matrices, 16).setUsage(THREE.DynamicDrawUsage)
    this.mesh.instanceColor = colors
    this.mesh.frustumCulled = false
    this.mesh.castShadow = true
    this.mesh.receiveShadow = true
    this.mesh.visible = false
    this.mesh.count = 0
  }

  /** `world` is the plant's matrix, `day` the climate's, `dt` real seconds (0 while paused). */
  update(dt: number, day: number, plant: MorphedPlant, world: THREE.Matrix4, look: SeasonLook, air: Air): void {
    const source = { leafCount: plant.leafCount, matrices: plant.leafMatrices.array, draws: plant.leafDraws, world: world.elements }
    if (!this.model.update(dt, day, source, look, air)) return
    const { mesh, model } = this
    mesh.count = model.count
    mesh.visible = model.count > 0
    mesh.instanceMatrix.needsUpdate = true
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  dispose(): void {
    ;(this.mesh.material as THREE.Material).dispose() // the blade is shared
    this.mesh.dispose()
  }
}

/** The way the wind blows a leaf: away from the light, which is as good as any. */
export function airNow(wind: number): Air {
  const [x, , z] = plantSun.current.direction
  const l = Math.hypot(x, z) || 1
  return { wind, windX: -x / l, windZ: -z / l }
}
