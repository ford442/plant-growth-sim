import { useEffect, useLayoutEffect, useMemo } from 'react'
import type * as THREE from 'three'
import { qualityDetail } from '../../rendering/quality'
import { useQualityStore } from '../../stores/qualityStore'
import { createLeafMaterial } from './leafMaterial'
import type { MorphedPlant } from './MorphedPlant'
import { PlantLayers, type PlantDetail } from './PlantLayers'
import type { PlantColors } from './plantColors'
import { useBarkMaterial } from './useBarkMaterial'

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
