/** The plant section: `plantData.ts` joined to the store. */
import { encode } from '../codec'
import { capturePlant, preparePlant } from '../plantData'
import type { SnapshotSection } from '../section'
import { runOf, useSimStore } from '../../stores/simStore'

export const plantSection: SnapshotSection = {
  capture: () => encode(capturePlant(runOf(useSimStore.getState()))),
  prepare: (raw) => {
    const run = preparePlant(raw)
    return () => useSimStore.getState().load(run)
  },
}
