import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'
import { useSimStore, type SimState } from '../stores/simStore'
import { SPECIES_LSYSTEMS } from '../simulation/LSystem'
import { morphFactor, stageOf } from '../simulation/LSystemMorph'
import { focusSeed } from '../simulation/plot'
import type { HistoryRecord } from '../simulation/plantSession'
import { heroScale } from './plant/heroScale'
import { branchDetail } from './plant/branchMatrix'
import { getBranchGeometry, getMorphedPlant, type MorphedPlant } from './plant/MorphedPlant'
import { LEAF_PBR, STEM_PBR, plantColors, woodiness, type PlantColors } from './plant/plantColors'

/**
 * GLB export of the focused ("hero") plant, as a static snapshot of its current pose.
 *
 * It does **not** walk the on-screen scene graph. That graph is a viewer: it carries
 * the wind sway (a rotation re-written every frame), the ground disk, the whole bed
 * or the soil slice depending on the view, and its instanced meshes hold the
 * morph's *collapsed* instances — a twig that has not started to grow, a leaf that
 * has not yet faded in — whose matrices are singular. Exporting those verbatim is
 * wrong: `EXT_mesh_gpu_instancing` stores each instance as translation / rotation /
 * scale and `Matrix4.decompose` turns a singular matrix into scale (1, 1, 1) with no
 * rotation, so every unborn leaf would appear in the file as a full-size blade.
 *
 * Instead the file is built from the same `MorphedPlant` the views draw (its
 * instance-matrix buffers always hold the current pose, so the topology is the
 * on-screen topology), with the collapsed instances left out, the same colours,
 * materials and display scale, and nothing else:
 *
 *   plant               (display scale, no sway, no animation tracks)
 *   ├─ branches         one InstancedMesh per taper (and per twig / stem colour): a frustum per visible segment
 *   └─ leaves           InstancedMesh: one blade per visible leaf (double sided)
 *
 * Instancing is `EXT_mesh_gpu_instancing`, which three's `GLTFLoader`, Babylon and
 * Blender read; a viewer without it shows nothing, because the extension is required
 * (a baked mesh of a 78 000-segment bamboo would be megabytes of vertices).
 */

/**
 * An instance whose basis vector is shorter than this has not been born yet
 * (zero thickness / size). It is invisible on screen and cannot be written to the
 * file, so it is dropped. Plant units; the smallest drawn twig is about a
 * hundredth of a unit.
 */
export const MIN_INSTANCE_EXTENT = 1e-6

/** Is the instance matrix at `o` finite and non-degenerate (every axis longer than `MIN_INSTANCE_EXTENT`)? */
function isDrawn(m: ArrayLike<number>, o: number): boolean {
  for (let k = 0; k < 16; k++) if (!Number.isFinite(m[o + k])) return false
  const min2 = MIN_INSTANCE_EXTENT * MIN_INSTANCE_EXTENT
  for (const c of [0, 4, 8]) {
    const x = m[o + c]
    const y = m[o + c + 1]
    const z = m[o + c + 2]
    if (x * x + y * y + z * z < min2) return false
  }
  return true
}

/**
 * The instances of `count` column-major matrices that are actually drawn, packed
 * into a new array (16 floats each, order kept). The source buffer is the live one
 * the views re-pose, so it is read, never written.
 */
export function compactInstances(matrices: ArrayLike<number>, count: number): Float32Array {
  const out = new Float32Array(count * 16)
  let kept = 0
  for (let i = 0; i < count; i++) {
    const o = i * 16
    if (!isDrawn(matrices, o)) continue
    for (let k = 0; k < 16; k++) out[kept * 16 + k] = matrices[o + k]
    kept++
  }
  return out.slice(0, kept * 16)
}

/** Steps a branch's taper is rounded to in the file, so a frustum is off by at most 1/32 of its radius. */
export const TAPER_STEPS = 16

/**
 * The branches as one instanced mesh per distinct shape. On screen a shader narrows the
 * shared cylinder by a per-instance attribute; glTF instancing has only translation,
 * rotation and scale, so the file carries the taper in its geometry instead: a frustum for
 * each taper step in use. Young twigs are separate meshes too, for their own colour.
 */
function branchLayers(plant: MorphedPlant, colors: PlantColors): THREE.Group {
  const source = plant.branchMatrices.array
  const buckets = new Map<number, number[]>()
  for (let i = 0; i < plant.segmentCount; i++) {
    const step = Math.max(1, Math.round(plant.tapers[i] * TAPER_STEPS))
    const key = step * 2 + (woodiness(plant.girths[i]) < 0.5 ? 1 : 0)
    const bucket = buckets.get(key)
    if (bucket) bucket.push(i)
    else buckets.set(key, [i])
  }

  const group = new THREE.Group()
  group.name = 'branches'
  const stem = new THREE.MeshStandardMaterial({ name: 'stem', color: colors.stem, ...STEM_PBR })
  const twig = new THREE.MeshStandardMaterial({ name: 'twig', color: colors.twig, ...STEM_PBR })
  for (const key of [...buckets.keys()].sort((a, b) => b - a)) {
    const ids = buckets.get(key)!
    const step = key >> 1
    const young = (key & 1) === 1
    const matrices = new Float32Array(ids.length * 16)
    ids.forEach((id, k) => {
      for (let e = 0; e < 16; e++) matrices[k * 16 + e] = source[id * 16 + e]
    })
    const layer = instancedLayer(
      `${young ? 'twig' : 'stem'}-${step}`,
      getBranchGeometry(branchDetail(plant.segmentCount), step / TAPER_STEPS),
      young ? twig : stem,
      matrices,
      ids.length,
    )
    if (layer) group.add(layer)
  }
  return group
}

function instancedLayer(
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: ArrayLike<number>,
  count: number,
): THREE.InstancedMesh | null {
  const packed = compactInstances(matrices, count)
  const kept = packed.length / 16
  if (kept === 0) return null // a zero-length accessor is not valid glTF
  const mesh = new THREE.InstancedMesh(geometry, material, kept)
  mesh.name = name
  ;(mesh.instanceMatrix.array as Float32Array).set(packed)
  mesh.instanceMatrix.needsUpdate = true
  return mesh
}

/**
 * The export scene for one plant in its **current** pose (call `plant.setMorph` first).
 * Pure three.js — no store, no renderer. The geometry is the views' shared geometry
 * (not owned here); the materials are new, and `disposeExportScene` releases them.
 */
export function buildPlantExportScene(plant: MorphedPlant, colors: PlantColors, scale: number): THREE.Group {
  const root = new THREE.Group()
  root.name = 'plant'
  root.scale.setScalar(scale)

  const branches = branchLayers(plant, colors)
  const leaves = instancedLayer(
    'leaves',
    plant.leafGeometry,
    new THREE.MeshStandardMaterial({ name: 'leaf', color: colors.leaf, side: THREE.DoubleSide, ...LEAF_PBR }),
    plant.leafMatrices.array,
    plant.leafCount,
  )
  if (branches.children.length > 0) root.add(branches)
  if (leaves) root.add(leaves)
  root.updateMatrixWorld(true)
  return root
}

/** Release what `buildPlantExportScene` created (the materials; the shared geometry stays). */
export function disposeExportScene(root: THREE.Object3D): void {
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material
    if (Array.isArray(material)) material.forEach((m) => m.dispose())
    else material?.dispose()
  })
}

/**
 * The hero plant as the sim holds it right now: the focused individual's species,
 * seed, development and water status → its shared `MorphedPlant`, re-posed to the
 * same factor the views use, in the colours and at the scale the architecture view
 * draws it. Reads the store; writes nothing to it.
 */
export function buildHeroExportScene(state: SimState = useSimStore.getState()): { scene: THREE.Group; plant: MorphedPlant } {
  const def = SPECIES_LSYSTEMS[state.species] ?? SPECIES_LSYSTEMS.sunflower
  const plant = getMorphedPlant(state.species, stageOf(state.lsystemProgress), focusSeed(state))
  plant.setMorph(morphFactor(state.lsystemProgress, plant.stage))
  return { scene: buildPlantExportScene(plant, plantColors(def, state.waterStatus), heroScale(state.species, state.height, plant.top)), plant }
}

/** Serialise a scene to a binary glTF, with `animations` (none by default: a static file). */
export async function exportSceneGLB(root: THREE.Object3D, animations: THREE.AnimationClip[] = []): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter()
  return (await exporter.parseAsync(root, { binary: true, onlyVisible: true, animations })) as ArrayBuffer
}

export async function exportPlantGLB(): Promise<ArrayBuffer> {
  const { scene } = buildHeroExportScene()
  try {
    return await exportSceneGLB(scene)
  } finally {
    disposeExportScene(scene)
  }
}

export async function downloadPlantGLB(filename: string) {
  downloadBuffer(await exportPlantGLB(), filename)
}

function downloadBuffer(buf: ArrayBuffer, filename: string) {
  const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

// ---------------------------------------------------------------------------
// Time-lapse: the focused plant's history as an animated GLB
// ---------------------------------------------------------------------------

/**
 * A time-lapse is a **sampled-frame** file: one node per sampled day, each holding
 * that day's plant exactly as `buildPlantExportScene` would export it on that day
 * (instanced cylinders + blades, the day's colour and display scale), and one clip
 * that shows each node for its stretch of the timeline:
 *
 *   timelapse
 *   ├─ day-000          scale track (STEP): 1 while this frame shows, 0 otherwise
 *   │  └─ plant         the day's display scale
 *   │     ├─ branches   InstancedMesh (EXT_mesh_gpu_instancing)
 *   │     └─ leaves
 *   ├─ day-004
 *   …
 *
 * Why not animate the plant itself: glTF cannot animate instance matrices (instancing
 * is an extension of static nodes), and the morph is not a fixed set of instances —
 * a stage step changes the topology, a branch peels off its parent. Keyed scale per
 * morph *stage* (the other option) would only show whole-stage jumps, with neither
 * the smooth growth between stages nor the day's wilting. Sampled frames are the
 * exact pose of each day, play in any glTF viewer (a node scale track with STEP
 * interpolation is core glTF; Blender and three.js read it), and cost one instance
 * buffer per frame, which {@link TIMELAPSE_MAX_FRAMES} bounds.
 *
 * Statically (a viewer that does not play animations) only the last frame has scale 1,
 * so the file shows the grown plant.
 */
export const TIMELAPSE_MAX_FRAMES = 48
/** Seconds of animation each frame is shown for. */
export const TIMELAPSE_FRAME_SECONDS = 0.25

/**
 * The days a time-lapse is made of: the focused plant's own run at the end of the
 * history (a refocus or a replant starts another plant's run), thinned evenly to at
 * most `maxFrames`, first and last day kept.
 */
export function timeLapseRecords(history: readonly HistoryRecord[], maxFrames = TIMELAPSE_MAX_FRAMES): HistoryRecord[] {
  if (history.length === 0) return []
  const last = history[history.length - 1]
  let start = history.length - 1
  while (start > 0) {
    const h = history[start - 1]
    if (h.id !== last.id || h.seed !== last.seed || h.species !== last.species || h.lsystemProgress > history[start].lsystemProgress) break
    start--
  }
  const run = history.slice(start)
  if (run.length <= maxFrames) return run
  const frames = Math.max(2, maxFrames)
  const out: HistoryRecord[] = []
  for (let i = 0; i < frames; i++) out.push(run[Math.round((i * (run.length - 1)) / (frames - 1))])
  return out
}

export const frameName = (day: number) => `day-${String(day).padStart(3, '0')}`

/** The time-lapse scene and its clip, built from history records. Disposes nothing it did not create (see `disposeExportScene`). */
export function buildTimeLapseScene(
  records: readonly HistoryRecord[],
  frameSeconds = TIMELAPSE_FRAME_SECONDS,
): { scene: THREE.Group; clip: THREE.AnimationClip } {
  if (records.length === 0) throw new Error('no history to make a time-lapse from yet')
  const root = new THREE.Group()
  root.name = 'timelapse'
  const tracks: THREE.KeyframeTrack[] = []
  const end = records.length * frameSeconds
  records.forEach((r, i) => {
    const def = SPECIES_LSYSTEMS[r.species] ?? SPECIES_LSYSTEMS.sunflower
    const plant = getMorphedPlant(r.species, stageOf(r.lsystemProgress), r.seed)
    plant.setMorph(morphFactor(r.lsystemProgress, plant.stage))
    const frame = new THREE.Group()
    frame.name = frameName(r.day)
    frame.add(buildPlantExportScene(plant, plantColors(def, r.waterStatus), heroScale(r.species, r.height, plant.top)))
    const lastFrame = i === records.length - 1
    frame.scale.setScalar(lastFrame ? 1 : 0)
    root.add(frame)

    // visible on [i, i + 1) × frameSeconds; the last frame holds to the end
    const on = i * frameSeconds
    const times = i === 0 ? [0] : [0, on]
    const values = i === 0 ? [1, 1, 1] : [0, 0, 0, 1, 1, 1]
    if (!lastFrame) {
      times.push(on + frameSeconds)
      values.push(0, 0, 0)
    } else if (on < end) {
      times.push(end)
      values.push(1, 1, 1)
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${frame.name}.scale`, times, values, THREE.InterpolateDiscrete))
  })
  root.updateMatrixWorld(true)
  return { scene: root, clip: new THREE.AnimationClip('growth', end, tracks) }
}

/** The focused plant's history → an animated binary glTF. */
export async function exportTimeLapseGLB(history: readonly HistoryRecord[] = useSimStore.getState().history): Promise<ArrayBuffer> {
  const { scene, clip } = buildTimeLapseScene(timeLapseRecords(history))
  try {
    return await exportSceneGLB(scene, [clip])
  } finally {
    disposeExportScene(scene)
  }
}

export async function downloadTimeLapseGLB(filename: string) {
  downloadBuffer(await exportTimeLapseGLB(), filename)
}
