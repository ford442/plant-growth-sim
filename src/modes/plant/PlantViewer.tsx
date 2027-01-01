import { Suspense, lazy, useCallback, useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'
import { useAdaptiveLod } from '../../rendering/lod/useAdaptiveLod'
import { motionTime } from '../../rendering/motion'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { useSimStore } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import { SPECIES_PLANS } from '../../simulation/architecture/species'
import { morphFactor, stageOf } from '../../simulation/LSystemMorph'
import { SOIL_WIDTH } from '../../simulation/SoilField'
import { focusSeed } from '../../simulation/plot'
import type { ViewScale } from '../../simulation/scales'
import { GardenView } from './garden/GardenView'
import { BedView } from './drawing/BedView'
import { CellularView } from './CellularView'
import { getMorphedPlant } from './drawing/MorphedPlant'
import { GroundLayer } from './drawing/GroundLayer'
import { PlantCameraRig } from './drawing/PlantCameraRig'
import { HERO_DETAIL, createView, readView, type PlantLayers } from './drawing/PlantLayers'
import { PlantMeshes } from './drawing/PlantMeshes'
import { RainLayer } from './drawing/RainLayer'
import { heroScale } from './drawing/heroScale'
import { heroSway } from './drawing/heroSway'
import { seasonLook } from './drawing/leafAppearance'
import { LeafLitter } from './drawing/LeafLitter'
import { airNow, type LitterLayer } from './drawing/litterLayer'
import { WILT, plantColors, woodState } from './drawing/plantColors'
import { PLANT_LOD } from './drawing/plantLod'
import { plantSun } from './drawing/plantSun'
import { plantSceneBounds } from './drawing/sceneBounds'
import { useLeafMaterial } from './drawing/useLeafMaterial'
import { useViewedRecord, viewedPhenologyNow, viewedProgressNow, viewedRecordNow } from './drawing/viewedHistory'
import { SoilView } from './soil/SoilView'
import type { SoilOverlay } from './soil/palette'

/** A chunk of its own, fetched when the view is opened: the first load has no room to spare (`e2e/network.spec.ts`). */
const LeafView = lazy(() => import('./LeafView').then((module) => ({ default: module.LeafView })))

interface Props {
  scale: ViewScale
  /** Field shown on the soil slice in the Roots view. */
  soilOverlay?: SoilOverlay
  /** Animate water moving soil → root → stem → leaf → air in the Roots view. */
  soilFlow?: boolean
}

/** Rain falls over the plant and a little round it, however big it has grown. */
const plantRadius = () => (plantSceneBounds.isEmpty() ? 1.4 : Math.max(1.4, 1.3 * plantSceneBounds.max.y))
const sliceRadius = () => SOIL_WIDTH / 2

function ArchitectureView({ ground = true }: { ground?: boolean }) {
  // a day picked on the timeline scrubber replaces the live plant here (viewing only; the sim runs on)
  const viewed = useViewedRecord()
  const liveSpecies = useSimStore((s) => s.species)
  // the focused individual's seed: the leaves drawn here are the ones the bed draws for it
  const liveSeed = useSimStore(focusSeed)
  // whole iteration only: React re-renders when the stage steps, not per tick
  const liveStage = useSimStore((s) => s.lsystemIterations)
  const liveWater = useSimStore((s) => s.waterStatus)
  const liveWood = useSimStore((s) => woodState(s.phenology))
  const species = viewed?.species ?? liveSpecies
  const seed = viewed?.seed ?? liveSeed
  const stage = viewed ? stageOf(viewed.lsystemProgress) : liveStage
  const waterStatus = viewed?.waterStatus ?? liveWater
  const wood = viewed ? woodState(viewed.phenology) : liveWood

  const def = SPECIES_PLANS[species] ?? SPECIES_PLANS.sunflower

  // The expensive part — L-system strings, lineage, geometry — runs once per
  // iteration step and is shared by every plant on screen. Growth *between*
  // steps is a cheap re-pose of that geometry in useFrame below.
  const plant = useMemo(() => {
    const p = getMorphedPlant(species, stage, seed)
    p.setMorph(morphFactor(viewedProgressNow(), p.stage), plantSun.current.direction)
    return p
  }, [species, stage, seed])

  // gentle sway from wind
  const group = useRef<THREE.Group>(null)
  const wind = useSimStore((s) => s.weather.wind)

  const layers = useRef<PlantLayers | null>(null)
  const keepLayers = useCallback((l: PlantLayers | null) => void (layers.current = l), [])
  const litter = useRef<LitterLayer | null>(null)
  const keepLitter = useCallback((l: LitterLayer | null) => void (litter.current = l), [])
  const view = useMemo(createView, [])

  // the camera rig and the shadow frustum follow this box; leave none behind
  useEffect(() => () => void plantSceneBounds.makeEmpty(), [])

  useFrame((state, dt) => {
    // Growth is read from the sim every frame, so it follows play/pause, speed
    // and the weather-driven growth rate exactly. Clamped: if the sim stepped to
    // the next iteration a frame before React re-rendered, this still shows the
    // end of the morph it holds rather than jumping back.
    plant.setMorph(morphFactor(viewedProgressNow(), plant.stage), plantSun.current.direction)

    if (!group.current) return
    // the drawn plant is exactly as tall as the sim says, whatever its geometry measures (heroScale.ts)
    const scale = heroScale(species, viewedRecordNow()?.height ?? useSimStore.getState().height, plant.top)
    group.current.scale.setScalar(scale)
    plantSceneBounds.min.copy(plant.bounds.min).multiplyScalar(scale)
    plantSceneBounds.max.copy(plant.bounds.max).multiplyScalar(scale)

    heroSway(motionTime(state.clock.elapsedTime), wind, group.current.rotation)

    // last: what this camera sees of the pose above
    group.current.updateWorldMatrix(true, false)
    readView(view, state.camera as THREE.PerspectiveCamera, state.size.height)
    view.sun.fromArray(plantSun.current.direction)
    const look = seasonLook(species, viewedPhenologyNow())
    layers.current?.update(view, group.current.matrixWorld, PLANT_LOD[usePlantViewStore.getState().lodTier], look)
    const { climate, weather } = useSimStore.getState()
    const moving = useTimeStore.getState().isPlaying ? dt : 0
    litter.current?.update(moving, viewed ? climate.day - useSimStore.getState().time + viewed.day : climate.day, plant, group.current.matrixWorld, look, airNow(weather.wind))
  })

  // slight color shift when water stressed (one rule, shared with the bed and the GLB export)
  const wilted = waterStatus < WILT
  const colors = useMemo(() => plantColors(def, wilted ? 0 : 1, wood), [def, wilted, wood])

  // it does its own water-stress tint continuously, so it takes the species colour, not `colors.leaf`
  const leaf = useLeafMaterial(colors.healthyLeaf)

  return (
    <>
      <group ref={group}>
        <PlantMeshes plant={plant} detail={HERO_DETAIL} colors={colors} leafMaterial={leaf.material} onLayers={keepLayers} />
      </group>
      {ground && <LeafLitter plant={plant} owner={`${species}:${seed}:${viewed?.day ?? 'live'}`} onLitter={keepLitter} />}
      {/* (left out over the soil slice, which it would hide) */}
      {ground && <GroundLayer aroundFocus />}
      {ground && <RainLayer radius={plantRadius} />}
    </>
  )
}

/** The plant above ground and the soil slice it draws on below. */
function RootsView({ overlay, flow }: { overlay: SoilOverlay; flow: boolean }) {
  return (
    <group>
      <ArchitectureView ground={false} />
      <SoilView overlay={overlay} flow={flow} />
      {/* over the strip of ground the slice shows; what lands feeds the wetting front below */}
      <RainLayer radius={sliceRadius} depth={0.12} />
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
      {scale === 'garden' && <GardenView />}
      {scale === 'architecture' && <ArchitectureView />}
      {scale === 'leaf' && (
        <Suspense fallback={null}>
          <LeafView />
        </Suspense>
      )}
      {scale === 'cellular' && <CellularView />}
      {scale === 'roots' && <RootsView overlay={soilOverlay} flow={soilFlow} />}
    </group>
  )
}
