import * as THREE from 'three'
import { skyColor, type SkyLight } from '../../../rendering'

/** The sky of either renderer: a mesh to put round the camera, and `update` for the light of the moment. */
export interface Sky {
  readonly mesh: THREE.Mesh
  update(light: SkyLight): void
  dispose(): void
}

/** Inside the far plane of every plant view (`SCALE_CAMERA`). */
export const SKY_RADIUS = 90

/** Drawn behind everything, whatever the depth buffer holds. */
export function setUpSky(mesh: THREE.Mesh): void {
  mesh.name = 'sky'
  mesh.renderOrder = -1000
  mesh.frustumCulled = false
}

/** Classic renderer: the gradient is evaluated per vertex. The node one is `tsl/skyNodeMaterial.ts`. */
export function createSky(): Sky {
  const geometry = new THREE.SphereGeometry(SKY_RADIUS, 48, 32)
  const position = geometry.attributes['position']
  const colors = new Float32Array(position.count * 3)
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage))
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false, depthTest: false, toneMapped: false })
  const mesh = new THREE.Mesh(geometry, material)
  setUpSky(mesh)
  const c = new THREE.Color()
  const srgb = [0, 0, 0]
  return {
    mesh,
    update(light) {
      for (let i = 0; i < position.count; i++) {
        skyColor(light, position.getX(i) / SKY_RADIUS, position.getY(i) / SKY_RADIUS, position.getZ(i) / SKY_RADIUS, srgb)
        c.setRGB(srgb[0], srgb[1], srgb[2], THREE.SRGBColorSpace).toArray(colors, i * 3)
      }
      geometry.attributes['color'].needsUpdate = true
    },
    dispose() {
      geometry.dispose()
      material.dispose()
    },
  }
}
