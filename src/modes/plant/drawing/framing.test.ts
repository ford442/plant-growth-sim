import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { SPECIES_PLANS } from '../../../simulation/architecture/species'
import { morphFactor, stageOf } from '../../../simulation/LSystemMorph'
import { SPECIES_PHYSIOLOGY, iterationCeiling } from '../../../simulation/physiology'
import { slotSeed } from '../../../simulation/plot'
import { SCALE_CAMERA } from '../../../simulation/scales'
import type { SpeciesId } from '../../../simulation/species'
import { FIT_MARGIN, Follower, Framing, easeFraction, fitDistance } from './cameraFit'
import { bedMagnification, displayHeight, foliageScale, heroScale } from './heroScale'
import { LEAF_LENGTH } from './leafGeometry'
import { getMorphedPlant } from './MorphedPlant'

const SPECIES = Object.keys(SPECIES_PLANS) as SpeciesId[]
const SEED = slotSeed(0)
const { position: P, target: T, fov, minDistance, maxDistance } = SCALE_CAMERA.architecture
const FROM = new THREE.Vector3(P[0] - T[0], P[1] - T[1], P[2] - T[2]).normalize()

/** Every instance corner of the posed plant: branch ends and leaf base / tip, scaled as drawn. */
function drawnPoints(species: SpeciesId, stage: number, t: number, height: number): { points: THREE.Vector3[]; box: THREE.Box3 } {
  const plant = getMorphedPlant(species, stage, SEED)
  plant.setMorph(t)
  const scale = heroScale(species, height, plant.top)
  const points: THREE.Vector3[] = []
  const m = new THREE.Matrix4()
  for (const [a, n, tip] of [
    [plant.branchMatrices.array, plant.segmentCount, 1],
    [plant.leafMatrices.array, plant.leafCount, LEAF_LENGTH],
  ] as const) {
    for (let i = 0; i < n; i++) {
      m.fromArray(a, i * 16)
      points.push(new THREE.Vector3().applyMatrix4(m).multiplyScalar(scale), new THREE.Vector3(0, tip, 0).applyMatrix4(m).multiplyScalar(scale))
    }
  }
  const box = new THREE.Box3(plant.bounds.min.clone().multiplyScalar(scale), plant.bounds.max.clone().multiplyScalar(scale))
  return { points, box }
}

describe('a plant is drawn at its simulated height', () => {
  it('for every species, at every stage and between them', () => {
    for (const s of SPECIES) {
      for (let stage = 2; stage <= iterationCeiling(SPECIES_PHYSIOLOGY[s]); stage++) {
        for (const t of [0, 0.4, 1]) {
          const plant = getMorphedPlant(s, stage, SEED)
          plant.setMorph(t)
          let top = 0
          for (const p of drawnPoints(s, stage, t, 1.3).points.slice(0, plant.segmentCount * 2)) top = Math.max(top, p.y)
          const h = displayHeight(s, 1.3)
          expect(Math.abs(top / h - 1), `${s}@${stage}+${t}`).toBeLessThan(0.05) // the joint overhang of the last twig
        }
      }
    }
  })

  it('the stage step changes nothing: the end of one morph and the start of the next measure the same', () => {
    for (const s of SPECIES) {
      for (let stage = 2; stage < iterationCeiling(SPECIES_PHYSIOLOGY[s]); stage++) {
        const a = getMorphedPlant(s, stage, SEED)
        const b = getMorphedPlant(s, stage + 1, SEED)
        a.setMorph(1)
        b.setMorph(0)
        expect(b.top / a.top, `${s}@${stage}`).toBeCloseTo(1, 5)
        expect(b.bounds.min.distanceTo(a.bounds.min) / a.top).toBeLessThan(1e-3)
        expect(b.bounds.max.distanceTo(a.bounds.max) / a.top).toBeLessThan(1e-3)
      }
    }
  })

  it('bounds hold every branch and leaf, tightly', () => {
    for (const s of SPECIES) {
      const { points, box } = drawnPoints(s, 4, 0.7, 2)
      const slack = box.clone().expandByScalar(1e-4)
      for (const p of points) expect(slack.containsPoint(p), s).toBe(true)
      const tight = new THREE.Box3().setFromPoints(points)
      expect(box.max.y - tight.max.y, s).toBeLessThan(0.15 * (tight.max.y - tight.min.y))
    }
  })

  it('the bed enlarges seedlings only, and never makes a taller plant shorter', () => {
    let last = 0
    for (let h = 0.05; h < 8; h *= 1.1) {
      const drawn = h * bedMagnification(h)
      expect(drawn).toBeGreaterThan(last)
      last = drawn
    }
    expect(bedMagnification(7)).toBeLessThan(1.01)
    expect(0.15 * bedMagnification(0.15)).toBeGreaterThan(0.4)
    expect(foliageScale(1)).toBe(1)
  })
})

describe('the architecture camera', () => {
  it('holds every species whole, from seedling to its iteration cap, in a wide and a narrow viewport', () => {
    for (const s of SPECIES) {
      const cap = iterationCeiling(SPECIES_PHYSIOLOGY[s])
      for (let stage = 2; stage <= cap; stage++) {
        const height = 0.12 + ((SPECIES_PHYSIOLOGY[s].heightMax - 0.12) * (stage - 2)) / (cap - 2)
        const { points, box } = drawnPoints(s, stage, 0.5, height)
        const size = box.getSize(new THREE.Vector3())
        const center = box.getCenter(new THREE.Vector3())
        for (const aspect of [1.6, 0.6]) {
          const d = FIT_MARGIN * fitDistance(size.y, Math.hypot(size.x, size.z) / 2, fov, aspect, Math.asin(FROM.y))
          expect(d).toBeGreaterThan(minDistance)
          expect(d).toBeLessThan(maxDistance)
          const camera = new THREE.PerspectiveCamera(fov, aspect, 0.01, 200)
          camera.position.copy(center).addScaledVector(FROM, d)
          camera.lookAt(center)
          camera.updateMatrixWorld()
          let reach = 0
          for (const p of points) {
            const q = p.clone().project(camera)
            reach = Math.max(reach, Math.abs(q.x), Math.abs(q.y))
          }
          expect(reach, `${s}@${stage} aspect ${aspect}`).toBeLessThan(1)
          expect(reach, `${s}@${stage} aspect ${aspect}`).toBeGreaterThan(0.4) // and fills it
        }
      }
    }
  })

  it('keeps up with the fastest growth there is, without a jump, at 60 and at 10 fps', () => {
    const v = new THREE.Vector3()
    for (const s of SPECIES) {
      const p = SPECIES_PHYSIOLOGY[s]
      const cap = iterationCeiling(SPECIES_PHYSIOLOGY[s])
      for (const dt of [1 / 60, 0.1]) {
        let height = p.height0
        let progress = 2
        const ideal = () => {
          const plant = getMorphedPlant(s, stageOf(progress), SEED)
          plant.setMorph(morphFactor(progress, plant.stage))
          const k = heroScale(s, height, plant.top)
          const box = new THREE.Box3(plant.bounds.min.clone().multiplyScalar(k), plant.bounds.max.clone().multiplyScalar(k))
          const size = box.getSize(new THREE.Vector3())
          return { box, at: box.getCenter(new THREE.Vector3()), d: FIT_MARGIN * fitDistance(size.y, Math.hypot(size.x, size.z) / 2, fov, 1.6, Math.asin(FROM.y)) }
        }
        const start = ideal()
        const framing = new Framing(start.d, ...start.at.toArray())
        const target = start.at.clone()
        let d = start.d
        const camera = new THREE.PerspectiveCamera(fov, 1.6, 0.01, 200)
        for (let t = 0; t < 12; t += dt) {
          // every factor at its best, at the top speed: no weather makes a plant grow faster
          const days = 3 * dt
          height += days * p.heightRate * height * (1 - height / p.heightMax)
          progress = Math.min(cap, progress + days / p.iterationEveryDays)
          const now = ideal()
          framing.step(now.d, ...now.at.toArray(), dt)
          d *= framing.zoom
          target.add(v.set(...framing.pan))
          expect(Math.abs(Math.log(framing.zoom)) / dt, s).toBeLessThan(1) // no lurch
          camera.position.copy(target).addScaledVector(FROM, d)
          camera.lookAt(target)
          camera.updateMatrixWorld()
          for (const x of [now.box.min.x, now.box.max.x]) {
            for (const y of [now.box.min.y, now.box.max.y]) {
              for (const z of [now.box.min.z, now.box.max.z]) {
                v.set(x, y, z).project(camera)
                if (Math.max(Math.abs(v.x), Math.abs(v.y)) >= 1) throw new Error(`${s} leaves the frame at ${t.toFixed(2)} s (${height.toFixed(2)} m, dt ${dt})`)
              }
            }
          }
        }
      }
    }
  })

  it('eases a jump over about a second and settles on it', () => {
    const f = new Follower(0)
    let last = 0
    for (let i = 0; i < 60; i++) {
      expect(f.step(1, 1 / 60, 0.8)).toBeLessThan(0.05) // no frame takes it at once
      expect(f.value).toBeGreaterThanOrEqual(last)
      last = f.value
    }
    expect(last).toBeGreaterThan(0.75)
    for (let i = 0; i < 240; i++) f.step(1, 1 / 60, 0.8)
    expect(f.value).toBeCloseTo(1, 2)
    expect(f.step(5, 0, 0.8)).toBe(0) // a frame of no time moves nothing
  })

  it('eases by time, not by frames', () => {
    const gap = (steps: number) => {
      let left = 1
      for (let i = 0; i < steps; i++) left *= 1 - easeFraction(1 / steps)
      return left
    }
    expect(gap(120)).toBeCloseTo(gap(15), 9)
    expect(easeFraction(1 / 60)).toBeLessThan(0.05) // no frame jumps
    expect(easeFraction(-1)).toBe(0)
  })
})


describe('Framing.snap', () => {
  it('goes straight to the target and leaves no easing behind', () => {
    const f = new Framing(4, 0, 1, 0)
    f.snap(8, 1, 2, 3)
    expect(f.zoom).toBeCloseTo(2)
    expect(f.pan).toEqual([1, 1, 3])
    f.step(8, 1, 2, 3, 1 / 60)
    expect(f.zoom).toBeCloseTo(1)
    for (const d of f.pan) expect(d).toBeCloseTo(0)
  })
})
