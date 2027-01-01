import { create } from 'zustand'
import { lodFromSearch, type LodTier } from '../rendering/lod/adaptiveLod'
import { DEFAULT_PLANT_TIER } from '../modes/plant/drawing/plantLod'
import type { SoilOverlay } from '../modes/plant/soil/palette'
import type { GardenOverlay } from '../simulation/ecosystem/overlay'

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
  /** What the garden view's voxels show (`none`: the ground as it looks), and how much of the block's front is cut away, 0–1. */
  gardenOverlay: GardenOverlay | 'none'
  setGardenOverlay: (o: GardenOverlay | 'none') => void
  gardenCut: number
  setGardenCut: (cut: number) => void
  /**
   * The day of the focused plant's history (`simStore.history`) shown instead of the live plant in
   * the architecture and roots views, or null for live. Viewing only: the simulation keeps running.
   */
  historyDay: number | null
  setHistoryDay: (day: number | null) => void
  /** How much of a plant is drawn (`modes/plant/drawing/plantLod.ts`). */
  lodTier: LodTier
  /** Step the tier from the measured frame rate; off when `?lod=` pins one. */
  lodAuto: boolean
  stepLodTier: (tier: LodTier) => void
}

const pinned = typeof window === 'undefined' ? null : lodFromSearch(window.location.search)

export const usePlantViewStore = create<PlantViewState>((set) => ({
  soilOverlay: 'moisture',
  setSoilOverlay: (soilOverlay) => set({ soilOverlay }),
  soilFlow: true,
  setSoilFlow: (soilFlow) => set({ soilFlow }),
  gardenOverlay: 'none',
  setGardenOverlay: (gardenOverlay) => set({ gardenOverlay }),
  gardenCut: 0,
  setGardenCut: (gardenCut) => set({ gardenCut }),
  historyDay: null,
  setHistoryDay: (historyDay) => set({ historyDay }),
  lodTier: pinned ?? DEFAULT_PLANT_TIER,
  lodAuto: pinned === null,
  stepLodTier: (lodTier) => set({ lodTier }),
}))
