import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { polyhedronVolume, type Vec3 } from '../../../simulation/CrystalHabit'
import type { GemstoneId } from '../../../simulation/GemstonePresets'
import { CUT_DESIGNS, CUT_IDS, cutPolyhedron, type CutId } from '../../../simulation/lapidary/cuts'
import { cornersOf, orientationMatrix } from '../../../simulation/lapidary/fit'
import { useGemStore } from '../../../stores/gemStore'
import { useLapidaryStore } from '../../../stores/lapidaryStore'
import { useTimeStore } from '../../../stores/timeStore'
import { installFileReader } from '../../../testing/fileReader'
import { exportCutGLB } from './cutExport'
import { cutEdges, cutGeometry } from './cutGeometry'
import { quaternionOf, stonePose, type PoseInputs, type StonePose } from './pose'
import { TracedGemMaterial, patchShader } from './tracedMaterial'
import { zoneProfile } from '../../../simulation/lapidary/zoning'
import { GEMSTONE_PRESETS } from '../../../simulation/GemstonePresets'

const TURNED = orientationMatrix({ tilt: 63, azimuth: 200, spin: 15 })
const design = (id: CutId) => cutPolyhedron(id, CUT_DESIGNS[id].defaults)

function volume(g: THREE.BufferGeometry): number {
  const p = g.getAttribute('position')
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  let v = 0
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i)
    b.fromBufferAttribute(p, i + 1)
    c.fromBufferAttribute(p, i + 2)
    v += a.dot(b.cross(c)) / 6
  }
  return v
}

function grown(gemstone: GemstoneId, cut: CutId) {
  useTimeStore.getState().play()
  useTimeStore.getState().setSpeed(3)
  useGemStore.getState().setGemstone(gemstone)
  for (let i = 0; i < 60; i++) useGemStore.getState().tick(0.1)
  useLapidaryStore.getState().setCut(cut)
  return useLapidaryStore.getState().stone!
}

beforeAll(installFileReader)
beforeEach(() => useLapidaryStore.setState(useLapidaryStore.getInitialState(), true))

describe('the stone’s mesh', () => {
  it.each(CUT_IDS)('%s: every triangle faces outwards, so the signed volume is the stone’s', (id) => {
    const p = design(id)
    expect(volume(cutGeometry(p, TURNED))).toBeCloseTo(polyhedronVolume(p), 4)
  })

  it('facets are flat, domes are smooth', () => {
    const normals = (id: CutId) => {
      const g = cutGeometry(design(id), TURNED)
      const n = g.getAttribute('normal')
      let bent = 0
      for (let i = 0; i < n.count; i += 3) if (n.getX(i) !== n.getX(i + 1) || n.getY(i) !== n.getY(i + 2)) bent++
      for (let i = 0; i < n.count; i++) expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1, 5)
      return bent / (n.count / 3)
    }
    expect(normals('roundBrilliant')).toBe(0)
    expect(normals('cabochon')).toBeGreaterThan(0.5)
  })

  it('draws each facet edge once and none across a dome', () => {
    // Euler: V − E + F = 2
    const p = design('roundBrilliant')
    expect(cutEdges(p, TURNED).length / 6).toBe(cornersOf(p).length + p.faces.length - 2)
    const dome = design('cabochon')
    expect(cutEdges(dome, TURNED).length / 6).toBeLessThan(dome.faces.reduce((n, f) => n + f.verts.length, 0) / 4)
  })
})

describe('stonePose', () => {
  const inputs: PoseInputs = { rotation: TURNED, place: [1, 2, -0.5], middle: -0.2, yaw: 0.7, finished: 0, roughScale: 0.4, stoneScale: 1.1 }
  const pose = (over: Partial<PoseInputs>): StonePose =>
    stonePose({ ...inputs, ...over }, { crystal: new THREE.Quaternion(), offset: new THREE.Vector3(), scale: 1 })
  const tableNormal = (p: StonePose) => new THREE.Vector3(0, 1, 0).applyQuaternion(p.crystal.clone().multiply(quaternionOf(TURNED)))

  it('in the rough the crystal stands upright and the stone is where it was fitted', () => {
    const p = pose({})
    expect(new THREE.Vector3(0, 1, 0).applyQuaternion(p.crystal).y).toBeCloseTo(1, 9)
    expect(p.offset.length()).toBeCloseTo(0.4 * Math.hypot(1, 2, 0.5), 9)
    expect(p.offset.y).toBeCloseTo(0.8, 9)
    expect(p.scale).toBeCloseTo(0.4, 9)
  })

  it('finished, the table faces up and towards the viewer whatever the turntable does', () => {
    for (const yaw of [0, 1, 4]) {
      const n = tableNormal(pose({ finished: 1, yaw }))
      expect(n.x).toBeCloseTo(0, 9)
      expect(n.y).toBeGreaterThan(0.6)
      expect(n.z).toBeGreaterThan(0.5)
    }
    // and it turns about its own middle, which stays put
    expect(pose({ finished: 1 }).offset.length()).toBeCloseTo(0.2 * 1.1, 9)
  })
})

describe('the traced material', () => {
  it('every patch still finds its place in drei’s shader', () => {
    const traced = new TracedGemMaterial()
    expect(traced.material.fragmentShader).toContain('gemStretch(rayOrigin')
    for (const chunk of ['logdepthbuf_pars_vertex', 'logdepthbuf_vertex']) expect(traced.material.vertexShader).toContain(chunk)
    for (const chunk of ['logdepthbuf_pars_fragment', 'logdepthbuf_fragment']) expect(traced.material.fragmentShader).toContain(chunk)
    traced.dispose()
  })

  it('includes only shader chunks that three still has', () => {
    const traced = new TracedGemMaterial()
    const included = `${traced.material.vertexShader}\n${traced.material.fragmentShader}`.matchAll(/^[ \t]*#include +<([\w\d./]+)>/gm)
    const missing = [...included].map(([, chunk]) => chunk).filter((chunk) => !(chunk in THREE.ShaderChunk))
    expect(missing).toEqual([])
    traced.dispose()
  })

  it('a patch without its anchor is an error, not a silent no-op', () => {
    expect(() => patchShader('void main() {}', [['float gone(', '']])).toThrow(/expected exactly one/)
  })

  it('takes a fitted stone', () => {
    const { rough, fit, grade, design: poly } = grown('emerald', 'emerald')
    const traced = new TracedGemMaterial()
    traced.setGeometry(cutGeometry(poly, fit.rotation))
    const crystal = useGemStore.getState().crystal
    traced.setStone(GEMSTONE_PRESETS.emerald, fit, rough, zoneProfile(GEMSTONE_PRESETS.emerald, crystal, grade.appearance, grade.zones), grade.appearance)
    expect(traced.material.uniforms['roughFaceCount'].value).toBe(rough.faces.length)
    expect(rough.faces.length).toBeLessThan(40) // the shader's limit
    expect(traced.material.uniforms['stoneScale'].value).toBe(fit.scale)
    traced.dispose()
  })
})

describe('the cut stone as GLB', () => {
  it.each<[GemstoneId, CutId]>([['diamond', 'roundBrilliant'], ['ruby', 'cabochon']])('%s %s round-trips at its true size, table up, with its optics', async (gem, cut) => {
    const stone = grown(gem, cut)
    const gltf = await new GLTFLoader().parseAsync(await exportCutGLB(stone), '')
    const meshes: THREE.Mesh[] = []
    gltf.scene.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o as THREE.Mesh))
    expect(meshes).toHaveLength(1)
    gltf.scene.updateMatrixWorld(true)
    const size = new THREE.Box3().setFromObject(meshes[0]).getSize(new THREE.Vector3()).multiplyScalar(1000)
    const { grade } = stone
    expect(size.x).toBeCloseTo(grade.length, 1)
    expect(size.y).toBeCloseTo(grade.depth, 3)
    expect(size.z).toBeCloseTo(grade.width, 1)

    const m = meshes[0].material as THREE.MeshPhysicalMaterial
    expect(m.transmission).toBe(1)
    expect(m.ior).toBeCloseTo(grade.appearance.ior, 5)
    expect(m.dispersion).toBeCloseTo(grade.appearance.dispersion, 5)
    expect(m.attenuationDistance).toBeCloseTo(grade.appearance.attenuationMm / 1000, 6)
    expect(gltf.animations).toHaveLength(0)

    // the table (or the top of the dome) is the highest thing in the file
    const n = meshes[0].geometry.getAttribute('normal')
    const p = meshes[0].geometry.getAttribute('position')
    let top: Vec3 = [0, -Infinity, 0]
    let up = 0
    for (let i = 0; i < p.count; i++) {
      if (p.getY(i) > top[1] + 1e-9) {
        top = [p.getX(i), p.getY(i), p.getZ(i)]
        up = n.getY(i)
      }
    }
    expect(up).toBeGreaterThan(0.95)
  })
})
