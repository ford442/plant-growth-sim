import { create } from 'zustand'

/**
 * Shared simulation clock controls. Every mode (plant, gem, parasite) reads
 * play/pause and speed from here so there is exactly one clock; each mode's
 * own store keeps its integrator math and only consumes `days` per tick.
 */
export interface TimeState {
  isPlaying: boolean
  contextLost: boolean
  resumeOnRestore: boolean
  speed: number // simulation days per real second
  play: () => void
  pause: () => void
  toggle: () => void
  setSpeed: (s: number) => void
  loseContext: () => void
  restoreContext: () => void
}

export const useTimeStore = create<TimeState>((set) => ({
  isPlaying: true,
  contextLost: false,
  resumeOnRestore: false,
  speed: 0.5,
  play: () => set((s) => s.contextLost ? s : { isPlaying: true }),
  pause: () => set({ isPlaying: false, resumeOnRestore: false }),
  toggle: () => set((s) => s.contextLost ? s : { isPlaying: !s.isPlaying }),
  setSpeed: (speed) => set({ speed }),
  loseContext: () => set((s) => s.contextLost ? s : {
    contextLost: true,
    resumeOnRestore: s.isPlaying,
    isPlaying: false,
  }),
  restoreContext: () => set((s) => s.contextLost ? {
    contextLost: false,
    isPlaying: s.resumeOnRestore,
    resumeOnRestore: false,
  } : s),
}))
