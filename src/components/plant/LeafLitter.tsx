import { useEffect, useMemo } from 'react'
import { LitterLayer } from './litterLayer'
import type { MorphedPlant } from './MorphedPlant'

interface Props {
  plant: MorphedPlant
  /** The individual (and run) it belongs to: another one starts with clean ground. */
  owner: string
  onLitter: (layer: LitterLayer | null) => void
}

/** Leaves on the ground under a plant. Mount it outside the plant's own group: litter does not sway or grow. */
export function LeafLitter({ plant, owner, onLitter }: Props) {
  // the plant object changes at every stage; the litter belongs to the individual
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layer = useMemo(() => new LitterLayer(plant), [owner])
  useEffect(() => {
    onLitter(layer)
    return () => {
      onLitter(null)
      layer.dispose()
    }
  }, [layer, onLitter])
  return <primitive key={layer.mesh.uuid} object={layer.mesh} />
}
