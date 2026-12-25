import { create } from 'zustand'

/**
 * Which simulation the shell is showing. `gem` stays because gem mode is a
 * working simulation in this repo; `parasite` is the placeholder for epic #3.
 */
export type SimMode = 'plant' | 'gem' | 'parasite'

export interface ModeState {
  mode: SimMode
  /**
   * The view scale picked in each mode, so a mode remembers its own while another is showing. A
   * mode not in here is on its definition's `defaultScale`. Every value is one of that mode's tab
   * ids (only the tabs, the keyboard shortcuts and the lessons write it). View state.
   */
  scales: Partial<Record<SimMode, string>>
  setMode: (m: SimMode) => void
  setScale: (m: SimMode, scale: string) => void
}

export const useModeStore = create<ModeState>((set) => ({
  mode: 'plant',
  scales: {},
  setMode: (mode) => set({ mode }),
  setScale: (mode, scale) => set((s) => ({ scales: { ...s.scales, [mode]: scale } })),
}))
