import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import { useAdaptiveLod } from '../rendering/lod/useAdaptiveLod'
import { usePlantViewStore } from '../stores/plantViewStore'
import { useSimStore } from '../stores/simStore'
import { SPECIES_LSYSTEMS } from '../simulation/LSystem'
import { morphFactor, stageOf } from '../simulation/LSystemMorph'
import { focusSeed } from '../simulation/plot'
import type { ViewScale } from '../simulation/scales'
import { BedView } from './plant/BedView'
import { CellularView } from './CellularView'
import { getMorphedPlant } from './plant/MorphedPlant'
import { PlantCameraRig } from './plant/PlantCameraRig'
import { HERO_DETAIL, createView, readView, type PlantLayers } from './plant/PlantLayers'
import { PlantMeshes } from './plant/PlantMeshes'
import { heroScale } from './plant/heroScale'
import { WILT, plantColors } from './plant/plantColors'
import { PLANT_LOD } from './plant/plantLod'
import { plantSceneBounds } from './plant/sceneBounds'
import { useLeafNodeMaterial } from './plant/useLeafNodeMaterial'
import { useViewedRecord, viewedProgressNow, viewedRecordNow } from './plant/viewedHistory'
import { SoilView } from './soil/SoilView'
import type { SoilOverlay } from './soil/palette'

interface Props {
  scale: ViewScale
  /** Field shown on the soil slice in the Roots view. */
  soilOverlay?: SoilOverlay
  /** Animate water moving soil → root → stem in the Roots view. */
  soilFlow?: boolean
}

function ArchitectureView({ ground = true }: { ground?: boolean }) {
  // a day picked on the timeline scrubber replaces the live plant here (viewing only; the sim runs on)
  const viewed = useViewedRecord()
  const liveSpecies = useSimStore((s) => s.species)
  // the focused individual's seed: the leaves drawn here are the ones the bed draws for it
  const liveSeed = useSimStore(focusSeed)
  // whole iteration only: React re-renders when the stage steps, not per tick
  const liveStage = useSimStore((s) => s.lsystemIterations)
  const liveWater = useSimStore((s) => s.waterStatus)
  const species = viewed?.species ?? liveSpecies
  const seed = viewed?.seed ?? liveSeed
  const stage = viewed ? stageOf(viewed.lsystemProgress) : liveStage
  const waterStatus = viewed?.waterStatus ?? liveWater

  const def = SPECIES_LSYSTEMS[species] ?? SPECIES_LSYSTEMS.sunflower

  // The expensive part — L-system strings, lineage, geometry — runs once per
  // iteration step and is shared by every plant on screen. Growth *between*
  // steps is a cheap re-pose of that geometry in useFrame below.
  const plant = useMemo(() => {
    const p = getMorphedPlant(species, stage, seed)
    p.setMorph(morphFactor(viewedProgressNow(), p.stage))
    return p
  }, [species, stage, seed])

  // gentle sway from wind
  const group = useRef<THREE.Group>(null)
  const wind = useSimStore((s) => s.weather.wind)

  const layers = useRef<PlantLayers | null>(null)
  const keepLayers = useCallback((l: PlantLayers | null) => void (layers.current = l), [])
  const view = useMemo(createView, [])

  // the camera rig and the shadow frustum follow this box; leave none behind
  useEffect(() => () => void plantSceneBounds.makeEmpty(), [])

  useFrame((state) => {
    // Growth is read from the sim every frame, so it follows play/pause, speed
    // and the weather-driven growth rate exactly. Clamped: if the sim stepped to
    // the next iteration a frame before React re-rendered, this still shows the
    // end of the morph it holds rather than jumping back.
    plant.setMorph(morphFactor(viewedProgressNow(), plant.stage))

    if (!group.current) return
    // the drawn plant is exactly as tall as the sim says, whatever its geometry measures (heroScale.ts)
    const scale = heroScale(species, viewedRecordNow()?.height ?? useSimStore.getState().height, plant.top)
    group.current.scale.setScalar(scale)
    plantSceneBounds.min.copy(plant.bounds.min).multiplyScalar(scale)
    plantSceneBounds.max.copy(plant.bounds.max).multiplyScalar(scale)

    const t = state.clock.elapsedTime
    const sway = Math.sin(t * 1.2) * 0.015 * Math.min(wind, 8)
    group.current.rotation.z = sway
    group.current.rotation.x = Math.sin(t * 0.7) * 0.008 * wind

    // last: what this camera sees of the pose above
    group.current.updateWorldMatrix(true, false)
    readView(view, state.camera as THREE.PerspectiveCamera, state.size.height)
    layers.current?.update(view, group.current.matrixWorld, PLANT_LOD[usePlantViewStore.getState().lodTier])
  })

  // slight color shift when water stressed (one rule, shared with the bed and the GLB export)
  const wilted = waterStatus < WILT
  const colors = useMemo(() => plantColors(def, wilted ? 0 : 1), [def, wilted])

  // TSL leaf (WebGPURenderer only, see docs/design/webgpu-tsl.md). It does its own
  // water-stress tint continuously, so it takes the species colour, not `colors.leaf`.
  const nodeLeaf = useLeafNodeMaterial(colors.healthyLeaf)

  return (
    <>
      <group ref={group}>
        <PlantMeshes plant={plant} detail={HERO_DETAIL} colors={colors} leafMaterial={nodeLeaf?.material} onLayers={keepLayers} />
      </group>
      {/* ground disk (left out over the soil slice, which it would hide) */}
      {ground && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
          <circleGeometry args={[3.5, 48]} />
          <meshStandardMaterial color="#1a2a1a" roughness={0.95} />
        </mesh>
      )}
    </>
  )
}

/** The plant above ground and the soil slice it draws on below. */
function RootsView({ overlay, flow }: { overlay: SoilOverlay; flow: boolean }) {
  return (
    <group>
      <ArchitectureView ground={false} />
      <SoilView overlay={overlay} flow={flow} />
    </group>
  )
}

// The simulation tick lives in <SimClock /> (outside the Canvas, shared by every mode).
export function PlantViewer({ scale, soilOverlay = 'moisture', soilFlow = true }: Props) {
  useAdaptiveLod(usePlantViewStore)
  // GLB export does not read this scene graph (see plantExport.ts): it rebuilds the focused plant from the sim.
  return (
    <group name="plant-scene">
      <PlantCameraRig scale={scale} />
      {scale === 'macro' && <BedView />}
      {scale === 'architecture' && <ArchitectureView />}
      {scale === 'cellular' && <CellularView />}
      {scale === 'roots' && <RootsView overlay={soilOverlay} flow={soilFlow} />}
    </group>
  )
}
