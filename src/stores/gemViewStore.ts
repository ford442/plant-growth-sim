import { create } from 'zustand'
import type { GemViewOptions } from '../components/CrystalViewer'

/** Gem-mode view options (face indexing, phantom zones): set in the info panel, read by the viewer. View state only. */
export interface GemViewState {
  options: GemViewOptions
  setOptions: (o: GemViewOptions) => void
}

export const useGemViewStore = create<GemViewState>((set) => ({
  options: { faceIndexing: false, phantoms: true },
  setOptions: (options) => set({ options }),
}))
