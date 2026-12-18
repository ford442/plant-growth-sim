import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { useSimStore } from '../stores/simStore'
import { SPECIES_LSYSTEMS } from '../simulation/LSystem'
import { morphFactor, stageOf } from '../simulation/LSystemMorph'
import { focusSeed } from '../simulation/plot'
import { SCALE_CAMERA, type ViewScale } from '../simulation/scales'
import { BedView } from './plant/BedView'
import { CellularView } from './CellularView'
import { getMorphedPlant, type MorphedPlant } from './plant/MorphedPlant'
import { heroScale } from './plant/heroScale'
import { LEAF_PBR, STEM_PBR, plantColors } from './plant/plantColors'
import { useLeafNodeMaterial } from './plant/useLeafNodeMaterial'
import { useViewedRecord, viewedProgressNow } from './plant/viewedHistory'
import { SoilView } from './soil/SoilView'
import type { SoilOverlay } from './soil/palette'

interface Props {
  scale: ViewScale
  /** Field shown on the soil slice in the Roots view. */
  soilOverlay?: SoilOverlay
  /** Animate water moving soil → root → stem in the Roots view. */
  soilFlow?: boolean
}

/**
 * Puts the shared camera where `SCALE_CAMERA` says for this scale: position, fov and
 * near/far (orbit target + limits are props on <OrbitControls/> in App). Rendered
 * before the view, so a view's own rig (the cellular one refits the distance) runs after it.
 */
function PlantCameraRig({ scale }: { scale: ViewScale }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera
  useEffect(() => {
    const c = SCALE_CAMERA[scale]
    camera.position.set(...c.position)
    camera.fov = c.fov
    camera.near = c.near
    camera.far = c.far
    camera.updateProjectionMatrix()
  }, [camera, scale])
  return null
}

// Both layers are re-posed in place every frame by <ArchitectureView/> (see
// MorphedPlant), so they are culled by nothing: their bounds are changing.
function Branches({ plant, color }: { plant: MorphedPlant; color: string }) {
  // One instanced cylinder per L-system segment (see plant/branchMatrix.ts).
  return (
    <instancedMesh
      key={plant.key}
      args={[undefined, undefined, plant.segmentCount]}
      frustumCulled={false}
      castShadow
    >
      <primitive object={plant.branchMatrices} attach="instanceMatrix" />
      {/* shared between plants, so a primitive: R3F must not dispose it on unmount */}
      <primitive object={plant.branchGeometry} attach="geometry" />
      <meshStandardMaterial color={color} {...STEM_PBR} />
    </instancedMesh>
  )
}

interface LeavesProps {
  plant: MorphedPlant
  /** Colour for the standard material (already tinted for water stress). */
  color: string
  /** The TSL node material when the renderer supports it and it has loaded; otherwise null. */
  nodeMaterial: THREE.Material | null
}

function Leaves({ plant, color, nodeMaterial }: LeavesProps) {
  return (
    <instancedMesh
      key={plant.key}
      args={[undefined, undefined, plant.leafCount]}
      frustumCulled={false}
      castShadow
    >
      <primitive object={plant.leafMatrices} attach="instanceMatrix" />
      {/* shared between plants, so a primitive: R3F must not dispose it on unmount */}
      <primitive object={plant.leafGeometry} attach="geometry" />
      {nodeMaterial ? (
        // owned (and disposed) by useLeafNodeMaterial, which outlives this re-keyed mesh
        <primitive object={nodeMaterial} attach="material" />
      ) : (
        <meshStandardMaterial color={color} side={THREE.DoubleSide} {...LEAF_PBR} />
      )}
    </instancedMesh>
  )
}

function ArchitectureView({ ground = true }: { ground?: boolean }) {
  // a day picked on the timeline scrubber replaces the live plant here (viewing only; the sim runs on)
  const viewed = useViewedRecord()
  const liveSpecies = useSimStore((s) => s.species)
  // the focused individual's seed: the leaves drawn here are the ones the bed draws for it
  const liveSeed = useSimStore(focusSeed)
  // whole iteration only: React re-renders when the stage steps, not per tick
  const liveStage = useSimStore((s) => s.lsystemIterations)
  const liveHeight = useSimStore((s) => s.height)
  const liveWater = useSimStore((s) => s.waterStatus)
  const species = viewed?.species ?? liveSpecies
  const seed = viewed?.seed ?? liveSeed
  const stage = viewed ? stageOf(viewed.lsystemProgress) : liveStage
  const height = viewed?.height ?? liveHeight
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

  useFrame((state) => {
    // Growth is read from the sim every frame, so it follows play/pause, speed
    // and the weather-driven growth rate exactly. Clamped: if the sim stepped to
    // the next iteration a frame before React re-rendered, this still shows the
    // end of the morph it holds rather than jumping back.
    plant.setMorph(morphFactor(viewedProgressNow(), plant.stage))

    if (!group.current) return
    const t = state.clock.elapsedTime
    const sway = Math.sin(t * 1.2) * 0.015 * Math.min(wind, 8)
    group.current.rotation.z = sway
    group.current.rotation.x = Math.sin(t * 0.7) * 0.008 * wind
  })

  // scale whole plant by current height for growth feel
  const scale = heroScale(height)

  // slight color shift when water stressed (one rule, shared with the bed and the GLB export)
  const { stem: stemColor, leaf: leafColor, healthyLeaf } = plantColors(def, waterStatus)

  // TSL leaf (WebGPURenderer only, see docs/design/webgpu-tsl.md). It does its own
  // water-stress tint continuously, so it takes the species colour, not `leafColor`.
  const nodeLeaf = useLeafNodeMaterial(healthyLeaf)

  return (
    <group ref={group} scale={[scale, scale, scale]} position={[0, 0, 0]}>
      <Branches plant={plant} color={stemColor} />
      <Leaves plant={plant} color={leafColor} nodeMaterial={nodeLeaf?.material ?? null} />
      {/* ground disk (left out over the soil slice, which it would hide) */}
      {ground && (
        <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]} receiveShadow>
          <circleGeometry args={[3.5, 48]} />
          <meshStandardMaterial color="#1a2a1a" roughness={0.95} />
        </mesh>
      )}
    </group>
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
