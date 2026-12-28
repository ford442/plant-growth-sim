/** Parasite mode's camera framing and dark-field lights. */

import { useEffect, useRef } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { ParasiteViewScale } from '../../simulation/scales'

/**
 * Camera distance per view. The four scales span four orders of magnitude of
 * subject size, so the shared camera has to be re-framed when the player moves
 * between them — otherwise the tissue view opens up inside a host cell.
 */
const VIEW_DISTANCE: Record<ParasiteViewScale, number> = {
  environment: 11,
  // the arena is 40 m at 0.6 units/m = 24 units across, so a 45° camera needs
  // 12 / tan(22.5°) ≈ 29 units just to contain it; 34 leaves a margin
  field: 34,
  tissue: 15.5,
  // ~330 µm of tissue across the view: a handful of cyst plots, the zoom wheel does the rest
  slice: 20,
  cell: 9,
  organelle: 9.5,
  sandbox: 10.5,
}

/**
 * Where the camera sits for each view. The organelle view is framed from the
 * side, because the body's long axis runs along Z and an end-on camera would
 * foreshorten the very anatomy the view exists to show.
 */
const VIEW_DIRECTION: Record<ParasiteViewScale, [number, number, number]> = {
  environment: [0.15, 0.55, 1],
  // nearly straight down — the arena is a map, and the odour field only reads as
  // one from above — but not exactly, which would leave the camera's up vector
  // undefined and let the plane spin
  field: [0, 1, 0.22],
  tissue: [0.15, 0.4, 1],
  // from well above, so the section reads as a plane and the cysts as domes standing in it
  slice: [0.2, 0.85, 0.55],
  cell: [0.15, 0.4, 1],
  organelle: [1, 0.3, 0.42],
  // looking down onto the dish, so the glide trail and the host dome both read
  sandbox: [0.2, 0.85, 0.75],
}

/**
 * Frames the shared camera for the current parasite view, and puts it back
 * where it found it on unmount so plant and gem modes are unaffected.
 */
export function ParasiteCameraRig({ scale }: { scale: ParasiteViewScale }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null
  const entry = useRef<{ position: THREE.Vector3; near: number; far: number } | null>(null)

  useEffect(() => {
    if (!entry.current) {
      entry.current = { position: camera.position.clone(), near: camera.near, far: camera.far }
    }
    return () => {
      const e = entry.current
      if (!e) return
      camera.position.copy(e.position)
      camera.near = e.near
      camera.far = e.far
      camera.updateProjectionMatrix()
    }
  }, [camera])

  useEffect(() => {
    const direction = new THREE.Vector3(...VIEW_DIRECTION[scale]).normalize()
    camera.position.copy(direction.multiplyScalar(VIEW_DISTANCE[scale]))
    camera.near = 0.05
    camera.far = 300
    camera.updateProjectionMatrix()
    controls?.target.set(0, 0, 0)
    controls?.update()
  }, [scale, camera, controls])

  return null
}

/** Dark-field microscopy lighting, kept apart from the plant/gem rigs. */
export function ParasiteLights() {
  return (
    <>
      <ambientLight intensity={0.3} />
      <hemisphereLight args={['#3ad1c0', '#100a18', 0.35]} />
      <directionalLight position={[6, 10, 8]} intensity={0.9} color="#cdfff5" />
      <pointLight position={[-10, -6, -8]} intensity={60} color="#7c4dff" distance={60} />
      <pointLight position={[9, 4, -10]} intensity={45} color="#ff6ea9" distance={60} />
    </>
  )
}
