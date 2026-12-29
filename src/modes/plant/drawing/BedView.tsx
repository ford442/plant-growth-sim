import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { motionTime } from '../../../rendering/motion'
import { SPECIES_PLANS } from '../../../simulation/architecture/species'
import { morphFactor, stageOf } from '../../../simulation/LSystemMorph'
import type { Individual } from '../../../simulation/plot'
import { RainLayer } from './RainLayer'
import { seasonLook } from './leafAppearance'
import { LeafLitter } from './LeafLitter'
import { airNow, type LitterLayer } from './litterLayer'
import { getMorphedPlant, type MorphedPlant } from './MorphedPlant'
import { BED_DETAIL, createView, readView, type PlantLayers } from './PlantLayers'
import { PlantMeshes } from './PlantMeshes'
import { bedMagnification, heroScale } from './heroScale'
import { WILT, plantColors, woodState } from './plantColors'
import { PLANT_LOD } from './plantLod'
import { lightFor, plantSun } from './plantSun'
import { plantSceneBounds } from './sceneBounds'
import { useLeafNodeMaterial } from './useLeafNodeMaterial'

/**
 * What React needs to re-render for: who is in the bed (and which seed each grows
 * from), their whole L-system stage and whether they are wilting. A string, so the
 * selector only fires when it changes — growth between stages is a re-pose in the
 * one useFrame below.
 */
function bedKey(s: { plot: Individual[]; focusId: string }): string {
  return (
    s.focusId +
    '|' +
    s.plot.map((p) => `${p.id}:${p.species}:${p.seed}:${stageOf(p.lsystemProgress)}:${p.waterStatus < WILT ? 1 : 0}:${woodState(p.phenology)}`).join('|')
  )
}

interface BedPlantProps {
  ind: Individual
  plant: MorphedPlant
  focused: boolean
  group: (id: string, g: THREE.Group | null) => void
  layers: (id: string, l: PlantLayers | null) => void
  litter: (id: string, l: LitterLayer | null) => void
}

/** Meshes only: no store subscription of its own, and no frame callback but the TSL leaf's (node renderers). */
function BedPlant({ ind, plant, focused, group, layers, litter }: BedPlantProps) {
  const wilted = ind.waterStatus < WILT
  const wood = woodState(ind.phenology)
  const colors = useMemo(() => plantColors(SPECIES_PLANS[ind.species], wilted ? 0 : 1, wood), [ind.species, wilted, wood])
  const nodeLeaf = useLeafNodeMaterial(colors.healthyLeaf, ind.id)
  const onLayers = useCallback((l: PlantLayers | null) => layers(ind.id, l), [layers, ind.id])
  const onLitter = useCallback((l: LitterLayer | null) => litter(ind.id, l), [litter, ind.id])
  const setFocus = useSimStore((s) => s.setFocus)
  return (
    <>
      <LeafLitter plant={plant} owner={`${ind.id}:${ind.species}:${ind.seed}`} onLitter={onLitter} />
      <group position={[ind.x, 0, ind.z]}>
        <group ref={(g) => group(ind.id, g)} rotation={[0, ind.yaw, 0]}>
          <PlantMeshes plant={plant} detail={BED_DETAIL} colors={colors} leafMaterial={nodeLeaf?.material} onLayers={onLayers} />
        </group>
        {/* click target (the instanced meshes' bounds move every frame, so they are not picked) */}
        <mesh
          position={[0, 0.6, 0]}
          userData={{ noExport: true }}
          onClick={(e) => {
            e.stopPropagation()
            setFocus(ind.id)
          }}
        >
          <cylinderGeometry args={[0.7, 0.7, 1.2, 12]} />
          <meshBasicMaterial transparent opacity={0} depthWrite={false} />
        </mesh>
        {focused && (
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} userData={{ noExport: true }}>
            <ringGeometry args={[0.75, 0.88, 48]} />
            <meshBasicMaterial color="#8fe08f" transparent opacity={0.8} />
          </mesh>
        )}
      </group>
    </>
  )
}

function keep<T>(map: Map<string, T>, id: string, value: T | null): void {
  if (value) map.set(id, value)
  else map.delete(id)
}

interface BedViewProps {
  /** Draw the disk the bed stands on. */
  ground?: boolean
  /** Plants nearer to the front than this (metres, +z) are left out: the garden view cuts them away with their soil. */
  front?: number
}

/** Rain falls on the whole disk. */
const bedRadius = () => 6

/** Add a plant at its place in the bed to the scene box. Its yaw is covered by using its reach in every direction. */
function growBounds(b: THREE.Box3, scale: number, at: { x: number; z: number }): void {
  const reach = Math.hypot(Math.max(-b.min.x, b.max.x), Math.max(-b.min.z, b.max.z)) * scale
  const { min, max } = plantSceneBounds
  min.x = Math.min(min.x, at.x - reach)
  max.x = Math.max(max.x, at.x + reach)
  min.z = Math.min(min.z, at.z - reach)
  max.z = Math.max(max.z, at.z + reach)
  min.y = Math.min(min.y, b.min.y * scale)
  max.y = Math.max(max.y, b.max.y * scale)
}

/**
 * Macro: the whole bed. One component and **one** frame callback for every
 * individual: it re-poses each plant's shared morph from that individual's own
 * progress, scales it to its own height, sways the lot from `weather.wind`, and has each
 * plant's layers redraw what the camera can see of it.
 *
 * Also the plants of the garden view, which brings its own ground.
 */
export function BedView({ ground = true, front = Infinity }: BedViewProps = {}) {
  const key = useSimStore(bedKey)
  const groups = useRef(new Map<string, THREE.Group>())
  const layers = useRef(new Map<string, PlantLayers>())
  const litter = useRef(new Map<string, LitterLayer>())
  const view = useMemo(createView, [])
  const light = useMemo<[number, number, number]>(() => [0, 1, 0], [])

  // re-derived only when the key changes (membership, stage, wilt or focus)
  const entries = useMemo(() => {
    void key
    const { plot, focusId } = useSimStore.getState()
    // one interpretation per individual (species + its own seed), shared with the focused plant's architecture view
    return plot.map((ind) => ({
      ind,
      plant: getMorphedPlant(ind.species, stageOf(ind.lsystemProgress), ind.seed),
      focused: ind.id === focusId,
    }))
  }, [key])

  const keepGroup = useCallback((id: string, g: THREE.Group | null) => keep(groups.current, id, g), [])
  const keepLayers = useCallback((id: string, l: PlantLayers | null) => keep(layers.current, id, l), [])

  const keepLitter = useCallback((id: string, l: LitterLayer | null) => keep(litter.current, id, l), [])

  // the shadow frustum follows this box; leave none behind
  useEffect(() => () => void plantSceneBounds.makeEmpty(), [])

  useFrame((state, dt) => {
    const { plot, weather, climate } = useSimStore.getState()
    const lod = PLANT_LOD[usePlantViewStore.getState().lodTier]
    const t = motionTime(state.clock.elapsedTime)
    const wind = Math.min(weather.wind, 8)
    readView(view, state.camera as THREE.PerspectiveCamera, state.size.height)
    view.sun.fromArray(plantSun.current.direction)
    const air = airNow(weather.wind)
    const moving = useTimeStore.getState().isPlaying ? dt : 0
    plantSceneBounds.makeEmpty()
    for (let i = 0; i < plot.length; i++) {
      const ind = plot[i]
      const entry = entries[i]
      const g = groups.current.get(ind.id)
      if (!g || !entry || entry.ind.id !== ind.id) continue
      const stands = ind.z <= front
      if (g.parent) g.parent.visible = stands
      if (!stands) continue
      const { plant } = entry
      plant.setMorph(morphFactor(ind.lsystemProgress, plant.stage), lightFor(ind.yaw, light))
      const scale = heroScale(ind.species, ind.height, plant.top) * bedMagnification(ind.height)
      g.scale.setScalar(scale)
      growBounds(plant.bounds, scale, ind)
      const phase = (ind.seed % 628) / 100
      g.rotation.z = Math.sin(t * 1.2 + phase) * 0.015 * wind
      g.rotation.x = Math.sin(t * 0.7 + phase) * 0.008 * wind
      g.updateWorldMatrix(true, false)
      const look = seasonLook(ind.species, ind.phenology)
      layers.current.get(ind.id)?.update(view, g.matrixWorld, lod, look)
      litter.current.get(ind.id)?.update(moving, climate.day, plant, g.matrixWorld, look, air)
    }
  })

  return (
    <group name="bed">
      {entries.map((e) => (
        <BedPlant key={e.ind.id} ind={e.ind} plant={e.plant} focused={e.focused} group={keepGroup} layers={keepLayers} litter={keepLitter} />
      ))}
      {ground && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <circleGeometry args={[6.5, 64]} />
          <meshStandardMaterial color="#1a2a1a" roughness={0.95} />
        </mesh>
      )}
      <RainLayer radius={bedRadius} />
    </group>
  )
}
