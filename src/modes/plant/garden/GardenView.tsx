import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { BedView } from '../drawing/BedView'
import { SoilBlock } from './SoilBlock'
import { keptRows, frontOf } from './soilVoxels'

/**
 * Garden: the whole population on the block of soil it shares. The cut slides from the front of
 * the block backwards; what stands on the part that is cut away goes with it. Without an
 * ecosystem there is no shared soil, and this is the bed on its disk.
 */
export function GardenView() {
  const grid = useSimStore((s) => s.ecosystem?.grid ?? null)
  const cut = usePlantViewStore((s) => s.gardenCut)
  if (!grid) return <BedView />
  return (
    <>
      <BedView ground={false} front={frontOf(grid, cut)} />
      <SoilBlock grid={grid} keep={keptRows(grid, cut)} />
    </>
  )
}
