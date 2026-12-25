import type { GemViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'

export const GEM_TABS: TabDef<GemViewScale>[] = [
  { id: 'formation', label: 'Formation', icon: '⛰️' },
  { id: 'crystal', label: 'Crystal', icon: '💎' },
  { id: 'cut', label: 'Cut', icon: '🔷' },
  { id: 'lattice', label: 'Lattice', icon: '⚛️' },
]
