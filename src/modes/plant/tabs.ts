import type { ViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'
import { m } from '../../i18n'

const v = m.views.plant

export const PLANT_TABS: TabDef<ViewScale>[] = [
  { id: 'macro', icon: '🌍', ...v.macro },
  { id: 'garden', icon: '🏡', ...v.garden },
  { id: 'architecture', icon: '🌳', ...v.architecture },
  { id: 'leaf', icon: '🍃', ...v.leaf },
  { id: 'cellular', icon: '🧬', ...v.cellular },
  { id: 'roots', icon: '🌱', ...v.roots },
]
