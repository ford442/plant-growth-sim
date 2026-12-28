import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { MAX_DROPS, dropAt, dropCount, easeRain, type Drop } from './rain'

/** Length and width of a streak, and the size of a splash, in the layer's unit space. */
const STREAK = 0.1
const WIDTH = 0.0022
const SPLASH = 0.022
const COLOR = '#a9cfe8'

interface Props {
  /** Radius of the disc it rains on, scene units; read every frame, so it can follow what stands there. */
  radius: () => number
  /** Squash along z: the soil slice is a thin strip. */
  depth?: number
}

/**
 * Rain on the plants while the weather has any: streaks and the rings they make on the ground.
 * Two instanced meshes, hidden when dry. It follows `weather.precipitation`, so it falls under
 * hand-set weather too, and hangs still while the clock is paused.
 */
export function RainLayer({ radius, depth = 1 }: Props) {
  const { streaks, splashes } = useMemo(() => {
    const material = (opacity: number) =>
      new THREE.MeshBasicMaterial({ color: COLOR, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })
    const make = (geometry: THREE.BufferGeometry, opacity: number) => {
      const mesh = new THREE.InstancedMesh(geometry, material(opacity), MAX_DROPS)
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      mesh.frustumCulled = false
      mesh.visible = false
      mesh.count = 0
      return mesh
    }
    const ring = new THREE.RingGeometry(0.72, 1, 14)
    ring.rotateX(-Math.PI / 2)
    return { streaks: make(new THREE.CylinderGeometry(WIDTH, WIDTH * 0.4, STREAK, 3, 1, true), 0.4), splashes: make(ring, 0.38) }
  }, [])
  useEffect(
    () => () => {
      for (const mesh of [streaks, splashes]) {
        mesh.geometry.dispose()
        ;(mesh.material as THREE.Material).dispose()
        mesh.dispose()
      }
    },
    [streaks, splashes],
  )

  const group = useRef<THREE.Group>(null)
  const shown = useRef(0)
  const time = useRef(0)
  const drop = useMemo<Drop>(() => ({ x: 0, y: 0, z: 0, splash: -1 }), [])
  const matrix = useMemo(() => new THREE.Matrix4(), [])

  useFrame((_, dt) => {
    const { weather } = useSimStore.getState()
    if (useTimeStore.getState().isPlaying) {
      time.current += Math.min(dt, 0.1)
      shown.current = easeRain(shown.current, weather.precipitation, dt)
    } else if (shown.current > 0 && weather.precipitation === 0) shown.current = easeRain(shown.current, 0, dt)
    const n = dropCount(shown.current)
    const r = radius()
    if (n > 0) group.current?.scale.set(r, r, r * depth)
    const lean = Math.min(0.5, 0.05 * weather.wind)
    let a = 0
    let b = 0
    for (let i = 0; i < n; i++) {
      dropAt(i, time.current, lean, drop)
      if (drop.splash < 0) {
        matrix.makeShear(0, 0, -lean, 0, 0, 0).setPosition(drop.x, drop.y + STREAK / 2, drop.z)
        streaks.setMatrixAt(a++, matrix)
      } else {
        const size = SPLASH * (0.25 + 0.75 * Math.sqrt(drop.splash)) * (drop.splash > 0.8 ? (1 - drop.splash) * 5 : 1)
        matrix.makeScale(size, 1, size / depth).setPosition(drop.x, 0.004 / r, drop.z)
        splashes.setMatrixAt(b++, matrix)
      }
    }
    for (const [mesh, count] of [[streaks, a], [splashes, b]] as const) {
      mesh.count = count
      mesh.visible = count > 0
      if (count > 0) mesh.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group ref={group} name="rain">
      <primitive object={streaks} />
      <primitive object={splashes} />
    </group>
  )
}
