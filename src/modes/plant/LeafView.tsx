import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { wake } from '../../rendering/renderDemand'
import { useSimStore } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import { SectionCameraRig } from './cellular/SectionCameraRig'
import { SCENE_HEIGHT, SCENE_WIDTH } from './leaf/geometry'
import { LeafSection } from './leaf/LeafSection'
import { leafReading } from './leaf/reading'
import { easeReading, type ShownLeaf } from './leaf/shown'
import { StomaPatch } from './leaf/StomaPatch'

/**
 * Leaf scale: where the water goes and the growth comes from.
 *
 * Left, the underside of a leaf face-on, its stomata opening and shutting with the simulated
 * conductance (`simStore.stomata`). Right, the leaf cut across: the water that evaporates inside and
 * leaves through the pores at the simulated flux, and the carbon dioxide that comes in the same way.
 */
export function LeafView() {
  const species = useSimStore((s) => s.species)
  const shown = useMemo<ShownLeaf>(() => ({ current: leafReading(useSimStore.getState(), useTimeStore.getState().speed), seconds: 0 }), [])

  // a lazy chunk: it may have come after a paused scene had settled
  useEffect(wake, [])

  // first, so the two pictures below draw this frame's leaf
  useFrame((_, delta) => {
    const { isPlaying, speed } = useTimeStore.getState()
    const dt = isPlaying ? Math.min(delta, 0.1) : 0
    easeReading(shown.current, leafReading(useSimStore.getState(), speed), dt)
    shown.seconds += dt
  })

  return (
    <group>
      <SectionCameraRig width={SCENE_WIDTH} height={SCENE_HEIGHT} />
      <StomaPatch species={species} shown={shown} />
      <LeafSection species={species} shown={shown} />
    </group>
  )
}
