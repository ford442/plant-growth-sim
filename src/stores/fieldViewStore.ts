import { create } from 'zustand'

/**
 * View state for the Field view — what the person has chosen to look at in the
 * arena, not anything the simulation knows. Nothing in `parasiteStore` reads it;
 * the view reads `parasiteStore` and writes only here.
 *
 * A sibling of `sliceViewStore`, for the same reason: the shell must not need to
 * know which mode owns which view options.
 */

export interface FieldStats {
  /** Live rodents drawn. */
  rodents: number
  /** Of those, the ones carrying a burden. */
  infected: number
  cats: number
  /** Rodents taken by cats so far in this run. */
  predations: number
}

export interface FieldViewState {
  /** Draw the cat-odour field as a heat layer under the agents. */
  showOdour: boolean
  /** `?debug=1` only: draw each agent's steering vector. */
  showVectors: boolean
  /** The rodent under the pointer. */
  hoverId: number | null
  stats: FieldStats

  setShowOdour: (on: boolean) => void
  setShowVectors: (on: boolean) => void
  setHover: (id: number | null) => void
  setStats: (stats: FieldStats) => void
}

/** `?debug=1` turns the steering vectors on from the start. */
const DEBUG = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')

export const useFieldViewStore = create<FieldViewState>((set) => ({
  showOdour: true,
  showVectors: DEBUG,
  hoverId: null,
  stats: { rodents: 0, infected: 0, cats: 0, predations: 0 },

  setShowOdour: (showOdour) => set({ showOdour }),
  setShowVectors: (showVectors) => set({ showVectors }),
  setHover: (hoverId) => set({ hoverId }),
  setStats: (stats) => set({ stats }),
}))
