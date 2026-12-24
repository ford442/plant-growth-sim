import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import type { MorphedPlant } from './MorphedPlant'
import { PlantLayers, type PlantDetail } from './PlantLayers'
import { LEAF_PBR, type PlantColors } from './plantColors'
import { useBarkMaterial } from './useBarkMaterial'

interface Props {
  plant: MorphedPlant
  detail: PlantDetail
  colors: PlantColors
  /** The TSL leaf when the view has one loaded; otherwise a standard material in `colors.leaf`. */
  leafMaterial?: THREE.Material | null
  /** Hands the layers to the view, whose one `useFrame` keeps them up to date (null on unmount). */
  onLayers: (layers: PlantLayers | null) => void
}

/** One plant's branches and leaves. Meshes only: no frame callback and no store subscription. */
export function PlantMeshes({ plant, detail, colors, leafMaterial = null, onLayers }: Props) {
  const layers = useMemo(() => new PlantLayers(plant, detail), [plant, detail])
  const bark = useBarkMaterial(colors, plant.twigRadius)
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
        {leafMaterial ? (
          <primitive object={leafMaterial} attach="material" />
        ) : (
          <meshStandardMaterial color={colors.leaf} side={THREE.DoubleSide} {...LEAF_PBR} />
        )}
      </primitive>
    </>
  )
}
