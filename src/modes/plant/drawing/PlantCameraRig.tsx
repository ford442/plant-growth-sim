import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { SCALE_CAMERA, type ViewScale } from '../../../simulation/scales'
import { FIT_MARGIN, Framing, fitDistance } from './cameraFit'
import { motion } from '../../../rendering/motion'
import { plantSceneBounds } from './sceneBounds'

/** Direction the architecture view is framed from (its `SCALE_CAMERA` entry), and its height above the horizon. */
const { position: P, target: T } = SCALE_CAMERA.architecture
const FROM = new THREE.Vector3(P[0] - T[0], P[1] - T[1], P[2] - T[2]).normalize()
const ELEVATION = Math.asin(FROM.y)
/** The roots view as it opens shows this much above the ground, m; a taller plant backs the camera off. */
const ROOTS_TOP = 2
const HALF_FOV = Math.tan((SCALE_CAMERA.roots.fov * Math.PI) / 360)

/**
 * Puts the shared camera where `SCALE_CAMERA` says for this scale: position, fov and
 * near/far (orbit target + limits are props on <OrbitControls/> in App). Rendered
 * before the view, so a view's own rig (the cellular one refits the distance) runs after it.
 *
 * In the architecture view it then follows the plant: the orbit target eases to the middle
 * of the plant's box and the distance to the one that holds all of it, so growth, a new
 * focus and the timeline never jump. Only the *change* in framing is applied to the camera,
 * so a person's own orbit, pan and zoom stay on top of it. The roots view does the same for a
 * plant that outgrows it, so the water can be followed to the leaves.
 */
export function PlantCameraRig({ scale }: { scale: ViewScale }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3 } | null
  /** The framing last applied, null until the view has been framed once. */
  const framing = useRef<Framing | null>(null)
  const opening = useRef(true)
  const v = useMemo(() => ({ center: new THREE.Vector3(), size: new THREE.Vector3(), offset: new THREE.Vector3() }), [])

  useEffect(() => {
    const c = SCALE_CAMERA[scale]
    camera.position.set(...c.position)
    camera.fov = c.fov
    camera.near = c.near
    camera.far = c.far
    camera.updateProjectionMatrix()
    framing.current = null
    opening.current = true
  }, [camera, scale])

  useFrame((_, dt) => {
    if (!controls || plantSceneBounds.isEmpty()) return
    const roots = scale === 'roots'
    if (!roots && scale !== 'architecture') return
    let distance: number
    if (roots) {
      // the slice and the leaves its water goes to: only a plant taller than the usual picture moves the camera
      const { position, target } = SCALE_CAMERA.roots
      v.center.fromArray(target)
      const usual = v.offset.fromArray(position).distanceTo(v.center)
      const taller = Math.max(0, plantSceneBounds.max.y - ROOTS_TOP)
      distance = usual * (1 + taller / (2 * usual * HALF_FOV))
      v.center.y += taller / 2
      framing.current ??= new Framing(usual, target[0], target[1], target[2])
      // opening the view: there, not on its way there
      if (opening.current) apply(framing.current, distance, 0)
    } else {
      plantSceneBounds.getCenter(v.center)
      plantSceneBounds.getSize(v.size)
      const radius = Math.hypot(v.size.x, v.size.z) / 2
      distance = FIT_MARGIN * fitDistance(v.size.y, radius, camera.fov, camera.aspect, ELEVATION)
      if (!framing.current) {
        // opening the view: start framed, there is nothing to ease from
        framing.current = new Framing(distance, v.center.x, v.center.y, v.center.z)
        controls.target.copy(v.center)
        camera.position.copy(v.center).addScaledVector(FROM, distance)
        return
      }
    }
    opening.current = false
    apply(framing.current, distance, dt)
  })

  /** Move the camera with the framing: at once for a visitor who asked for less motion, or when `dt` is 0. */
  function apply(f: Framing, distance: number, dt: number) {
    if (!controls) return
    const { x, y, z } = v.center
    if (motion.reduced || dt === 0) f.snap(distance, x, y, z)
    else f.step(distance, x, y, z, dt)
    v.offset.copy(camera.position).sub(controls.target).multiplyScalar(f.zoom)
    controls.target.x += f.pan[0]
    controls.target.y += f.pan[1]
    controls.target.z += f.pan[2]
    camera.position.copy(controls.target).add(v.offset)
  }
  return null
}
