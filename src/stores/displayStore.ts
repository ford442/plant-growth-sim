/** How the page draws things, chosen by the visitor and kept in this browser. View state only. */
import { create } from 'zustand'

export const COLOUR_SAFE_KEY = 'plantlab.colourSafe'

function stored(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(COLOUR_SAFE_KEY) === '1'
  } catch {
    return false
  }
}

export const useDisplayStore = create<{ colourSafe: boolean; setColourSafe: (on: boolean) => void }>((set) => ({
  colourSafe: stored(),
  setColourSafe: (colourSafe) => {
    try {
      localStorage.setItem(COLOUR_SAFE_KEY, colourSafe ? '1' : '0')
    } catch {
      // private mode: the choice lasts as long as the page
    }
    set({ colourSafe })
  },
}))
