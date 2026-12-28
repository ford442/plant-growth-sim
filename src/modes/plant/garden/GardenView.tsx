import { GARDEN_WIDTH } from '../../../simulation/ecosystem/volume'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { BedView } from '../drawing/BedView'
import { SoilBlock } from './SoilBlock'

/**
 * Garden: the whole population on the block of soil it shares. The cut slides from the front of
 * the block backwards; what stands on the part that is cut away goes with it. Without an
 * ecosystem there is no shared soil, and this is the bed on its disk.
 */
export function GardenView() {
  const grid = useSimStore((s) => s.ecosystem?.grid ?? null)
  const cut = usePlantViewStore((s) => s.gardenCut)
  if (!grid) return <BedView />
  const keep = Math.max(1, Math.round(grid.nz * (1 - cut)))
  return (
    <>
      <BedView ground={false} front={(keep / grid.nz) * GARDEN_WIDTH - GARDEN_WIDTH / 2} />
      <SoilBlock grid={grid} keep={keep} />
    </>
  )
}
