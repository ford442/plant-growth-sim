import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DEFAULT_MAX_SEGMENTS, SPECIES_LSYSTEMS } from '../simulation/LSystem'
import {
  LEAF_STRIDE,
  MAX_ITERATIONS,
  createMorphBuilder,
  morphFactor,
  sampleLeaves,
  sampleThickness,
  stageOf,
} from '../simulation/LSystemMorph'
import { focusSeed } from '../simulation/plot'
import type { SpeciesId } from '../simulation/species'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { getMorphedPlant } from './plant/MorphedPlant'
import { displayHeight, heroScale } from './plant/heroScale'
import { DRY_LEAF, DRY_STEM, plantColors, woodiness } from './plant/plantColors'
import {
  MIN_INSTANCE_EXTENT,
  buildHeroExportScene,
  buildPlantExportScene,
  compactInstances,
  disposeExportScene,
  exportPlantGLB,
  exportSceneGLB,
  exportTimeLapseGLB,
  frameName,
  timeLapseRecords,
  TIMELAPSE_FRAME_SECONDS,
  TAPER_STEPS,
} from './plantExport'
import { appendHistory, type HistoryRecord } from '../simulation/plantSession'

// The exporter reads its Blob through a FileReader, which node does not have.
beforeAll(() => {
  class NodeFileReader {
    result: ArrayBuffer | string | null = null
    onloadend: (() => void) | null = null
    readAsArrayBuffer(b: Blob) {
      void b.arrayBuffer().then((r) => {
        this.result = r
        this.onloadend?.()
      })
    }
    readAsDataURL(b: Blob) {
      void b.arrayBuffer().then((r) => {
        let binary = ''
        for (const byte of new Uint8Array(r)) binary += String.fromCharCode(byte)
        this.result = 'data:application/octet-stream;base64,' + btoa(binary)
        this.onloadend?.()
      })
    }
  }
  ;(globalThis as unknown as { FileReader: unknown }).FileReader = NodeFileReader
})

const SPECIES = Object.keys(SPECIES_LSYSTEMS) as SpeciesId[]
const SEED = 11
/** A stage below every species' cap, so the morph to the next one is a real growth (not static). */
const STAGE = 3

/** The glTF JSON chunk of a GLB. */
function glbJson(glb: ArrayBuffer): { json: Record<string, unknown>; view: DataView } {
  const view = new DataView(glb)
  expect(view.getUint32(0, true)).toBe(0x46546c67) // 'glTF'
  expect(view.getUint32(8, true)).toBe(glb.byteLength) // header length = file length
  const jsonLength = view.getUint32(12, true)
  expect(view.getUint32(16, true)).toBe(0x4e4f534a) // 'JSON'
  const text = new TextDecoder().decode(new Uint8Array(glb, 20, jsonLength))
  return { json: JSON.parse(text.trim()) as Record<string, unknown>, view }
}

const load = (glb: ArrayBuffer): Promise<GLTF> => new GLTFLoader().parseAsync(glb, '')

function instanced(gltf: GLTF, name: string): THREE.InstancedMesh | undefined {
  const o = gltf.scene.getObjectByName(name)
  return o && (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh) : undefined
}

/** The branch meshes under `root` (one per taper step and colour), and how many segments they hold. */
function branchMeshes(root: THREE.Object3D): THREE.InstancedMesh[] {
  return (root.getObjectByName('branches')?.children ?? []) as THREE.InstancedMesh[]
}
const branchCount = (root: THREE.Object3D) => branchMeshes(root).reduce((n, m) => n + m.count, 0)

/** Radius of a mesh's cylinder at its far end over that at its start, measured on its vertices. */
function meshTaper(mesh: THREE.InstancedMesh): number {
  const p = mesh.geometry.attributes['position']
  const r = [0, 0]
  for (let i = 0; i < p.count; i++) {
    const end = p.getY(i) > 0.5 ? 1 : 0
    r[end] = Math.max(r[end], Math.hypot(p.getX(i), p.getZ(i)))
  }
  return r[1] / r[0]
}

/**
 * How many branches / leaves the morph really shows at `t`, counted from the sim-layer
 * samples (thickness, leaf size) — not from the matrices the exporter looks at.
 */
function expectedDrawn(species: SpeciesId, stage: number, t: number) {
  const morph = createMorphBuilder(SPECIES_LSYSTEMS[species], SEED).morph(stage)
  const thickness = new Float32Array(morph.segmentCount)
  const leaves = new Float32Array(morph.leafCount * LEAF_STRIDE)
  sampleThickness(morph, t, thickness)
  sampleLeaves(morph, t, leaves)
  let branches = 0
  let leafCount = 0
  for (let i = 0; i < morph.segmentCount; i++) if (thickness[i] > MIN_INSTANCE_EXTENT) branches++
  for (let j = 0; j < morph.leafCount; j++) if (leaves[j * LEAF_STRIDE + 6] > MIN_INSTANCE_EXTENT) leafCount++
  return { branches, leaves: leafCount, segments: morph.segmentCount, allLeaves: morph.leafCount }
}

/** Instance `k` of the kept subset of `source` (matrices that are drawn), as a Matrix4. */
function drawnMatrices(source: ArrayLike<number>, count: number): number[][] {
  return Array.from(compactInstances(source, count)).reduce<number[][]>((acc, v, i) => {
    if (i % 16 === 0) acc.push([])
    acc[acc.length - 1].push(v)
    return acc
  }, [])
}

const close = (a: number, b: number) => Math.abs(a - b) <= 1e-4 * Math.max(1, Math.abs(a), Math.abs(b))

describe('compactInstances', () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  const collapsed = [0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 3, 3, 3, 1] // zero-width: a twig that has not started growing
  const noScale = identity.map((v, i) => (i % 5 === 0 && i < 15 ? 0 : v)) // every axis collapsed: an unborn leaf
  const broken = identity.map((v, i) => (i === 12 ? Number.NaN : v))
  const moved = identity.map((v, i) => (i === 13 ? 7 : v))

  it('keeps drawn instances in order and drops collapsed, empty and non-finite ones', () => {
    const src = new Float32Array([...identity, ...collapsed, ...moved, ...noScale, ...broken])
    const out = compactInstances(src, 5)
    expect(out.length).toBe(2 * 16)
    expect(Array.from(out.slice(0, 16))).toEqual(identity)
    expect(Array.from(out.slice(16, 32))).toEqual(moved)
  })

  it('reads only `count` instances and leaves the source untouched', () => {
    const src = new Float32Array([...collapsed, ...identity, ...identity])
    const before = src.slice()
    expect(compactInstances(src, 2).length).toBe(16)
    expect(src).toEqual(before)
  })

  it('returns an empty array when nothing is drawn', () => {
    expect(compactInstances(new Float32Array(collapsed), 1).length).toBe(0)
  })
})

describe('GLB export of the hero plant: round trip', () => {
  // t = 0 is the moment a stage is reached (every new twig collapsed); 0.3 has new leaves still unborn; 0.9 is nearly grown
  for (const species of SPECIES) {
    for (const t of [0, 0.3, 0.9]) {
      it(`${species} at t = ${t}: the file holds exactly what is drawn, in the same pose`, async () => {
        const def = SPECIES_LSYSTEMS[species]
        const plant = getMorphedPlant(species, STAGE, SEED)
        plant.setMorph(t)
        const colors = plantColors(def, 1)
        const scene = buildPlantExportScene(plant, colors, 1.5)
        const glb = await exportSceneGLB(scene)
        disposeExportScene(scene)

        const { json } = glbJson(glb)
        // static: no animation tracks, no camera, no lights, one root
        expect(json['animations']).toBeUndefined()
        expect(json['cameras']).toBeUndefined()
        expect(json['extensionsUsed']).toContain('EXT_mesh_gpu_instancing')
        expect((json['scenes'] as unknown[]).length).toBe(1)

        const gltf = await load(glb)
        const drawn = expectedDrawn(species, STAGE, t)
        const leaves = instanced(gltf, 'leaves')

        // topology: one cylinder per visible segment, one blade per visible leaf
        expect(branchCount(gltf.scene)).toBe(drawn.branches)
        expect(leaves?.count).toBe(drawn.leaves)
        if (t < 0.5) expect(drawn.leaves).toBeLessThan(drawn.allLeaves) // the unborn leaves really are left out

        // pose: every instance in the file is the on-screen matrix, none is a unit-size stand-in
        const m = new THREE.Matrix4()
        const same = (mesh: THREE.InstancedMesh, i: number, expected: ArrayLike<number>) => {
          mesh.getMatrixAt(i, m)
          for (let k = 0; k < 16; k++) {
            if (!close(m.elements[k], expected[k])) {
              throw new Error(`${mesh.name} instance ${i} element ${k}: file ${m.elements[k]} vs screen ${expected[k]}`)
            }
          }
        }
        if (leaves) drawnMatrices(plant.leafMatrices.array, plant.leafCount).forEach((e, i) => same(leaves, i, e))

        // branches are filed by taper: take each drawn segment from the mesh whose frustum has its taper
        const next = new Map<string, number>()
        const files = branchMeshes(gltf.scene).map((mesh) => ({ mesh, taper: meshTaper(mesh), young: mesh.name.startsWith('twig') }))
        for (let i = 0; i < plant.segmentCount; i++) {
          if (plant.girths[i] * plant.twigRadius <= MIN_INSTANCE_EXTENT) continue
          const young = woodiness(plant.girths[i]) < 0.5
          const file = files.filter((f) => f.young === young).sort((a, b) => Math.abs(a.taper - plant.tapers[i]) - Math.abs(b.taper - plant.tapers[i]))[0]
          expect(Math.abs(file.taper - plant.tapers[i])).toBeLessThanOrEqual(0.5 / TAPER_STEPS + 1e-4)
          const k = next.get(file.mesh.name) ?? 0
          next.set(file.mesh.name, k + 1)
          same(file.mesh, k, plant.branchMatrices.array.slice(i * 16, i * 16 + 16))
        }
        expect(files.some((f) => f.taper < 0.8)).toBe(true) // the taper is in the file, not only on screen
      })
    }
  }

  it('carries the colours and materials, with a double-sided leaf', async () => {
    const def = SPECIES_LSYSTEMS.oak
    const plant = getMorphedPlant('oak', STAGE + 1, SEED) // old enough to have both bark and green twigs
    plant.setMorph(0.9)
    const colors = plantColors(def, 1)
    const scene = buildPlantExportScene(plant, colors, 1)
    const gltf = await load(await exportSceneGLB(scene))
    disposeExportScene(scene)

    const material = (name: string) =>
      branchMeshes(gltf.scene).map((b) => b.material as THREE.MeshStandardMaterial).find((x) => x.name === name)!
    const stem = material('stem')
    expect(material('twig').color.getHexString()).toBe(new THREE.Color(colors.twig).getHexString())
    const leaf = instanced(gltf, 'leaves')!.material as THREE.MeshStandardMaterial
    expect(stem.color.getHexString()).toBe(new THREE.Color(colors.stem).getHexString())
    expect(leaf.color.getHexString()).toBe(new THREE.Color(colors.leaf).getHexString())
    expect(stem.roughness).toBeCloseTo(0.9, 5)
    expect(leaf.roughness).toBeCloseTo(0.7, 5)
    expect(leaf.side).toBe(THREE.DoubleSide)
    expect(stem.side).toBe(THREE.FrontSide)
  })

  it('writes only the plant: one node at the display scale with no rotation (no wind sway), no ground, no soil', async () => {
    const plant = getMorphedPlant('sunflower', STAGE, SEED)
    plant.setMorph(0.5)
    const scene = buildPlantExportScene(plant, plantColors(SPECIES_LSYSTEMS.sunflower, 1), 2.25)
    const gltf = await load(await exportSceneGLB(scene))
    disposeExportScene(scene)

    const top = gltf.scene.children
    expect(top).toHaveLength(1)
    expect(top[0].name).toBe('plant')
    expect(top[0].scale.toArray()).toEqual([2.25, 2.25, 2.25])
    expect(top[0].quaternion.toArray()).toEqual([0, 0, 0, 1])
    // every node under the glTF scene (the scene itself is the exporter's "AuxScene" wrapper)
    const names: string[] = []
    top[0].traverse((o) => names.push(o.name))
    expect(names.filter((n) => !/^(stem|twig)-\d+$/.test(n)).sort()).toEqual(['branches', 'leaves', 'plant'])
    expect(branchCount(gltf.scene)).toBeGreaterThan(0)
    expect(instanced(gltf, 'leaves')).toBeDefined()
  })

  it('is deterministic: the same pose exports the same bytes', async () => {
    const plant = getMorphedPlant('rose', STAGE, SEED)
    plant.setMorph(0.4)
    const once = async () => {
      const scene = buildPlantExportScene(plant, plantColors(SPECIES_LSYSTEMS.rose, 1), 1)
      const glb = await exportSceneGLB(scene)
      disposeExportScene(scene)
      return new Uint8Array(glb)
    }
    expect(await once()).toEqual(await once())
  })

  it('does not touch the live buffers or the shared geometry the views draw from', async () => {
    const plant = getMorphedPlant('ivy', STAGE, SEED)
    plant.setMorph(0.2)
    const branches = (plant.branchMatrices.array as Float32Array).slice()
    const leaves = (plant.leafMatrices.array as Float32Array).slice()
    const vertices = plant.branchGeometry.attributes['position'].count
    const scene = buildPlantExportScene(plant, plantColors(SPECIES_LSYSTEMS.ivy, 1), 1)
    await exportSceneGLB(scene)
    disposeExportScene(scene)
    expect(plant.branchMatrices.array).toEqual(branches)
    expect(plant.leafMatrices.array).toEqual(leaves)
    expect(plant.branchGeometry.attributes['position'].count).toBe(vertices)
    expect(plant.branchGeometry.attributes['position'].array.length).toBeGreaterThan(0)
  })

  it('stays inside the architecture budget for every species at its final iteration', async () => {
    for (const species of SPECIES) {
      const def = SPECIES_LSYSTEMS[species]
      const plant = getMorphedPlant(species, MAX_ITERATIONS, SEED)
      plant.setMorph(1)
      const scene = buildPlantExportScene(plant, plantColors(def, 1), 1)
      const gltf = await load(await exportSceneGLB(scene))
      disposeExportScene(scene)
      const budget = def.maxSegments ?? DEFAULT_MAX_SEGMENTS
      expect(branchCount(gltf.scene), species).toBeGreaterThan(0)
      expect(branchCount(gltf.scene), species).toBeLessThanOrEqual(budget)
      expect(instanced(gltf, 'leaves')!.count, species).toBeGreaterThan(0)
    }
  })
})

describe('the hero plant comes from the sim, not from the screen', () => {
  const sim = () => useSimStore.getState()

  beforeEach(() => {
    useTimeStore.getState().play()
    useTimeStore.getState().setSpeed(1)
    sim().reset()
    useSimStore.setState({ waterStatus: 1 })
  })

  it('exports the focused individual at its current growth, at the architecture view scale', async () => {
    sim().setFocus(sim().plot[2].id)
    useSimStore.setState({ lsystemProgress: 3.4, height: 2.7 })
    const state = sim()
    const { scene, plant } = buildHeroExportScene()
    expect(plant).toBe(getMorphedPlant(state.species, stageOf(state.lsystemProgress), focusSeed(state)))
    expect(scene.scale.x).toBeCloseTo(heroScale(state.species, 2.7, plant.top), 6)
    // the stem in the file is as tall as the plant is drawn
    expect(scene.scale.x * plant.top).toBeCloseTo(displayHeight(state.species, 2.7), 6)
    // the plant it re-posed is the one the views draw at this progress
    const expected = expectedDrawn(state.species, stageOf(state.lsystemProgress), morphFactor(state.lsystemProgress, plant.stage))
    const gltf = await load(await exportSceneGLB(scene))
    disposeExportScene(scene)
    expect(branchCount(gltf.scene)).toBe(expected.branches)
    expect(instanced(gltf, 'leaves')?.count).toBe(expected.leaves)
  })

  /** Colour of the plant's woody branches (or its twigs, on a plant too young to have any). */
  const stemColor = (scene: THREE.Object3D) => {
    const m = branchMeshes(scene).map((b) => b.material as THREE.MeshStandardMaterial)
    return (m.find((x) => x.name === 'stem') ?? m[0]).color.getHexString()
  }

  it('shows the wilted colours when the plant is, and the species colours when it is not', () => {
    const def = SPECIES_LSYSTEMS[sim().species]
    useSimStore.setState({ waterStatus: 0.1, lsystemProgress: 4.5 })
    let built = buildHeroExportScene()
    expect(stemColor(built.scene)).toBe(new THREE.Color(DRY_STEM).getHexString())
    expect(((built.scene.getObjectByName('leaves') as THREE.Mesh).material as THREE.MeshStandardMaterial).color.getHexString()).toBe(
      new THREE.Color(DRY_LEAF).getHexString(),
    )
    disposeExportScene(built.scene)

    useSimStore.setState({ waterStatus: 1 })
    built = buildHeroExportScene()
    expect(stemColor(built.scene)).toBe(new THREE.Color(def.color).getHexString())
    disposeExportScene(built.scene)
  })

  it('does not integrate growth or write to the store: exporting twice leaves every sim field as it was', async () => {
    for (let i = 0; i < 40; i++) sim().tick(0.1)
    let writes = 0
    const unsubscribe = useSimStore.subscribe(() => writes++)
    const before = { ...sim() }
    const first = new Uint8Array(await exportPlantGLB())
    const second = new Uint8Array(await exportPlantGLB())
    unsubscribe()
    expect(writes).toBe(0)
    expect(first).toEqual(second)
    for (const key of ['age', 'height', 'biomass', 'lsystemProgress', 'waterStatus', 'clockAccumulator'] as const) {
      expect(sim()[key], key).toBe(before[key])
    }
  })
})

describe('GLB time-lapse from the focused plant\'s history', () => {
  const WEATHER = { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 0, wind: 1 }
  /** A rose growing through stage 2 → 5, wilting in the middle third. */
  function roseHistory(days: number): HistoryRecord[] {
    let h: HistoryRecord[] = []
    for (let d = 0; d < days; d++) {
      h = appendHistory(h, {
        day: d,
        id: 'p2',
        species: 'rose',
        seed: SEED,
        lsystemProgress: 2 + (3 * d) / (days - 1),
        height: 0.1 + d * 0.02,
        waterStatus: d > days / 3 && d < (2 * days) / 3 ? 0.2 : 1,
        weather: WEATHER,
      })
    }
    return h
  }

  it('samples the current plant\'s own run, evenly, keeping the first and last day', () => {
    const other = { ...roseHistory(1)[0], id: 'p0', species: 'oak' as const, lsystemProgress: 4 }
    const h = [other, ...roseHistory(100)]
    const frames = timeLapseRecords(h, 10)
    expect(frames).toHaveLength(10)
    expect(frames[0].day).toBe(0)
    expect(frames[0].species).toBe('rose') // the oak before the refocus is another plant's run
    expect(frames[9].day).toBe(99)
    expect(timeLapseRecords(roseHistory(5), 10)).toHaveLength(5)
  })

  it('round-trips through GLTFLoader: one instanced frame per day, shown one at a time by a STEP clip', async () => {
    const history = roseHistory(12)
    const glb = await exportTimeLapseGLB(history)
    const { json } = glbJson(glb)
    expect(json['extensionsRequired']).toContain('EXT_mesh_gpu_instancing')
    const anims = json['animations'] as { channels: { target: { path: string } }[]; samplers: { interpolation: string }[] }[]
    expect(anims).toHaveLength(1)
    expect(anims[0].channels.every((c) => c.target.path === 'scale')).toBe(true)
    expect(anims[0].samplers.every((s) => s.interpolation === 'STEP')).toBe(true)

    const gltf = await load(glb)
    const clip = gltf.animations[0]
    expect(clip.name).toBe('growth')
    expect(clip.duration).toBeCloseTo(12 * TIMELAPSE_FRAME_SECONDS, 6)
    const frames = history.map((r) => gltf.scene.getObjectByName(frameName(r.day))!)
    expect(frames.every(Boolean)).toBe(true)

    // each frame is that day's plant: the same instances the static export of that pose holds
    for (const [i, r] of history.entries()) {
      const plant = getMorphedPlant('rose', stageOf(r.lsystemProgress), SEED)
      plant.setMorph(morphFactor(r.lsystemProgress, plant.stage))
      const meshes: THREE.InstancedMesh[] = []
      frames[i].traverse((o) => (o as THREE.InstancedMesh).isInstancedMesh && meshes.push(o as THREE.InstancedMesh))
      const branches = meshes.filter((m) => ['stem', 'twig'].includes((m.material as THREE.MeshStandardMaterial).name))
      expect(branches.reduce((n, m) => n + m.count, 0)).toBe(compactInstances(plant.branchMatrices.array, plant.segmentCount).length / 16)
      const leaf = meshes.find((m) => (m.material as THREE.MeshStandardMaterial).name === 'leaf')!
      const expected = plantColors(SPECIES_LSYSTEMS.rose, r.waterStatus).leaf
      expect((leaf.material as THREE.MeshStandardMaterial).color.getHexString()).toBe(new THREE.Color(expected).getHexString())
    }
    // the plant grows across the clip
    const count = (o: THREE.Object3D) => {
      let n = 0
      o.traverse((m) => (m as THREE.InstancedMesh).isInstancedMesh && (n += (m as THREE.InstancedMesh).count))
      return n
    }
    expect(count(frames[11])).toBeGreaterThan(count(frames[0]))

    // statically, only the last day shows (a viewer that does not play the clip sees the grown plant)
    expect(frames.map((f) => f.scale.x)).toEqual(history.map((_, i) => (i === 11 ? 1 : 0)))

    // played: exactly one frame visible at any time, and it is the right day
    const mixer = new THREE.AnimationMixer(gltf.scene)
    mixer.clipAction(clip).play()
    for (const i of [0, 1, 5, 11]) {
      mixer.setTime((i + 0.5) * TIMELAPSE_FRAME_SECONDS)
      const shown = frames.map((f, k) => (f.scale.x > 0 ? k : -1)).filter((k) => k >= 0)
      expect(shown).toEqual([i])
    }
  })

  it('refuses an empty history', async () => {
    await expect(exportTimeLapseGLB([])).rejects.toThrow(/no history/)
  })
})
