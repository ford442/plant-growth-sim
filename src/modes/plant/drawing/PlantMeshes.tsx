import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import type * as THREE from 'three'
import { describeRenderer } from '../../../rendering'
import { QUALITY, qualityDetail } from '../../../rendering/quality'
import { useQualityStore } from '../../../stores/qualityStore'
import { createBarkDepthMaterial } from './barkMaterial'
import type { MorphedPlant } from './MorphedPlant'
import { PlantLayers, type PlantDetail } from './PlantLayers'
import type { PlantColors } from './plantColors'
import { plantsReceiveShadows } from './plantShadows'
import { useBarkMaterial } from './useBarkMaterial'

const ALWAYS_RECEIVE = typeof window !== 'undefined' && plantsReceiveShadows(window.location.search)

interface Props {
  plant: MorphedPlant
  detail: PlantDetail
  colors: PlantColors
  /** From `useLeafMaterial`, which the view calls: it outlives these meshes. */
  leafMaterial: THREE.Material
  /** Hands the layers to the view, whose one `useFrame` keeps them up to date (null on unmount). */
  onLayers: (layers: PlantLayers | null) => void
}

/** One plant's branches, leaves and flowers. Meshes only: no frame callback; the quality tier is its one subscription. */
export function PlantMeshes({ plant, detail, colors, leafMaterial, onLayers }: Props) {
  const quality = useQualityStore((s) => s.quality)
  const drawn = qualityDetail(detail, quality)
  const receive = ALWAYS_RECEIVE || QUALITY[quality].plantShadows
  const layers = useMemo(() => new PlantLayers(plant, drawn), [plant, drawn])
  const bark = useBarkMaterial(colors, plant.twigRadius)
  const classicRenderer = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  useLayoutEffect(() => {
    if (!receive) return
    const meshes = [layers.branches, layers.leaves, ...(layers.flowers ? [layers.flowers] : [])]
    for (const mesh of meshes) mesh.receiveShadow = true
    const caster = classicRenderer ? createBarkDepthMaterial() : null
    if (caster) layers.branches.customDepthMaterial = caster
    return () => {
      for (const mesh of meshes) mesh.receiveShadow = false
      delete layers.branches.customDepthMaterial
      caster?.dispose()
    }
  }, [layers, classicRenderer, receive])
  useEffect(() => {
    onLayers(layers)
    return () => {
      onLayers(null)
      layers.dispose()
    }
  }, [layers, onLayers])

  return (
    <>
      <primitive key={`b:${layers.branches.uuid}`} object={layers.branches}>
        <primitive object={bark.material} attach="material" />
      </primitive>
      <primitive key={`l:${layers.leaves.uuid}`} object={layers.leaves}>
        <primitive object={leafMaterial} attach="material" />
      </primitive>
      {layers.flowers && <primitive key={`f:${layers.flowers.uuid}`} object={layers.flowers} />}
    </>
  )
}
