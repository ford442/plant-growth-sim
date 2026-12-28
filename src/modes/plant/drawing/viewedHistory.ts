import type { PhenologyState } from '../../../simulation/phenology'
import type { HistoryRecord } from '../../../simulation/plantSession'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'

/** The record for `day` in `history`, or null (no day chosen, or it has fallen off the ring buffer). */
export function recordFor(history: readonly HistoryRecord[], day: number | null): HistoryRecord | null {
  if (day === null) return null
  for (let i = history.length - 1; i >= 0; i--) if (history[i].day === day) return history[i]
  return null
}

/**
 * The history record the timeline scrubber is showing, or null for the live plant. Records are
 * immutable and kept by reference in the ring buffer, so this only re-renders when the choice changes.
 */
export function useViewedRecord(): HistoryRecord | null {
  const day = usePlantViewStore((s) => s.historyDay)
  return useSimStore((s) => recordFor(s.history, day))
}

/** The same, read now (for `useFrame`, which must not subscribe). */
export function viewedRecordNow(): HistoryRecord | null {
  return recordFor(useSimStore.getState().history, usePlantViewStore.getState().historyDay)
}

/** The season to draw the hero plant in this frame. A day recorded before there were seasons was in full leaf. */
export function viewedPhenologyNow(): PhenologyState | undefined {
  const viewed = viewedRecordNow()
  return viewed ? viewed.phenology : useSimStore.getState().phenology
}

/** The development stage to pose the hero plant at this frame: the viewed day's, or the live one. */
export function viewedProgressNow(): number {
  return viewedRecordNow()?.lsystemProgress ?? useSimStore.getState().lsystemProgress
}
