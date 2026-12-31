/**
 * The garden tool in hand and what it points at. View state only: what a tool does is an input to
 * the bed (`simStore`), and nothing here is saved. Imported by the tools' lazy chunk and nowhere else.
 */
import { create } from 'zustand'
import type { SpeciesId } from '../simulation/species'

export const TOOL_IDS = ['look', 'plant', 'water', 'fell'] as const
export type ToolId = (typeof TOOL_IDS)[number]

/** Where the pointer is. */
export interface Aim {
  /** On the ground, metres from the middle of the bed; null where it meets none. */
  spot: { x: number; z: number } | null
  /** The plant under it. */
  over: string | null
  /** In the view, pixels from its top left corner. */
  px: number
  py: number
}

export interface ToolState {
  tool: ToolId
  setTool: (tool: ToolId) => void
  /** What the Plant tool sows; null until someone picks: then it is the focused plant's species. */
  species: SpeciesId | null
  setSpecies: (species: SpeciesId) => void
  /** Null while the pointer is elsewhere, or turning the camera. */
  aim: Aim | null
  setAim: (aim: Aim | null) => void
  /** Is water coming out of the can? */
  pouring: boolean
  setPouring: (pouring: boolean) => void
  /** What the last action came to, for the palette's status line. `n` tells two alike apart. */
  said: { text: string; n: number }
  say: (text: string) => void
}

export const useToolStore = create<ToolState>((set) => ({
  tool: 'look',
  setTool: (tool) => set((s) => ({ tool, said: { text: '', n: s.said.n } })),
  species: null,
  setSpecies: (species) => set({ species }),
  aim: null,
  setAim: (aim) => set((s) => (s.aim === aim ? s : { aim })),
  pouring: false,
  setPouring: (pouring) => set((s) => (s.pouring === pouring ? s : { pouring })),
  said: { text: '', n: 0 },
  say: (text) => set((s) => ({ said: { text, n: s.said.n + 1 } })),
}))
