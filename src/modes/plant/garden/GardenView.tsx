import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { GroundLayer } from '../drawing/GroundLayer'
import { BedView } from '../drawing/BedView'
import { SoilBlock } from './SoilBlock'
import { keptRows, frontOf } from './soilVoxels'

/**
 * Garden: the whole population on the block of soil it shares. The cut slides from the front of
 * the block backwards; what stands on the part that is cut away goes with it. Without an
 * ecosystem there is no shared soil, and this is the bed on its ground.
 *
 * With no overlay picked, the top is that same ground and the voxels are only the block's cut faces.
 */
export function GardenView() {
  const grid = useSimStore((s) => s.ecosystem?.grid ?? null)
  const cut = usePlantViewStore((s) => s.gardenCut)
  const bare = usePlantViewStore((s) => s.gardenOverlay === 'none')
  if (!grid) return <BedView />
  const front = frontOf(grid, cut)
  return (
    <>
      <BedView ground={false} front={front} />
      {bare && <GroundLayer block={{ front }} />}
      <SoilBlock grid={grid} keep={keptRows(grid, cut)} />
    </>
  )
}
