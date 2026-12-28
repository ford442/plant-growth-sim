/** Where the Cut view puts the crystal and the stone (pure three.js math). */
import * as THREE from 'three'
import type { Mat3 } from '../../../simulation/CrystalHabit'

/** How far a finished stone leans towards the viewer. */
const LEAN = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), THREE.MathUtils.degToRad(42))
const UP = new THREE.Vector3(0, 1, 0)

export const quaternionOf = (m: Mat3, out = new THREE.Quaternion()): THREE.Quaternion =>
  out.setFromRotationMatrix(matrix.set(m[0][0], m[0][1], m[0][2], 0, m[1][0], m[1][1], m[1][2], 0, m[2][0], m[2][1], m[2][2], 0, 0, 0, 0, 1))
const matrix = new THREE.Matrix4()

export interface StonePose {
  /** Turns the crystal's frame: the stone's mesh and the ghost of the rough. */
  crystal: THREE.Quaternion
  /** The middle of the stone, from the centre of the view, world units. */
  offset: THREE.Vector3
  /** World units per mm. */
  scale: number
}

export interface PoseInputs {
  rotation: Mat3
  /** mm: the stone's place in the crystal, and the height of its middle above its girdle. */
  place: readonly [number, number, number]
  middle: number
  /** Turntable angle, radians. */
  yaw: number
  /** 0 inside the upright rough – 1 on its own, table up. */
  finished: number
  /** World units per mm in each of the two. */
  roughScale: number
  stoneScale: number
}

const upright = new THREE.Quaternion()
const table = new THREE.Quaternion()
const spin = new THREE.Quaternion()
const middle = new THREE.Vector3()

/**
 * In the rough the crystal stands upright and the stone lies wherever it fits. Finished, the
 * stone's table faces up, leaning towards the viewer, and it turns about its own axis. Between the
 * two it is a slerp, so it lifts out and rights itself.
 */
export function stonePose(p: PoseInputs, out: StonePose): StonePose {
  spin.setFromAxisAngle(UP, p.yaw)
  upright.copy(spin)
  table.copy(LEAN).multiply(spin).multiply(quaternionOf(p.rotation).invert())
  out.crystal.copy(upright).slerp(table, p.finished)
  out.scale = Math.exp(Math.log(p.roughScale) * (1 - p.finished) + Math.log(p.stoneScale) * p.finished)
  out.offset
    .set(...p.place)
    .multiplyScalar(1 - p.finished)
    .applyQuaternion(out.crystal)
  // turning about its middle rather than its girdle
  middle.set(p.rotation[0][1], p.rotation[1][1], p.rotation[2][1]).multiplyScalar(-p.middle * p.finished).applyQuaternion(out.crystal)
  out.offset.add(middle).multiplyScalar(out.scale)
  return out
}
