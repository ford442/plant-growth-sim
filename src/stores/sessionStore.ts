import { create } from 'zustand'

/**
 * Session-level UI state (`persistence/session.ts`): a share link being re-simulated,
 * and whether an earlier session was set aside when one was opened. Not simulation state.
 */
export interface SessionState {
  /** Steps re-simulated so far while a share link loads, or null. */
  replay: { done: number; total: number } | null
  /** An earlier autosave was set aside (a share link replaced it) and can be restored. */
  hasBackup: boolean
  setReplay: (replay: SessionState['replay']) => void
  setHasBackup: (hasBackup: boolean) => void
}

export const useSessionStore = create<SessionState>((set) => ({
  replay: null,
  hasBackup: false,
  setReplay: (replay) => set({ replay }),
  setHasBackup: (hasBackup) => set({ hasBackup }),
}))
