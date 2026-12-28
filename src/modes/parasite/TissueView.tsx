/** The tissue view: host cells, their vacuoles and cysts, and the zoites gliding between them. */

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useParasiteStore } from '../../stores/parasiteStore'
import { NICHE_DEFS } from '../../simulation/parasite/hostImmunity'
import { STAGE_DEFS, type AgentStage } from '../../simulation/parasite/stages'
import { tractionForce } from '../../simulation/parasite/glideosome'
import { MAX_AGENTS, MAX_CYSTS, TISSUE_RADIUS, type Agent } from '../../simulation/parasite/world'
import { hideInstance, orientInstance } from './bodyGeometry'
import { UNIT } from './units'
import { AGENT_ORDER, fibonacciDirection, useAgentGeometries } from './zoites'

/** Instanced swarm of zoites, grouped by stage so each gets its own mesh. */
function AgentSwarm({ capacity = MAX_AGENTS, filter }: { capacity?: number; filter?: (a: Agent) => boolean }) {
  const geometries = useAgentGeometries()
  const meshes = useRef<Partial<Record<AgentStage, THREE.InstancedMesh | null>>>({})
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])

  useFrame(() => {
    const { world } = useParasiteStore.getState()
    const agents = filter ? world.agents.filter(filter) : world.agents
    for (const stage of AGENT_ORDER) {
      const mesh = meshes.current[stage]
      if (!mesh) continue
      const mine = agents.filter((a) => a.stage === stage)
      const n = Math.min(mine.length, capacity)
      for (let i = 0; i < capacity; i++) {
        if (i < n) {
          const a = mine[i]
          orientInstance(matrix, a.glide.pos, a.glide.heading, a.glide.up)
          mesh.setMatrixAt(i, matrix)
          color.set(STAGE_DEFS[stage].color)
          // a slipping parasite reads as washed out; one in the junction glows
          if (a.glide.slipping) color.lerp(new THREE.Color('#4a5560'), 0.55)
          if (a.mj) color.lerp(new THREE.Color('#ffffff'), 0.35)
          mesh.setColorAt(i, color)
        } else {
          mesh.setMatrixAt(i, hideInstance(matrix))
        }
      }
      mesh.instanceMatrix.needsUpdate = true
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
    }
  })

  return (
    <>
      {AGENT_ORDER.map((stage) => (
        <instancedMesh
          key={stage}
          ref={(m) => {
            meshes.current[stage] = m
          }}
          args={[geometries[stage], undefined, capacity]}
          frustumCulled={false}
        >
          <meshStandardMaterial
            roughness={0.42}
            metalness={0.08}
            emissive={STAGE_DEFS[stage].color}
            emissiveIntensity={0.22}
          />
        </instancedMesh>
      ))}
    </>
  )
}

/**
 * The annular constriction: a ring that travels apex→posterior on every
 * traction cycle and tightens as the parasite pulls itself through it. This is
 * the visible signature of gliding being a pinch rather than a push.
 */
function TractionRings({ capacity = MAX_AGENTS }: { capacity?: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const position = useMemo(() => new THREE.Vector3(), [])

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const { world } = useParasiteStore.getState()
    for (let i = 0; i < capacity; i++) {
      const a = world.agents[i]
      const force = a && !a.mj ? tractionForce(a.glide) : 0
      if (!a || force < 0.05) {
        m.setMatrixAt(i, hideInstance(matrix))
        continue
      }
      const def = STAGE_DEFS[a.stage]
      const offset = (0.5 - a.glide.ringS) * def.length
      position
        .set(a.glide.heading.x, a.glide.heading.y, a.glide.heading.z)
        .multiplyScalar(offset)
        .add(new THREE.Vector3(a.glide.pos.x, a.glide.pos.y, a.glide.pos.z))
      orientInstance(matrix, position, a.glide.heading, a.glide.up, 0.6 + 0.5 * force)
      m.setMatrixAt(i, matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, capacity]} frustumCulled={false}>
      <torusGeometry args={[1.35, 0.16, 6, 20]} />
      <meshStandardMaterial color="#9bf6e4" emissive="#45d6bb" emissiveIntensity={1.1} transparent opacity={0.65} />
    </instancedMesh>
  )
}

/** The AMA1–RON2 ring, drawn where a parasite is crossing into a host cell. */
function JunctionRings({ capacity = MAX_AGENTS }: { capacity?: number }) {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const position = useMemo(() => new THREE.Vector3(), [])
  const normal = useMemo(() => new THREE.Vector3(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const { world } = useParasiteStore.getState()
    const invading = world.agents.filter(
      (a) => a.mj && (a.mj.phase === 'junction' || a.mj.phase === 'penetrating' || a.mj.phase === 'rhoptryNeck'),
    )
    for (let i = 0; i < capacity; i++) {
      const a = invading[i]
      const cell = a ? world.cells.find((c) => c.id === a.mj!.cellId) : undefined
      if (!a || !cell) {
        m.setMatrixAt(i, hideInstance(matrix))
        continue
      }
      normal
        .set(a.glide.pos.x - cell.pos.x, a.glide.pos.y - cell.pos.y, a.glide.pos.z - cell.pos.z)
        .normalize()
      position.copy(normal).multiplyScalar(cell.radius).add(new THREE.Vector3(cell.pos.x, cell.pos.y, cell.pos.z))
      // the ring constricts around the parasite as it is drawn through
      const tighten = 0.55 + 0.45 * a.mj!.ringFraction
      orientInstance(matrix, position, normal, up, tighten)
      m.setMatrixAt(i, matrix)
    }
    m.instanceMatrix.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, capacity]} frustumCulled={false}>
      <torusGeometry args={[1.7, 0.3, 8, 26]} />
      <meshStandardMaterial color="#ffd98a" emissive="#ff9d3c" emissiveIntensity={1.4} transparent opacity={0.85} />
    </instancedMesh>
  )
}

/** Host cells, coloured by tissue niche and dimmed once lysed. */
function HostCells({ cells }: { cells: number }) {
  const body = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])
  const identityUp = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const forward = useMemo(() => new THREE.Vector3(0, 0, 1), [])

  useFrame(() => {
    const m = body.current
    if (!m) return
    const { world } = useParasiteStore.getState()
    for (let i = 0; i < cells; i++) {
      const c = world.cells[i]
      if (!c) {
        m.setMatrixAt(i, hideInstance(matrix))
        continue
      }
      const swell = c.pv ? 1 + 0.05 * Math.cbrt(c.pv.parasites) : 1
      orientInstance(matrix, c.pos, forward, identityUp, c.radius * swell)
      m.setMatrixAt(i, matrix)
      color.set(NICHE_DEFS[c.niche].color)
      if (c.state === 'lysed') color.lerp(new THREE.Color('#141a1f'), 0.75)
      else if (c.pv) color.lerp(new THREE.Color(c.pv.converting ? '#a78bfa' : '#ffffff'), 0.4)
      m.setColorAt(i, color)
    }
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={body} args={[undefined, undefined, cells]} frustumCulled={false}>
      <sphereGeometry args={[1, 20, 14]} />
      <meshPhysicalMaterial
        transparent
        opacity={0.16}
        roughness={0.5}
        transmission={0.4}
        thickness={2}
        depthWrite={false}
        side={THREE.DoubleSide}
      />
    </instancedMesh>
  )
}

/** Parasites inside vacuoles, laid out as rosettes. */
function VacuoleContents({ perCell = 6 }: { perCell?: number }) {
  const geometries = useAgentGeometries()
  const mesh = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])
  const dir = useMemo(() => new THREE.Vector3(), [])
  const pos = useMemo(() => new THREE.Vector3(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const capacity = 28 * perCell

  useFrame(() => {
    const m = mesh.current
    if (!m) return
    const { world } = useParasiteStore.getState()
    let k = 0
    for (const cell of world.cells) {
      if (!cell.pv || cell.state === 'lysed') continue
      const n = Math.min(cell.pv.parasites, perCell)
      const ring = cell.radius * 0.45
      for (let i = 0; i < n && k < capacity; i++, k++) {
        fibonacciDirection(i, Math.max(2, n), dir)
        pos.copy(dir).multiplyScalar(ring).add(new THREE.Vector3(cell.pos.x, cell.pos.y, cell.pos.z))
        // rosettes point their apical ends outward
        orientInstance(matrix, pos, dir, up, 0.75)
        m.setMatrixAt(k, matrix)
        color.set(cell.pv.converting ? STAGE_DEFS.bradyzoite.color : STAGE_DEFS.tachyzoite.color)
        m.setColorAt(k, color)
      }
    }
    for (let i = k; i < capacity; i++) m.setMatrixAt(i, hideInstance(matrix))
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh ref={mesh} args={[geometries.tachyzoite, undefined, capacity]} frustumCulled={false}>
      <meshStandardMaterial roughness={0.4} emissive="#2fae9a" emissiveIntensity={0.3} />
    </instancedMesh>
  )
}

/** Tissue cysts: 5 → 70 µm spheres with a thin glycosylated wall. */
function Cysts({ capacity = MAX_CYSTS }: { capacity?: number }) {
  const inner = useRef<THREE.InstancedMesh>(null)
  const wall = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  const color = useMemo(() => new THREE.Color(), [])
  const up = useMemo(() => new THREE.Vector3(0, 1, 0), [])
  const forward = useMemo(() => new THREE.Vector3(0, 0, 1), [])

  useFrame(() => {
    const a = inner.current
    const b = wall.current
    if (!a || !b) return
    const { world } = useParasiteStore.getState()
    const live = world.cysts.filter((c) => c.intact)
    for (let i = 0; i < capacity; i++) {
      const c = live[i]
      if (!c) {
        a.setMatrixAt(i, hideInstance(matrix))
        b.setMatrixAt(i, hideInstance(matrix))
        continue
      }
      const r = c.diameter / 2
      orientInstance(matrix, c.pos, forward, up, r)
      a.setMatrixAt(i, matrix)
      // the wall is <0.5 µm, so it is drawn as a thin shell just outside
      orientInstance(matrix, c.pos, forward, up, r + c.wall)
      b.setMatrixAt(i, matrix)
      color.set(NICHE_DEFS[c.niche].color).lerp(new THREE.Color(STAGE_DEFS.bradyzoite.color), 0.55)
      a.setColorAt(i, color)
    }
    a.instanceMatrix.needsUpdate = true
    b.instanceMatrix.needsUpdate = true
    if (a.instanceColor) a.instanceColor.needsUpdate = true
  })

  return (
    <>
      <instancedMesh ref={inner} args={[undefined, undefined, capacity]} frustumCulled={false}>
        <sphereGeometry args={[1, 20, 14]} />
        <meshStandardMaterial roughness={0.55} emissive="#4c2f7a" emissiveIntensity={0.3} transparent opacity={0.72} />
      </instancedMesh>
      <instancedMesh ref={wall} args={[undefined, undefined, capacity]} frustumCulled={false}>
        <sphereGeometry args={[1, 20, 14]} />
        <meshStandardMaterial
          color="#e9d8ff"
          transparent
          opacity={0.18}
          side={THREE.BackSide}
          depthWrite={false}
        />
      </instancedMesh>
    </>
  )
}

export function TissueScene() {
  return (
    <group scale={UNIT.tissue}>
      {/* tissue boundary, for a sense of the simulated volume */}
      <mesh>
        <sphereGeometry args={[TISSUE_RADIUS, 32, 20]} />
        <meshBasicMaterial color="#13303a" wireframe transparent opacity={0.1} />
      </mesh>
      <HostCells cells={28} />
      <VacuoleContents perCell={6} />
      <Cysts />
      <AgentSwarm filter={(a) => !a.mj || a.mj.phase !== 'vacuoleSealed'} />
      <TractionRings />
      <JunctionRings />
    </group>
  )
}
