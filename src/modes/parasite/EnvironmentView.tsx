import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useParasiteStore } from '../../stores/parasiteStore'
import { STAGE_DEFS } from '../../simulation/parasite/stages'
import { MAX_OOCYSTS } from '../../simulation/parasite/world'
import { hideInstance } from './bodyGeometry'
import { UNIT } from './units'

/** Soil and water: the oocyst field, where nothing moves and nothing breathes. */
export function EnvironmentScene() {
  const body = useRef<THREE.InstancedMesh>(null)
  const sporocysts = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const scaleV = useMemo(() => new THREE.Vector3(), [])
  const quat = useMemo(() => new THREE.Quaternion(), [])
  const euler = useMemo(() => new THREE.Euler(), [])
  const SPORO_CAP = MAX_OOCYSTS * 2

  useFrame(() => {
    const m = body.current
    const s = sporocysts.current
    if (!m || !s) return
    const { world } = useParasiteStore.getState()

    for (let i = 0; i < MAX_OOCYSTS; i++) {
      const o = world.oocysts[i]
      if (!o) {
        m.setMatrixAt(i, hideInstance(matrix))
        continue
      }
      // 11 × 13 µm subspherical: slightly prolate
      euler.set(o.spin * 0.6, o.spin, 0)
      quat.setFromEuler(euler)
      pos.set(o.pos.x, o.pos.y, o.pos.z)
      scaleV.set(5.5, 5.5, 6.5)
      m.setMatrixAt(i, matrix.compose(pos, quat, scaleV))
      color
        .set(o.sporulated ? STAGE_DEFS.sporulatedOocyst.color : STAGE_DEFS.unsporulatedOocyst.color)
        // weathering bleaches them out before they vanish
        .lerp(new THREE.Color('#2b2f33'), 1 - o.viability)
      m.setColorAt(i, color)
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true

    // two sporocysts per sporulated oocyst (each holding four sporozoites)
    let k = 0
    for (const o of world.oocysts) {
      if (!o.sporulated) continue
      for (let j = 0; j < 2 && k < SPORO_CAP; j++, k++) {
        euler.set(o.spin * 0.6, o.spin, 0)
        quat.setFromEuler(euler)
        const offset = (j === 0 ? -1 : 1) * 2.6
        pos.set(o.pos.x, o.pos.y, o.pos.z + offset)
        scaleV.set(3, 3, 4)
        s.setMatrixAt(k, matrix.compose(pos, quat, scaleV))
      }
    }
    for (let i = k; i < SPORO_CAP; i++) s.setMatrixAt(i, hideInstance(matrix))
    s.instanceMatrix.needsUpdate = true
  })

  return (
    <group scale={UNIT.environment}>
      {/* soil surface */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -8, 0]} receiveShadow>
        <circleGeometry args={[62, 48]} />
        <meshStandardMaterial color="#3a2e21" roughness={0.95} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -7.9, 0]}>
        <ringGeometry args={[56, 62, 64]} />
        <meshBasicMaterial color="#51402c" transparent opacity={0.6} />
      </mesh>
      <instancedMesh ref={body} args={[undefined, undefined, MAX_OOCYSTS]} frustumCulled={false}>
        <sphereGeometry args={[1, 18, 14]} />
        <meshPhysicalMaterial roughness={0.35} transmission={0.5} thickness={4} transparent opacity={0.9} />
      </instancedMesh>
      <instancedMesh ref={sporocysts} args={[undefined, undefined, SPORO_CAP]} frustumCulled={false}>
        <sphereGeometry args={[1, 14, 10]} />
        <meshStandardMaterial color="#fff0c2" emissive="#c08a28" emissiveIntensity={0.35} roughness={0.5} />
      </instancedMesh>
    </group>
  )
}
