import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { grownReach, POUR_RADIUS, sowProblem } from '../../../simulation/ecosystem/gardening'
import { motionTime } from '../../../rendering/motion'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { useToolStore } from '../../../stores/toolStore'
import { frontOf } from '../garden/soilVoxels'
import { sownSpecies } from './act'
import { listenToPointer, type Controls } from './pointer'

const FREE = '#8fe08f'
const TAKEN = '#ff6b5e'
const ROOTS = '#d9a66a'
const WATER = '#7cc4ff'
const DROPS = 26
/** How high the can is held, m. */
const CAN_HEIGHT = 1.3

/** Over everything and lit by nothing: a mark on the view, not a thing in the garden. */
const mark = { transparent: true, depthTest: false, depthWrite: false, fog: false, toneMapped: false } as const

function Ring({ radius, width = 0.04, color, opacity = 0.9 }: { radius: number; width?: number; color: string; opacity?: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={20}>
      <ringGeometry args={[radius - width, radius, 72]} />
      <meshBasicMaterial color={color} opacity={opacity} {...mark} />
    </mesh>
  )
}

/** What the tool in hand would do where the pointer is, and the pointer itself (`pointer.ts`). Macro and Garden. */
export function ToolCursor({ garden }: { garden: boolean }) {
  const get = useThree((s) => s.get)
  const grid = useSimStore((s) => s.ecosystem?.grid ?? null)
  const cut = usePlantViewStore((s) => s.gardenCut)
  const front = garden && grid ? frontOf(grid, cut) : Infinity
  const controls = useThree((s) => s.controls) as unknown as Controls | null
  useEffect(() => listenToPointer(get, controls, front), [get, controls, front])

  const tool = useToolStore((s) => s.tool)
  const aim = useToolStore((s) => s.aim)
  if (!aim) return null
  if (tool === 'look' || tool === 'fell') return aim.over && <Pointed id={aim.over} color={tool === 'fell' ? TAKEN : '#ffffff'} />
  if (!aim.spot || !grid) return null
  return (
    <group position={[aim.spot.x, 0.03, aim.spot.z]}>{tool === 'plant' ? <Ghost x={aim.spot.x} z={aim.spot.z} /> : <Pouring />}</group>
  )
}

/** A ring round the plant the tool is about. */
function Pointed({ id, color }: { id: string; color: string }) {
  const at = useSimStore((s) => s.plot.find((p) => p.id === id))
  if (!at) return null
  return (
    <group position={[at.x, 0.03, at.z]}>
      <Ring radius={0.6} width={0.07} color={color} />
    </group>
  )
}

/** The seedling to be, and how far it will reach when it is grown. Red where nothing can be sown. */
function Ghost({ x, z }: { x: number; z: number }) {
  const picked = useToolStore((s) => s.species)
  const species = useSimStore((s) => sownSpecies(picked, s.species))
  const taken = useSimStore((s) => sowProblem(s.plot, x, z) !== null)
  const reach = useMemo(() => grownReach(species), [species])
  const color = taken ? TAKEN : FREE
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={19}>
        <circleGeometry args={[reach.crown, 72]} />
        <meshBasicMaterial color={color} opacity={0.16} {...mark} />
      </mesh>
      <Ring radius={reach.crown} color={color} />
      <Ring radius={reach.roots} color={taken ? TAKEN : ROOTS} opacity={0.7} />
      <mesh position={[0, 0.17, 0]} renderOrder={21}>
        <cylinderGeometry args={[0.015, 0.02, 0.34, 8]} />
        <meshBasicMaterial color={color} opacity={0.9} {...mark} />
      </mesh>
      <mesh position={[0, 0.36, 0]} scale={[1, 0.5, 1]} renderOrder={21}>
        <sphereGeometry args={[0.09, 12, 8]} />
        <meshBasicMaterial color={color} opacity={0.9} {...mark} />
      </mesh>
    </>
  )
}

/** The patch a pour wets, and the water on its way down to it. */
function Pouring() {
  const pouring = useToolStore((s) => s.pouring)
  const drops = useRef<THREE.InstancedMesh>(null)
  const matrix = useMemo(() => new THREE.Matrix4(), [])
  useFrame(({ clock }) => {
    const mesh = drops.current
    if (!mesh) return
    const t = motionTime(clock.elapsedTime)
    for (let i = 0; i < DROPS; i++) {
      // a sunflower's spiral over the patch, each drop a little behind the one before it
      const r = POUR_RADIUS * 0.92 * Math.sqrt((i + 0.5) / DROPS)
      const a = i * 2.399963
      const fall = (t * 2.2 + i * 0.381966) % 1
      const spread = 0.35 + 0.65 * fall
      matrix.setPosition(Math.cos(a) * r * spread, CAN_HEIGHT * (1 - fall * fall), Math.sin(a) * r * spread)
      mesh.setMatrixAt(i, matrix)
    }
    mesh.instanceMatrix.needsUpdate = true
  })
  return (
    <>
      <mesh rotation={[-Math.PI / 2, 0, 0]} renderOrder={19}>
        <circleGeometry args={[POUR_RADIUS, 48]} />
        <meshBasicMaterial color={WATER} opacity={pouring ? 0.4 : 0.18} {...mark} />
      </mesh>
      <Ring radius={POUR_RADIUS} color={WATER} />
      {pouring && (
        <instancedMesh ref={drops} args={[undefined, undefined, DROPS]} frustumCulled={false} renderOrder={21}>
          <cylinderGeometry args={[0.008, 0.012, 0.12, 5]} />
          <meshBasicMaterial color={WATER} opacity={0.85} {...mark} />
        </instancedMesh>
      )}
    </>
  )
}
