import { useEffect, useLayoutEffect, useMemo } from 'react'
import { useThree } from '@react-three/fiber'
import type * as THREE from 'three'
import { describeRenderer } from '../../../rendering'
import { qualityDetail } from '../../../rendering/quality'
import { useQualityStore } from '../../../stores/qualityStore'
import { createBarkDepthMaterial } from './barkMaterial'
import { createLeafMaterial } from './leafMaterial'
import type { MorphedPlant } from './MorphedPlant'
import { PlantLayers, type PlantDetail } from './PlantLayers'
import type { PlantColors } from './plantColors'
import { plantsReceiveShadows } from './plantShadows'
import { useBarkMaterial } from './useBarkMaterial'

const RECEIVE_SHADOWS = typeof window !== 'undefined' && plantsReceiveShadows(window.location.search)

interface Props {
  plant: MorphedPlant
  detail: PlantDetail
  colors: PlantColors
  /** The TSL leaf when the view has one loaded; otherwise the classic one (`leafMaterial.ts`) in `colors.leaf`. */
  leafMaterial?: THREE.Material | null | undefined
  /** Hands the layers to the view, whose one `useFrame` keeps them up to date (null on unmount). */
  onLayers: (layers: PlantLayers | null) => void
}

/** One plant's branches, leaves and flowers. Meshes only: no frame callback; the quality tier is its one subscription. */
export function PlantMeshes({ plant, detail, colors, leafMaterial = null, onLayers }: Props) {
  const drawn = qualityDetail(detail, useQualityStore((s) => s.quality))
  const layers = useMemo(() => new PlantLayers(plant, drawn), [plant, drawn])
  const bark = useBarkMaterial(colors, plant.twigRadius)
  // built once; later colours are set on it
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const classic = useMemo(() => createLeafMaterial(colors.leaf), [])
  useEffect(() => () => classic.dispose(), [classic])
  useLayoutEffect(() => void classic.color.set(colors.leaf), [classic, colors.leaf])
  const classicRenderer = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  useLayoutEffect(() => {
    if (!RECEIVE_SHADOWS) return
    for (const mesh of [layers.branches, layers.leaves, layers.flowers]) if (mesh) mesh.receiveShadow = true
    if (!classicRenderer) return
    const caster = createBarkDepthMaterial()
    layers.branches.customDepthMaterial = caster
    return () => {
      delete layers.branches.customDepthMaterial
      caster.dispose()
    }
  }, [layers, classicRenderer])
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
        <primitive object={leafMaterial ?? classic} attach="material" />
      </primitive>
      {layers.flowers && <primitive key={`f:${layers.flowers.uuid}`} object={layers.flowers} />}
    </>
  )
}
