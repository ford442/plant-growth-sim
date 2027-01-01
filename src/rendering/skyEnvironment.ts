import * as THREE from 'three'
import { skyDistance, skyRadiance, type SkyLight } from './sky'

/** Side of a face of the baked cube map, texels. Leaves and bark are too rough to show more. */
const SIZE = 64

/** What either renderer's `PMREMGenerator` can do (the node one is in `three/webgpu`, so its caller brings it). */
export interface EnvironmentFilter {
  fromScene(scene: THREE.Scene, sigma: number, near: number, far: number, options: { size: number }): { texture: THREE.Texture; dispose: () => void }
  dispose(): void
}

/** The image-based light of the simulated sky, baked when it has changed enough to matter. */
export class SkyEnvironment {
  /** The baked map: null before the first bake. */
  texture: THREE.Texture | null = null
  /** How often it has been baked (for the tests: never while nothing moves). */
  bakes = 0
  private light: SkyLight | null = null
  private map: { texture: THREE.Texture; dispose: () => void } | null = null
  private readonly scene = new THREE.Scene()
  private readonly geometry = new THREE.SphereGeometry(1, 48, 24)
  private readonly material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false })
  private readonly colors: THREE.BufferAttribute

  constructor(private readonly filter: EnvironmentFilter) {
    this.colors = new THREE.BufferAttribute(new Float32Array(this.geometry.attributes['position'].array.length), 3)
    this.geometry.setAttribute('color', this.colors)
    this.scene.add(new THREE.Mesh(this.geometry, this.material))
  }

  /**
   * Bring the map up to `light` if it has moved by more than `threshold` (`skyDistance`) since the
   * last bake. Give it the light the sky is on its way to rather than a step of its easing: a jump
   * in the calendar is then one bake, and the same one every time.
   */
  follow(light: SkyLight, threshold: number): void {
    if (light === this.light || (this.light && skyDistance(this.light, light) <= threshold)) return
    this.light = light
    this.bakes++
    skyRadiance(light, this.geometry.attributes['position'].array, this.colors.array as Float32Array)
    this.colors.needsUpdate = true
    const old = this.map
    this.map = this.filter.fromScene(this.scene, 0, 0.1, 10, { size: SIZE })
    this.texture = this.map.texture
    this.texture.name = 'sky'
    old?.dispose()
  }

  dispose(): void {
    this.map?.dispose()
    this.filter.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
