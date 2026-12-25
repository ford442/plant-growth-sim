import type { ParasiteViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'

export const PARASITE_TABS: TabDef<ParasiteViewScale>[] = [
  { id: 'environment', label: 'Soil', icon: '🌱' },
  { id: 'field', label: 'Field', icon: '🐁' },
  { id: 'tissue', label: 'Tissue', icon: '🫀' },
  { id: 'slice', label: 'Cyst garden', icon: '🍇' },
  { id: 'cell', label: 'Cell / PV', icon: '🔬' },
  { id: 'organelle', label: 'Organelle', icon: '🧫' },
  { id: 'sandbox', label: 'Lytic cycle', icon: '🔁' },
]
