import type { ParasiteViewScale } from '../../simulation/scales'
import type { TabDef } from '../types'
import { m } from '../../i18n'

const v = m.views.parasite

export const PARASITE_TABS: TabDef<ParasiteViewScale>[] = [
  { id: 'environment', icon: '🌱', ...v.environment },
  { id: 'field', icon: '🐁', ...v.field },
  { id: 'tissue', icon: '🫀', ...v.tissue },
  { id: 'slice', icon: '🍇', ...v.slice },
  { id: 'cell', icon: '🔬', ...v.cell },
  { id: 'organelle', icon: '🧫', ...v.organelle },
  { id: 'sandbox', icon: '🔁', ...v.sandbox },
]
