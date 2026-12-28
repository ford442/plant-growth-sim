import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SPECIES_LSYSTEMS } from '../../../simulation/LSystem'
import { LEAF_STRIDE, createMorphBuilder, leafBirth, sampleLeaves } from '../../../simulation/LSystemMorph'
import { IN_LEAF, type PhenologyState } from '../../../simulation/phenology'
import { SPECIES_PHYSIOLOGY } from '../../../simulation/physiology'
import type { SpeciesId } from '../../../simulation/species'
import { FLOWERS, FLOWER_STEPS, buildFlower, flowerPose, getFlowerGeometry, writeFlowers } from './flowers'
import { AUTUMN, hasFallen, isSummer, leafTurn, leafUnfold, linearRgb, seasonLook, writeLeafPigment } from './leafAppearance'
import { LEAF_DRAWS } from './leafDraws'
import { SUN_DIRECTION } from './leafMatrix'
import { getMorphedPlant } from './MorphedPlant'
import { BED_DETAIL, PlantLayers, createView, readView } from './PlantLayers'

const SEED = 11
const SPECIES = Object.keys(SPECIES_LSYSTEMS) as SpeciesId[]
const FULL = { twigPx: 0, leafPx: 0, maxFold: 1 }
const state = (over: Partial<PhenologyState>): PhenologyState => ({ ...IN_LEAF, ...over })

describe('a leaf keeps its identity from one generation to the next', () => {
  for (const species of SPECIES) {
    it(`${species}: the same key is the same leaf, in the same place, on both sides of a stage step`, () => {
      const builder = createMorphBuilder(SPECIES_LSYSTEMS[species], SEED)
      for (const stage of [1, 2, 3]) {
        const a = builder.morph(stage)
        const b = builder.morph(stage + 1)
        const end = new Float32Array(a.leafCount * LEAF_STRIDE)
        const start = new Float32Array(b.leafCount * LEAF_STRIDE)
        sampleLeaves(a, 1, end)
        sampleLeaves(b, 0, start)
        const next = new Map(Array.from(b.leafKey, (key, j) => [key, j]))
        expect(next.size, 'keys are distinct').toBe(b.leafCount)
        let kept = 0
        for (let j = 0; j < a.leafCount; j++) {
          if (end[j * LEAF_STRIDE + 6] === 0) continue
          const k = next.get(a.leafKey[j])
          expect(k, `leaf ${j} at stage ${stage}`).toBeDefined()
          for (let c = 0; c < 3; c++) expect(start[k! * LEAF_STRIDE + c]).toBeCloseTo(end[j * LEAF_STRIDE + c], 4)
          expect(leafBirth(a.leafKey[j])).toBeLessThanOrEqual(stage + 2)
          kept++
        }
        expect(kept).toBeGreaterThan(0)
      }
    })
  }

  it('so its draws stay with it, and another seed gives others', () => {
    const drawsByKey = (stage: number, seed: number) => {
      const plant = getMorphedPlant('oak', stage, seed)
      const { leafKey } = createMorphBuilder(SPECIES_LSYSTEMS.oak, seed).morph(stage)
      return new Map(Array.from(leafKey, (key, j) => [key, Array.from(plant.leafDraws.subarray(j * LEAF_DRAWS, (j + 1) * LEAF_DRAWS))]))
    }
    const [three, four, other] = [drawsByKey(3, SEED), drawsByKey(4, SEED), drawsByKey(3, SEED + 1)]
    let same = 0
    for (const [key, draws] of three) {
      if (!four.has(key)) continue
      expect(four.get(key)).toEqual(draws)
      same++
    }
    expect(same).toBeGreaterThan(three.size / 2)
    expect([...three.values()][0]).not.toEqual([...other.values()][0])
  })
})

describe('seasonLook', () => {
  it('is nothing at all in summer, and for a day recorded before there were seasons', () => {
    expect(isSummer(seasonLook('oak'))).toBe(true)
    expect(isSummer(seasonLook('oak', undefined))).toBe(true)
    expect(seasonLook('oak').bloom).toBeNull()
    expect(isSummer(seasonLook('oak', state({ senescence: 0.2 })))).toBe(false)
  })

  it('has one key per look: a change too small to see is no change', () => {
    const a = seasonLook('oak', state({ stage: 'senescing', senescence: 0.5 }))
    expect(seasonLook('oak', state({ stage: 'senescing', senescence: 0.5002 })).key).toBe(a.key)
    expect(seasonLook('oak', state({ stage: 'senescing', senescence: 0.51 })).key).not.toBe(a.key)
  })

  it('keeps an annual’s seed head on the dead stalk, and drops every other flower with the bloom', () => {
    expect(seasonLook('sunflower', state({ stage: 'dead', flowered: true })).bloom).toBe(1)
    expect(seasonLook('rose', state({ stage: 'senescing', flowered: true })).bloom).toBeNull()
    expect(seasonLook('rose', state({ stage: 'flowering', flower: 0.5 })).bloom).toBe(0.5)
  })
})

describe('leaf by leaf', () => {
  const orders = Array.from({ length: 200 }, (_, i) => (i + 0.5) / 200)

  it('turns at different times, all of them by the end', () => {
    const half = orders.map((o) => leafTurn(o, 0.5))
    expect(half.some((t) => t === 0)).toBe(true)
    expect(half.some((t) => t === 1)).toBe(true)
    expect(orders.every((o) => leafTurn(o, 0) === 0)).toBe(true)
    expect(orders.every((o) => leafTurn(o, 1) === 1)).toBe(true)
  })

  it('drops the first to turn first, in the share the simulation says', () => {
    for (const shed of [0, 0.25, 0.6, 1]) {
      expect(orders.filter((o) => hasFallen(o, shed)).length / orders.length).toBeCloseTo(shed, 2)
    }
  })

  it('unfolds from nothing to full size', () => {
    expect(orders.every((o) => leafUnfold(o, 0) === 0)).toBe(true)
    expect(orders.every((o) => leafUnfold(o, 1) === 1)).toBe(true)
  })

  it('shows yellow in some leaves and red in others as the green goes', () => {
    const look = seasonLook('oak', state({ stage: 'senescing', senescence: 0.8 }))
    const at = (turn: number, hue: number) => {
      const out = new Float32Array(4)
      writeLeafPigment(out, 0, look, turn, 1, hue, 0.5)
      return out
    }
    expect(at(0, 0.5)[3]).toBe(0)
    expect(at(0.5, 0.99)[3]).toBeGreaterThan(0.5)
    const yellow = linearRgb(AUTUMN.oak.carotenoid)
    const red = linearRgb(AUTUMN.oak.anthocyanin)
    for (let k = 0; k < 3; k++) {
      expect(at(0.5, 0.99)[k]).toBeCloseTo(yellow[k], 5)
      expect(at(0.5, 0)[k]).toBeCloseTo(red[k], 5)
    }
  })
})

describe('PlantLayers through the year', () => {
  function rig(species: SpeciesId, stage = 4) {
    const plant = getMorphedPlant(species, stage, SEED)
    plant.setMorph(0)
    const layers = new PlantLayers(plant, BED_DETAIL)
    const view = createView()
    const camera = new THREE.PerspectiveCamera(60, 1, 0.01, 1e4)
    const { center, radius } = plant.bounds.getBoundingSphere(new THREE.Sphere())
    camera.position.set(center.x, center.y, center.z + 4 * radius)
    camera.lookAt(center)
    readView(view, camera, 800)
    const draw = (over: Partial<PhenologyState>) => layers.update(view, new THREE.Matrix4(), FULL, seasonLook(species, state(over)))
    return { plant, layers, draw }
  }

  it('drops exactly the leaves that have fallen, and brings them back', () => {
    const { plant, layers, draw } = rig('oak')
    draw({})
    const all = layers.leaves.count
    const wood = layers.branches.count
    expect(all).toBeGreaterThan(20)
    draw({ stage: 'senescing', senescence: 1, shed: 0.5 })
    const drawn = Array.from({ length: layers.leaves.count }, (_, m) => layers.leaves.geometry.getAttribute('leafId').getX(m))
    expect(drawn.length).toBeGreaterThan(0)
    expect(drawn.length).toBeLessThan(all)
    for (const j of drawn) expect(plant.leafDraws[j * LEAF_DRAWS]).toBeGreaterThanOrEqual(0.5)
    draw({ stage: 'dormant', leaf: 0, senescence: 1, shed: 1 })
    expect(layers.leaves.count).toBe(0)
    expect(layers.branches.count).toBe(wood)
    draw({})
    expect(layers.leaves.count).toBe(all)
  })

  it('redraws when the season moves and not otherwise', () => {
    const { draw } = rig('oak')
    expect(draw({ stage: 'senescing', senescence: 0.4 })).toBe(true)
    expect(draw({ stage: 'senescing', senescence: 0.4 })).toBe(false)
    expect(draw({ stage: 'senescing', senescence: 0.45 })).toBe(true)
  })

  it('never writes to the shared plant', () => {
    const { plant, draw } = rig('sunflower')
    const before = plant.leafMatrices.array.slice()
    draw({ stage: 'dead', senescence: 1, shed: 0.3, flowered: true })
    expect(plant.leafMatrices.array).toEqual(before)
  })

  it('hangs flowers on a plant in bloom only', () => {
    const { layers, draw } = rig('rose')
    draw({})
    expect(layers.flowers?.count).toBe(0)
    draw({ stage: 'flowering', flower: 0.5 })
    expect(layers.flowers!.count).toBeGreaterThan(5)
    expect(layers.flowers!.count).toBeLessThanOrEqual(FLOWERS.rose!.count)
    expect(rig('fern').layers.flowers).toBeNull()
  })
})

describe('flowers', () => {
  it('belong to the species that bloom in the simulation, and to no other', () => {
    for (const s of SPECIES) expect(FLOWERS[s] !== null, s).toBe(SPECIES_PHYSIOLOGY[s].phenology.flowering !== null)
  })

  it('open from a bud and wither at the end', () => {
    const [bud, full, spent] = [flowerPose(0), flowerPose(0.5), flowerPose(1)]
    expect(bud.open).toBe(0)
    expect(bud.size).toBeLessThan(0.4)
    expect(full).toEqual({ size: 1, open: 1, wilt: 0 })
    expect(spent.wilt).toBe(1)
  })

  it('are finite meshes at every step, about one unit across when open', () => {
    for (const s of SPECIES) {
      const spec = FLOWERS[s]
      if (!spec) continue
      for (let step = 0; step <= FLOWER_STEPS; step++) {
        const m = buildFlower(spec, flowerPose(step / FLOWER_STEPS))
        expect(m.positions.every(Number.isFinite), `${s} ${step}`).toBe(true)
        expect(Math.max(...m.indices)).toBeLessThan(m.positions.length / 3)
      }
      const g = getFlowerGeometry(s, FLOWER_STEPS / 2)
      g.computeBoundingBox()
      const size = g.boundingBox!.getSize(new THREE.Vector3())
      expect(Math.max(size.x, size.y, size.z), s).toBeGreaterThan(0.6)
      expect(Math.max(size.x, size.y, size.z), s).toBeLessThan(1.6)
    }
  })

  it('a sunflower has one head, at the top of the plant, looking at the light', () => {
    const plant = getMorphedPlant('sunflower', 4, SEED)
    plant.setMorph(0)
    const out = new Float32Array(16 * 4)
    expect(writeFlowers(plant, seasonLook('sunflower', state({ stage: 'flowering', flower: 0.5 })), out)).toBe(1)
    expect(out[13]).toBeGreaterThan(0.6 * plant.top)
    const l = Math.hypot(out[4], out[5], out[6])
    expect((out[4] * SUN_DIRECTION[0] + out[5] * SUN_DIRECTION[1] + out[6] * SUN_DIRECTION[2]) / l).toBeGreaterThan(0.85)
    expect(l).toBeGreaterThanOrEqual(FLOWERS.sunflower!.ofHeight * plant.top * 0.999)
  })
})
