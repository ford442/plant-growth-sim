import { create } from 'zustand'
import type { HistoryRecord, PlantJournal } from '../simulation/plantSession'
import type { RunChange } from '../simulation/variant'

/** A second run of the same garden with one input changed, grown on demand (`modes/plant/growth/runComparison.ts`). */
export interface Comparison {
  change: RunChange
  /** The plant it follows. */
  id: string
  /** Steps both runs had grown when it was made. */
  steps: number
  /** What the first run had been told by then ({@link inputsUntil}). */
  inputs: string
  history: HistoryRecord[]
}

/** Not simulation state and not saved: it is quicker to grow again than to store. */
export const useComparisonStore = create<{ comparison: Comparison | null; growing: AbortController | null }>(() => ({ comparison: null, growing: null }))

/** Everything that decided the first `steps` steps of a run, as one string: equal strings, equal runs. */
export const inputsUntil = (journal: PlantJournal, steps: number): string => JSON.stringify([journal.origin, journal.events.filter((e) => e.step < steps)])

/** Is this still the run it was compared with (perhaps grown on since)? Not after a reset, another session, or a lesson. */
export const appliesTo = (c: Comparison, s: { journal: PlantJournal; steps: number }): boolean => s.steps >= c.steps && inputsUntil(s.journal, c.steps) === c.inputs
