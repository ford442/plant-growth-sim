import type { GemViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'
import { m } from '../../i18n'

const v = m.views.gem

export const GEM_TABS: TabDef<GemViewScale>[] = [
  { id: 'formation', icon: '⛰️', ...v.formation },
  { id: 'crystal', icon: '💎', ...v.crystal },
  { id: 'cut', icon: '🔷', ...v.cut },
  { id: 'lattice', icon: '⚛️', ...v.lattice },
]
