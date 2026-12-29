import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { MAX_ITERATIONS } from '../../../simulation/LSystemMorph'
import { slotSeed } from '../../../simulation/plot'
import { displayHeight, heroScale } from './heroScale'
import { getMorphedPlant } from './MorphedPlant'
import { BED_DETAIL, HERO_DETAIL, PlantLayers, createView, readView } from './PlantLayers'
import { CLUSTER_SEGMENTS, buildClusters } from './plantClusters'
import { MAX_FOLD, PLANT_LOD, leafFold, levelUnits, lodLevel } from './plantLod'

const SEED = slotSeed(1)
/** Everything drawn: no twig is too thin and no leaf too small. */
const FULL = { twigPx: 0, leafPx: 0, maxFold: 1 }

function rig(height = 5) {
  const plant = getMorphedPlant('bamboo', MAX_ITERATIONS, SEED)
  plant.setMorph(0)
  const world = new THREE.Matrix4().makeScale(...(Array(3).fill(heroScale('bamboo', height, plant.top)) as [number, number, number]))
  const layers = new PlantLayers(plant, BED_DETAIL)
  const camera = new THREE.PerspectiveCamera(45, 1.6, 0.01, 200)
  const view = createView()
  const look = (from: [number, number, number], at: [number, number, number]) => {
    camera.position.set(...from)
    camera.lookAt(...at)
    readView(view, camera, 800)
  }
  return { plant, world, layers, view, look, camera, top: displayHeight('bamboo', height) }
}

describe('buildClusters', () => {
  it('cuts the plant into contiguous ranges that cover every segment and leaf once', () => {
    const { plant } = rig()
    const { count, segmentStart, leafStart } = plant.clusters
    expect(count).toBeGreaterThan(8)
    expect(segmentStart[0]).toBe(0)
    expect(leafStart[0]).toBe(0)
    expect(segmentStart[count]).toBe(plant.segmentCount)
    expect(leafStart[count]).toBe(plant.leafCount)
    for (let c = 0; c < count; c++) {
      const n = segmentStart[c + 1] - segmentStart[c]
      expect(n).toBeGreaterThan(0)
      expect(n).toBeLessThanOrEqual(CLUSTER_SEGMENTS)
      expect(leafStart[c + 1]).toBeGreaterThanOrEqual(leafStart[c])
    }
  })

  it('keeps a subtree that fits in one piece', () => {
    // 0 ─ 1 ─ (2 3 4) and 1 ─ (5 6): two boughs of three and two on a trunk of two
    const c = buildClusters(Int32Array.from([-1, 0, 1, 2, 3, 1, 5]), Int32Array.from([4, 6, 6]), 3)
    expect(Array.from(c.segmentStart)).toEqual([0, 2, 5, 7])
    expect(Array.from(c.leafStart)).toEqual([0, 0, 1, 3])
  })
})

describe('PlantLayers', () => {
  it('draws the whole plant when all of it is in view and nothing is too small', () => {
    const { plant, world, layers, view, look, top } = rig()
    look([0, top / 2, 9], [0, top / 2, 0])
    expect(layers.update(view, world, FULL)).toBe(true)
    expect(layers.branches.count).toBe(plant.segmentCount)
    expect(layers.leaves.count).toBe(plant.leafCount)
    expect((layers.branches.instanceMatrix.array as Float32Array)).toEqual(plant.branchMatrices.array)
    expect(layers.branches.geometry.getAttribute('taper').array).toEqual(plant.tapers)
    // the same view of the same pose costs nothing
    expect(layers.update(view, world, FULL)).toBe(false)
  })

  it('culls boughs outside the frustum, never one that has a branch inside it', () => {
    const { plant, world, layers, view, look, top, camera } = rig()
    look([0, top * 0.9, 0.8], [0, top * 0.9, 0]) // close up on the crown: the lower stem is out of the picture
    layers.update(view, world, FULL)
    expect(layers.branches.count).toBeGreaterThan(0)
    expect(layers.branches.count).toBeLessThan(plant.segmentCount * 0.6)

    const key = (a: ArrayLike<number>, i: number) => `${a[i * 16 + 12]},${a[i * 16 + 13]},${a[i * 16 + 14]}`
    const drawn = new Set(Array.from({ length: layers.branches.count }, (_, i) => key(layers.branches.instanceMatrix.array, i)))
    const m = new THREE.Matrix4()
    const p = new THREE.Vector3()
    let inside = 0
    for (let i = 0; i < plant.segmentCount; i++) {
      p.set(0, 0.5, 0).applyMatrix4(m.fromArray(plant.branchMatrices.array, i * 16)).applyMatrix4(world).project(camera)
      if (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1) continue
      inside++
      expect(drawn.has(key(plant.branchMatrices.array, i))).toBe(true)
    }
    expect(inside).toBeGreaterThan(0)
  })

  it('culls the same boughs for a camera with reversed depth', () => {
    const { world, layers, view, look, top, camera } = rig()
    const count = () => {
      look([0, top * 0.9, 0.8], [0, top * 0.9, 0])
      layers.update(view, world, FULL)
      return layers.branches.count
    }
    const usual = count()
    // what either renderer does to a camera the first time it draws with one
    ;(camera as unknown as { _reversedDepth: boolean })._reversedDepth = true
    camera.updateProjectionMatrix()
    expect(count()).toBe(usual)
    // and past the far plane there is nothing: read the usual way, a reversed projection has none
    camera.far = 0.5
    camera.updateProjectionMatrix()
    look([0, top / 2, 9], [0, top / 2, 0])
    layers.update(view, world, FULL)
    expect(layers.branches.visible).toBe(false)
  })

  it('hides a plant that is behind the camera, shadow and all, and brings it back', () => {
    const { plant, world, layers, view, look, top } = rig()
    look([0, top / 2, 9], [0, top / 2, 20])
    layers.update(view, world, FULL)
    expect(layers.branches.visible).toBe(false)
    expect(layers.leaves.visible).toBe(false)
    look([0, top / 2, 9], [0, top / 2, 0])
    layers.update(view, world, FULL)
    expect(layers.branches.visible).toBe(true)
    expect(layers.branches.count).toBe(plant.segmentCount)
  })

  it('keeps a bough whose shadow is in the picture though it is not', () => {
    const { world, layers, view, look, top } = rig()
    // straight down on the ground where the light throws the crown, too low to see the crown itself
    const at = [(-8 / 12) * top * 0.9, 0, (-5 / 12) * top * 0.9] as const
    look([at[0], 0.5, at[2]], [at[0] + 1e-3, 0, at[2]])
    layers.update(view, world, FULL)
    expect(layers.branches.count).toBeGreaterThan(0)
  })

  it('from afar skips the twigs under half a pixel and folds leaves into fewer, larger cards', () => {
    const { plant, world, layers, view, look, top } = rig()
    look([0, top / 2, 40], [0, top / 2, 0])
    layers.update(view, world, FULL)
    const area = (l: PlantLayers) => {
      const a = l.leaves.instanceMatrix.array
      let sum = 0
      for (let i = 0; i < l.leaves.count; i++) sum += a[i * 16 + 4] ** 2 + a[i * 16 + 5] ** 2 + a[i * 16 + 6] ** 2
      return sum
    }
    const whole = area(layers)
    layers.update(view, world, PLANT_LOD.high)
    expect(layers.branches.count).toBeLessThan(plant.segmentCount * 0.7)
    expect(layers.leaves.count).toBeLessThan(plant.leafCount * 0.8)
    expect(area(layers) / whole).toBeGreaterThan(0.8) // the crown stays as full
    expect(area(layers) / whole).toBeLessThan(1.25)

    // the trunk is always there
    const girth = layers.branches.geometry.getAttribute('girth').array
    expect(Math.max(...Array.from(girth).slice(0, layers.branches.count))).toBeCloseTo(Math.max(...plant.girths), 5)
    // what is drawn depends on the tier; the plant everyone else reads does not
    const n = layers.leaves.count
    layers.update(view, world, PLANT_LOD.low)
    expect(layers.leaves.count).toBeLessThan(n)
    expect(plant.leafMatrices.array.length / 16).toBe(plant.leafCount)
  })

  it('draws a plant of few parts whole from any distance: a sunflower never loses its stem', () => {
    const { world, view, look } = rig()
    const plant = getMorphedPlant('sunflower', MAX_ITERATIONS, SEED)
    plant.setMorph(0)
    const layers = new PlantLayers(plant, BED_DETAIL)
    look([0, 1, 60], [0, 0, 0])
    layers.update(view, world, PLANT_LOD.low)
    expect(layers.branches.count).toBe(plant.segmentCount)
    expect(layers.leaves.count).toBe(plant.leafCount)
  })

  it('meshes a bed plant more coarsely than a hero, and shares no buffer between two views', () => {
    const plant = getMorphedPlant('sunflower', 3, SEED)
    const hero = new PlantLayers(plant, HERO_DETAIL)
    const bed = new PlantLayers(plant, BED_DETAIL)
    expect(bed.branches.geometry.index!.count).toBeLessThan(hero.branches.geometry.index!.count)
    expect(bed.branches.geometry.getAttribute('position')).not.toBe(hero.branches.geometry.getAttribute('position'))
    expect(bed.leaves.instanceMatrix).not.toBe(plant.leafMatrices)
  })
})

describe('LOD rules', () => {
  it('holds a level through sway, and moves on when the distance really changes', () => {
    const level = lodLevel(0.1, NaN)
    for (const k of [0.92, 1, 1.08]) expect(lodLevel(0.1 * k, level)).toBe(level)
    expect(lodLevel(0.2, level)).toBeGreaterThan(level)
    expect(lodLevel(0.05, level)).toBeLessThan(level)
    expect(levelUnits(level)).toBeGreaterThan(0.1 / 1.3)
    expect(levelUnits(level)).toBeLessThan(0.1 * 1.3)
  })

  it('folds only small leaves, in powers of two, up to the tier limit', () => {
    expect(leafFold(50, PLANT_LOD.high)).toBe(1)
    let last = 1
    for (let px = 50; px > 0.01; px *= 0.8) {
      const fold = leafFold(px, PLANT_LOD.high)
      expect(Number.isInteger(Math.log2(fold))).toBe(true)
      expect(fold).toBeGreaterThanOrEqual(last)
      last = fold
    }
    expect(last).toBe(PLANT_LOD.high.maxFold)
    for (const cfg of Object.values(PLANT_LOD)) expect(cfg.maxFold).toBeLessThanOrEqual(MAX_FOLD)
  })
})
