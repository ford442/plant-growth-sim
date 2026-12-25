import type { ViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'

export const PLANT_TABS: TabDef<ViewScale>[] = [
  { id: 'macro', label: 'Macro', icon: '🌍' },
  { id: 'garden', label: 'Garden', icon: '🏡' },
  { id: 'architecture', label: 'Architecture', icon: '🌳' },
  { id: 'cellular', label: 'Cellular', icon: '🧬' },
  { id: 'roots', label: 'Roots', icon: '🌱' },
]
