import * as THREE from 'three'
import { hash01 } from '../../../../simulation/LSystem'
import type { SoilProfileId } from '../../../../simulation/SoilField'
import type { LodTier } from '../../../../rendering/lod/adaptiveLod'
import type { Sheet } from './groundShape'
import { TEXTURE_METRES, TEXTURE_SIZE, paintSoil } from './soilTexture'
import { patches, sproutShare, type Kind, type Sprout } from './tufts'

const painted = new Map<SoilProfileId, { map: THREE.DataTexture; normalMap: THREE.DataTexture }>()

/** The textures of a soil; painted once, they live for the page. */
export function soilTextures(profile: SoilProfileId) {
  let maps = painted.get(profile)
  if (!maps) {
    const { color, normal } = paintSoil(profile)
    const texture = (data: Uint8Array<ArrayBuffer>) => {
      const t = new THREE.DataTexture(data, TEXTURE_SIZE, TEXTURE_SIZE)
      t.wrapS = t.wrapT = THREE.RepeatWrapping
      t.repeat.setScalar(1 / TEXTURE_METRES)
      t.magFilter = THREE.LinearFilter
      t.minFilter = THREE.LinearMipmapLinearFilter
      t.generateMipmaps = true
      t.anisotropy = 8 // the ground is always seen at a slant; three lowers it to what the device has
      t.needsUpdate = true
      return t
    }
    maps = { map: texture(color), normalMap: texture(normal) }
    maps.map.colorSpace = THREE.SRGBColorSpace
    painted.set(profile, maps)
  }
  return maps
}

export function sheetGeometry(sheet: Sheet): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(sheet.positions, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(sheet.normals, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(sheet.uvs, 2))
  // its own copy: the sheet keeps the dry colours
  g.setAttribute('color', new THREE.BufferAttribute(sheet.colors.slice(), 4))
  g.setIndex(new THREE.BufferAttribute(sheet.indices, 1))
  return g
}

/** Height of a tuft of size 1, metres. */
const TUFT = 0.15
const BLADES = 7

/** A tuft of a few bent blades, each two-sided by having its triangles twice: its normals point up either way, so it is lit like the ground. */
function tuftGeometry(): THREE.BufferGeometry {
  const positions: number[] = []
  const colors: number[] = []
  const index: number[] = []
  for (let b = 0; b < BLADES; b++) {
    const draw = (k: number) => hash01(b * 8 + k)
    const turn = ((b + draw(0)) / BLADES) * Math.PI * 2
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    const tall = TUFT * (0.55 + 0.45 * draw(1))
    const lean = tall * (0.25 + 0.6 * draw(2))
    const from = 0.02 * draw(3)
    const width = 0.0045 + 0.0025 * draw(4)
    const v = positions.length / 3
    // [out along the blade, up, half width, shade]
    for (const [out, up, half, shade] of [
      [from, 0, width, 0.35],
      [from + lean * 0.3, tall * 0.6, width * 0.8, 0.8],
    ]) {
      for (const side of [-1, 1]) {
        positions.push(cos * out - sin * half * side, up, sin * out + cos * half * side)
        colors.push(shade, shade, shade)
      }
    }
    positions.push(cos * (from + lean), tall, sin * (from + lean))
    colors.push(1, 1, 1)
    for (const [i, j, k] of [[0, 1, 2], [2, 1, 3], [2, 3, 4]]) index.push(v + i, v + j, v + k, v + i, v + k, v + j)
  }
  return upward(positions, colors, index)
}

/** A low cushion, darker at its foot. */
function mossGeometry(): THREE.BufferGeometry {
  const dome = new THREE.SphereGeometry(1, 9, 4, 0, Math.PI * 2, 0, Math.PI / 2)
  const p = dome.attributes['position']
  const colors: number[] = []
  for (let i = 0; i < p.count; i++) {
    const lump = 0.85 + 0.3 * hash01((i % 10) % 9 + 50 * Math.floor(i / 10))
    p.setXYZ(i, p.getX(i) * lump, p.getY(i) * 0.3, p.getZ(i) * lump)
    const shade = 0.45 + 0.55 * (p.getY(i) / 0.3)
    colors.push(shade, shade, shade)
  }
  dome.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  dome.computeVertexNormals()
  return dome
}

function upward(positions: number[], colors: number[], index: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  g.setIndex(index)
  return g
}

/** Young to old, or sunny to shaded: a sprout's own shade lies between. sRGB. */
const SHADES: Record<Kind, [string, string]> = { grass: ['#4f7a2c', '#8aa647'], moss: ['#2c4220', '#536f2f'] }

/** All the grass or moss of a view: an instanced mesh per square of ground, culled by the camera and thinned by the LOD ladder. */
export class SproutLayer {
  readonly group = new THREE.Group()
  /** Multiplies every shade: the season's. */
  readonly tint: THREE.Color
  private readonly geometry: THREE.BufferGeometry
  private readonly material: THREE.MeshStandardMaterial
  private readonly meshes: THREE.InstancedMesh[] = []
  private readonly centre = new THREE.Vector3()

  constructor(kind: Kind, sprouts: readonly Sprout[]) {
    this.geometry = kind === 'grass' ? tuftGeometry() : mossGeometry()
    this.material = new THREE.MeshStandardMaterial({ name: kind, vertexColors: true, roughness: 0.9, metalness: 0 })
    this.tint = this.material.color
    const [young, old] = SHADES[kind].map((c) => new THREE.Color(c))
    const matrix = new THREE.Matrix4()
    const up = new THREE.Vector3(0, 1, 0)
    const turn = new THREE.Quaternion()
    const at = new THREE.Vector3()
    const size = new THREE.Vector3()
    const color = new THREE.Color()
    for (const patch of kind === 'grass' ? patches(sprouts) : sprouts.length > 0 ? [sprouts] : []) {
      const mesh = new THREE.InstancedMesh(this.geometry, this.material, patch.length)
      patch.forEach((s, i) => {
        size.setScalar(kind === 'grass' ? s.size : s.size * 0.09)
        mesh.setMatrixAt(i, matrix.compose(at.set(s.x, s.y, s.z), turn.setFromAxisAngle(up, s.turn), size))
        mesh.setColorAt(i, color.lerpColors(young, old, s.tone))
      })
      mesh.computeBoundingSphere()
      mesh.receiveShadow = true
      mesh.name = kind
      this.meshes.push(mesh)
      this.group.add(mesh)
    }
  }

  /** Draw as many as this camera can make out. `pixels` is the height of a metre, one metre away. */
  update(tier: LodTier, camera: THREE.Vector3, pixels: number): void {
    for (const mesh of this.meshes) {
      const sphere = mesh.boundingSphere!
      const away = Math.max(0.5, this.centre.copy(sphere.center).distanceTo(camera) - 0.6 * sphere.radius)
      mesh.count = Math.ceil(mesh.instanceMatrix.count * sproutShare(tier, (TUFT * pixels) / away))
      mesh.visible = mesh.count > 0
    }
  }

  dispose(): void {
    for (const mesh of this.meshes) mesh.dispose()
    this.geometry.dispose()
    this.material.dispose()
  }
}
