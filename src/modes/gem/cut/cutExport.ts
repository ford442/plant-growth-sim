import * as THREE from 'three'
import { GEMSTONE_PRESETS } from '../../../simulation/GemstonePresets'
import { CUT_DESIGNS } from '../../../simulation/lapidary/cuts'
import { pleochroicColor } from '../../../simulation/lapidary/grade'
import type { CutStone } from '../../../stores/lapidaryStore'
import { disposeExportScene, downloadBuffer, exportSceneGLB } from '../../../components/glb'
import { cutGeometry } from './cutGeometry'

const IDENTITY = [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as [[number, number, number], [number, number, number], [number, number, number]]
const MM = 1e-3

/**
 * The finished stone on its own, table up (+Y), at its true size in metres. Its optics are the
 * standard glTF ones (transmission, index, volume absorption, dispersion), in the colour seen
 * through its table; the traced look, the inclusions and a star are the viewer's and are not in
 * the file. Like the plant export, it is built from the simulation, not from the scene on screen.
 */
export function buildCutExportScene(stone: CutStone): THREE.Group {
  const { fit, grade, design, cut, gemstone } = stone
  const a = grade.appearance
  const color = new THREE.Color(pleochroicColor(a, 90 - fit.tableToC))
  const geometry = cutGeometry(design, IDENTITY)
  geometry.scale(fit.scale * MM, fit.scale * MM, fit.scale * MM)
  const material = new THREE.MeshPhysicalMaterial({
    name: gemstone,
    color: '#ffffff',
    roughness: a.roughness,
    metalness: 0,
    transmission: 1,
    ior: a.ior,
    dispersion: a.dispersion,
    thickness: grade.depth * MM,
    attenuationColor: color,
    attenuationDistance: a.attenuationMm * MM,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = `${GEMSTONE_PRESETS[gemstone].name} ${CUT_DESIGNS[cut].name}`
  const root = new THREE.Group()
  root.name = 'cut-stone'
  root.add(mesh)
  return root
}

export async function exportCutGLB(stone: CutStone): Promise<ArrayBuffer> {
  const scene = buildCutExportScene(stone)
  try {
    return await exportSceneGLB(scene)
  } finally {
    disposeExportScene(scene)
    scene.traverse((o) => (o as THREE.Mesh).geometry?.dispose())
  }
}

export async function downloadCutGLB(stone: CutStone): Promise<void> {
  downloadBuffer(await exportCutGLB(stone), `${stone.gemstone}-${stone.cut}-${stone.grade.carats.toFixed(2)}ct.glb`)
}
