import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useParasiteStore } from '../../stores/parasiteStore'
import { NICHE_DEFS } from '../../simulation/parasite/hostImmunity'
import { STAGE_DEFS } from '../../simulation/parasite/stages'
import type { HostCell, ParasiteWorld } from '../../simulation/parasite/world'
import { hideInstance, orientInstance } from './bodyGeometry'
import { UNIT } from './units'
import { fibonacciDirection, useAgentGeometries } from './zoites'

/**
 * Single-cell view: the vacuole that matters right now, blown up, with the
 * rosette, the junction and the egress cascade visible.
 */
export function CellScene() {
  const geometries = useAgentGeometries()
  const host = useRef<THREE.Mesh>(null)
  const pvShell = useRef<THREE.Mesh>(null)
  const nucleus = useRef<THREE.Mesh>(null)
  const rosette = useRef<THREE.InstancedMesh>(null)
  const pores = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])
  const dir = useMemo(() => new THREE.Vector3(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const ROSETTE_CAP = 64
  const PORE_CAP = 32

  useFrame(() => {
    const { world } = useParasiteStore.getState()
    const cell = focusCell(world)
    const pv = cell?.pv ?? null
    const parasites = pv?.parasites ?? 0

    // A vacuole holding 64 zoites genuinely distends its host cell, so both the
    // vacuole and the cell are sized from the contents rather than drawn at
    // their resting size. The floor keeps a single 6 µm tachyzoite inside its
    // own vacuole instead of poking through it.
    const halfLength = STAGE_DEFS.tachyzoite.length / 2
    const pvRadius = parasites > 0 ? Math.max(halfLength * 1.25, 3.4 * Math.cbrt(parasites) + 2.5) : 0
    const cellRadius = Math.max(cell?.radius ?? 7.5, pvRadius + 2.4)

    if (host.current) {
      host.current.scale.setScalar(cellRadius)
      const mat = host.current.material as THREE.MeshPhysicalMaterial
      mat.color.set(cell ? NICHE_DEFS[cell.niche].color : '#2a3b45')
      mat.opacity = cell?.state === 'lysed' ? 0.05 : 0.14
    }
    if (nucleus.current) {
      nucleus.current.visible = !!cell && cell.state !== 'lysed'
      nucleus.current.position.set(cellRadius * 0.45, cellRadius * 0.3, -cellRadius * 0.3)
      nucleus.current.scale.setScalar(cellRadius * 0.3)
    }
    if (pvShell.current) {
      pvShell.current.visible = pvRadius > 0
      pvShell.current.scale.setScalar(Math.max(0.001, pvRadius))
      const mat = pvShell.current.material as THREE.MeshPhysicalMaterial
      // acidification reads as the vacuole turning hot
      const acid = pv ? Math.min(1, (7.2 - pv.egress.ph) / 1.4) : 0
      mat.color.set(pv?.converting ? '#a78bfa' : '#7fe8d4').lerp(new THREE.Color('#ff8a4c'), acid)
      mat.emissiveIntensity = 0.1 + 0.6 * acid
      mat.emissive.set(mat.color)
    }

    if (rosette.current) {
      const n = Math.min(parasites, ROSETTE_CAP)
      for (let i = 0; i < ROSETTE_CAP; i++) {
        if (i >= n) {
          rosette.current.setMatrixAt(i, hideInstance(matrix))
          continue
        }
        fibonacciDirection(i, Math.max(2, n), dir)
        // Zoites sit radially with their apical ends outward, so the shell
        // radius is set by where the tips land, not by a fraction of the PV.
        // Past one full shell a real rosette packs inward in layers.
        const layer = n > 24 ? 1 - 0.28 * ((i % 3) / 2) : 1
        const shellRadius = n === 1 ? 0 : Math.max(0, pvRadius - halfLength * 1.05) * layer
        pos.copy(dir).multiplyScalar(shellRadius)
        orientInstance(matrix, pos, dir, up, 1)
        rosette.current.setMatrixAt(i, matrix)
        color.set(pv?.converting ? STAGE_DEFS.bradyzoite.color : STAGE_DEFS.tachyzoite.color)
        rosette.current.setColorAt(i, color)
      }
      rosette.current.instanceMatrix.needsUpdate = true
      if (rosette.current.instanceColor) rosette.current.instanceColor.needsUpdate = true
    }

    // TgPLP1 pores: hexameric rings punched through the membranes
    if (pores.current) {
      const count = pv ? Math.min(PORE_CAP, Math.floor(pv.egress.pores)) : 0
      for (let i = 0; i < PORE_CAP; i++) {
        if (i >= count) {
          pores.current.setMatrixAt(i, hideInstance(matrix))
          continue
        }
        fibonacciDirection(i, PORE_CAP, dir)
        pos.copy(dir).multiplyScalar(pvRadius)
        orientInstance(matrix, pos, dir, up, 1)
        pores.current.setMatrixAt(i, matrix)
      }
      pores.current.instanceMatrix.needsUpdate = true
    }
  })

  return (
    <group scale={UNIT.cell}>
      <mesh ref={host}>
        <sphereGeometry args={[1, 40, 28]} />
        <meshPhysicalMaterial
          transparent
          opacity={0.14}
          roughness={0.4}
          transmission={0.5}
          thickness={3}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <mesh ref={nucleus}>
        <sphereGeometry args={[1, 24, 16]} />
        <meshStandardMaterial color="#35506b" roughness={0.7} transparent opacity={0.5} />
      </mesh>
      <mesh ref={pvShell}>
        <sphereGeometry args={[1, 36, 24]} />
        <meshPhysicalMaterial
          transparent
          opacity={0.2}
          roughness={0.25}
          transmission={0.7}
          thickness={1.5}
          depthWrite={false}
          side={THREE.DoubleSide}
        />
      </mesh>
      <instancedMesh ref={rosette} args={[geometries.tachyzoite, undefined, 64]} frustumCulled={false}>
        <meshStandardMaterial roughness={0.4} emissive="#2fae9a" emissiveIntensity={0.3} />
      </instancedMesh>
      <instancedMesh ref={pores} args={[undefined, undefined, 32]} frustumCulled={false}>
        <torusGeometry args={[0.5, 0.17, 6, 12]} />
        <meshStandardMaterial color="#ffb199" emissive="#ff5a2b" emissiveIntensity={1.6} />
      </instancedMesh>
    </group>
  )
}

/** The cell the player most likely wants to watch. */
function focusCell(world: ParasiteWorld): HostCell | null {
  let best: HostCell | null = null
  for (const c of world.cells) {
    if (!c.pv) continue
    if (!best || c.pv.parasites > (best.pv?.parasites ?? 0)) best = c
  }
  return best ?? world.cells.find((c) => c.state !== 'lysed') ?? world.cells[0] ?? null
}
