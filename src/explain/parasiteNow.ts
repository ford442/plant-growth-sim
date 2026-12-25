/** The run on the page, explained: the lytic sandbox while it is showing, otherwise the world. In the parasite chunk. */
import { pm } from '../i18n/parasite'
import { useLyticStore } from '../stores/lyticStore'
import { useParasiteStore } from '../stores/parasiteStore'
import { explainLytic, explainParasite } from './parasite'

export function explainParasiteNow(): string[] {
  const { active, lytic } = useLyticStore.getState()
  return active ? explainLytic(lytic) : explainParasite(useParasiteStore.getState().world)
}

export function announceParasite(): string {
  const { active, lytic } = useLyticStore.getState()
  const t = pm.explain
  if (active) {
    return [...explainLytic(lytic), t.sandboxStatus(Math.floor(lytic.actionSeconds), lytic.pv?.parasites ?? 0)].join(' ')
  }
  const { world } = useParasiteStore.getState()
  const { tally, host } = world
  const numbers = t.status(
    Math.floor(world.lesionHours),
    tally.extracellular + tally.overflow,
    tally.intracellular,
    tally.cysts,
    Math.round(host.health * 100),
  )
  // the latest event is already in the sentences
  return [...explainParasite(world), numbers].join(' ')
}
