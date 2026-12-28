import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SOIL_COLS, SOIL_WIDTH, cellX } from '../../../simulation/SoilField'
import { useSimStore } from '../../../stores/simStore'
import { easeFraction } from '../drawing/cameraFit'
import { createWettingFront, readWettingFront } from './wettingFront'

/** Height of the glow trailing above the front, m, and of the bright line at its foot. */
const TRAIL = 0.22
const LINE = 0.018
const REFRESH = 0.1 // s, as the tiles
const COLOR = new THREE.Color('#6fc3ff')

/** The edge of the last rain on its way down the slice: a bright line with the wet soil glowing above it. */
export function WettingFrontLayer({ z }: { z: number }) {
  const front = useMemo(createWettingFront, [])
  const shown = useMemo(createWettingFront, [])
  const clock = useRef(REFRESH)

  // three rows of vertices across the columns (and to both edges): top of the glow, line, foot
  const geometry = useMemo(() => {
    const n = SOIL_COLS + 2
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3 * 3), 3).setUsage(THREE.DynamicDrawUsage))
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3 * 4), 4).setUsage(THREE.DynamicDrawUsage))
    const index: number[] = []
    for (let i = 0; i + 1 < n; i++) {
      for (let r = 0; r < 2; r++) {
        const a = i * 3 + r
        index.push(a, a + 1, a + 4, a, a + 4, a + 3)
      }
    }
    g.setIndex(index)
    return g
  }, [])
  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame((_, dt) => {
    clock.current += dt
    if (clock.current >= REFRESH) {
      clock.current = 0
      readWettingFront(useSimStore.getState().soil, front)
    }
    const k = easeFraction(dt, 0.25)
    const position = geometry.attributes['position'].array as Float32Array
    const color = geometry.attributes['color'].array as Float32Array
    for (let c = 0; c < SOIL_COLS; c++) {
      // a front that appears starts where it is; one that fades stays where it was
      if (shown.strength[c] < 0.02) shown.depth[c] = front.depth[c]
      else if (front.strength[c] > 0) shown.depth[c] += (front.depth[c] - shown.depth[c]) * k
      shown.strength[c] += (front.strength[c] - shown.strength[c]) * k
    }
    for (let i = 0; i < SOIL_COLS + 2; i++) {
      const c = Math.min(SOIL_COLS - 1, Math.max(0, i - 1))
      const x = i === 0 ? -SOIL_WIDTH / 2 : i > SOIL_COLS ? SOIL_WIDTH / 2 : cellX(c)
      const y = -shown.depth[c]
      const a = shown.strength[c]
      const o = i * 3
      position.set([x, Math.min(0, y + TRAIL), z, x, y + LINE, z, x, y, z], o * 3)
      for (let r = 0; r < 3; r++) color.set([COLOR.r, COLOR.g, COLOR.b, r === 0 ? 0 : r === 1 ? 0.75 * a : a], (o + r) * 4)
    }
    geometry.attributes['position'].needsUpdate = true
    geometry.attributes['color'].needsUpdate = true
  })

  return (
    <mesh geometry={geometry} frustumCulled={false} renderOrder={2}>
      <meshBasicMaterial vertexColors transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  )
}
