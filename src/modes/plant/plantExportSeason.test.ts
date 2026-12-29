import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SPECIES_PLANS } from '../../simulation/architecture/species'
import { IN_LEAF, type PhenologyState } from '../../simulation/phenology'
import type { SpeciesId } from '../../simulation/species'
import { hasFallen, seasonLook } from './drawing/leafAppearance'
import { LEAF_DRAWS } from './drawing/leafDraws'
import { SUN_DIRECTION } from './drawing/leafMatrix'
import { getMorphedPlant } from './drawing/MorphedPlant'
import { plantColors, woodState } from './drawing/plantColors'
import { disposeExportScene } from '../../components/glb'
import { MIN_INSTANCE_EXTENT, buildPlantExportScene } from './plantExport'

const state = (over: Partial<PhenologyState>): PhenologyState => ({ ...IN_LEAF, ...over })

function build(species: SpeciesId, phenology: PhenologyState) {
  const plant = getMorphedPlant(species, 3, 11)
  plant.setMorph(0.4, SUN_DIRECTION, true)
  const scene = buildPlantExportScene(plant, plantColors(SPECIES_PLANS[species], 1, woodState(phenology)), 1, seasonLook(species, phenology))
  const meshes = scene.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh)
  return { plant, scene, meshes, autumn: meshes.filter((m) => m.name.startsWith('autumn')), leaves: meshes.filter((m) => /^(autumn|leaves)/.test(m.name)) }
}

describe('the season in the GLB', () => {
  it('leaves out what has fallen and groups the rest by colour', () => {
    const { plant, scene, autumn, leaves } = build('oak', state({ stage: 'senescing', senescence: 0.7, shed: 0.3 }))
    const m = plant.leafMatrices.array
    let hanging = 0
    for (let j = 0; j < plant.leafCount; j++) {
      const size = Math.hypot(m[j * 16 + 4], m[j * 16 + 5], m[j * 16 + 6])
      if (size > MIN_INSTANCE_EXTENT && !hasFallen(plant.leafDraws[j * LEAF_DRAWS], 0.3)) hanging++
    }
    expect(leaves.reduce((n, l) => n + l.count, 0)).toBe(hanging)
    expect(autumn.length).toBeGreaterThan(2)
    expect(autumn.length).toBeLessThan(60)
    const colors = new Set(autumn.map((a) => (a.material as THREE.MeshStandardMaterial).color.getHexString()))
    expect(colors.size).toBe(autumn.length)
    disposeExportScene(scene)
  })

  it('has no leaves in winter, only wood', () => {
    const { scene, leaves } = build('oak', state({ stage: 'dormant', leaf: 0, senescence: 1, shed: 1 }))
    expect(leaves).toHaveLength(0)
    expect(scene.getObjectByName('branches')!.children.length).toBeGreaterThan(0)
    disposeExportScene(scene)
  })

  it('carries the flowers while they are open', () => {
    const bloom = build('rose', state({ stage: 'flowering', flower: 0.5 }))
    const flowers = bloom.meshes.find((m) => m.name === 'flowers')
    expect(flowers!.count).toBeGreaterThan(0)
    expect(flowers!.geometry.getAttribute('color')).toBeDefined()
    disposeExportScene(bloom.scene)
    const after = build('rose', IN_LEAF)
    expect(after.meshes.map((m) => m.name)).toEqual(['leaves'])
    disposeExportScene(after.scene)
  })

  it('does not depend on where the sun stood on screen', () => {
    const plant = getMorphedPlant('oak', 3, 11)
    plant.setMorph(0.4, SUN_DIRECTION, true)
    const pose = plant.leafMatrices.array.slice()
    const l = Math.hypot(SUN_DIRECTION[0] + 0.02, SUN_DIRECTION[1], SUN_DIRECTION[2])
    plant.setMorph(0.4, [(SUN_DIRECTION[0] + 0.02) / l, SUN_DIRECTION[1] / l, SUN_DIRECTION[2] / l], true)
    expect(plant.leafMatrices.array).not.toEqual(pose)
    plant.setMorph(0.4, SUN_DIRECTION, true)
    expect(plant.leafMatrices.array).toEqual(pose)
  })
})

describe('the wood through the year', () => {
  it('is green in summer, ripe on a bare tree and dry on a dead stalk', () => {
    expect(woodState(undefined)).toBe('green')
    expect(woodState(IN_LEAF)).toBe('green')
    expect(woodState(state({ stage: 'dormant', leaf: 0 }))).toBe('bare')
    expect(woodState(state({ stage: 'dead' }))).toBe('dead')
    const def = SPECIES_PLANS.oak
    expect(plantColors(def, 1)).toEqual(plantColors(def, 1, 'green'))
    expect(plantColors(def, 1, 'bare').twig).not.toBe(plantColors(def, 1).twig)
    expect(plantColors(def, 1, 'dead').stem).toBe(plantColors(def, 0).stem)
  })
})
