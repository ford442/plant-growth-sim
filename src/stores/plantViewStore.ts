import { create } from 'zustand'
import type { SoilOverlay } from '../components/soil/palette'

/**
 * Plant-mode view options that the sidebar sets and the scene reads (the roots view's overlay and
 * water-flow toggle). They used to be `useState` in `App`, which could only pass them to both sides
 * by knowing the mode; a store lets `modes/plant` own them. View state only — nothing here is simulated.
 */
export interface PlantViewState {
  soilOverlay: SoilOverlay
  setSoilOverlay: (o: SoilOverlay) => void
  /** Animated water particles (soil → root → stem). */
  soilFlow: boolean
  setSoilFlow: (on: boolean) => void
}

export const usePlantViewStore = create<PlantViewState>((set) => ({
  soilOverlay: 'moisture',
  setSoilOverlay: (soilOverlay) => set({ soilOverlay }),
  soilFlow: true,
  setSoilFlow: (soilFlow) => set({ soilFlow }),
}))
