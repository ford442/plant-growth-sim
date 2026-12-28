import { useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import type * as THREE from 'three'
import { describeDepth, fittedNear } from './depthBuffer'

/** A smaller change than this is not worth a new projection matrix. */
const TOLERANCE = 0.1

/**
 * Mount once inside the `<Canvas>`, after the scene: keeps the shared camera's near plane at a
 * fixed share of its distance to the orbit target (`depthBuffer.ts` says why). The camera rigs go
 * on setting `near` to what their scale wants, and this takes that as the least it may be.
 */
export function DepthRange() {
  const gl = useThree((s) => s.gl)
  const mode = describeDepth(gl)
  /** The rig's own near plane, and the one this last put in its place. */
  const range = useRef({ base: 0, set: NaN })

  useFrame(({ camera, controls }) => {
    const c = camera as THREE.PerspectiveCamera
    const target = (controls as { target?: THREE.Vector3 } | null)?.target
    if (!target || !c.isPerspectiveCamera) return
    const r = range.current
    if (c.near !== r.set) r.base = c.near // a rig has moved it since
    const near = fittedNear(mode, r.base, c.position.distanceTo(target))
    if (Math.abs(near - c.near) <= TOLERANCE * c.near) return
    c.near = r.set = near
    c.updateProjectionMatrix()
  })
  return null
}
