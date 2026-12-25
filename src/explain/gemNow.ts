/** The crystal on the page, explained. In the gem chunk. */
import { gm } from '../i18n/gem'
import { specimenMetrics } from '../simulation/CrystalGrowth'
import { GEMSTONE_PRESETS } from '../simulation/GemstonePresets'
import { useGemStore } from '../stores/gemStore'
import { explainGem } from './gem'

export function explainGemNow(): string[] {
  const { gemstone, crystal, geology } = useGemStore.getState()
  return explainGem(GEMSTONE_PRESETS[gemstone], crystal, geology)
}

export function announceGem(): string {
  const { gemstone, crystal } = useGemStore.getState()
  const size = specimenMetrics(GEMSTONE_PRESETS[gemstone], crystal.h)
  const numbers = gm.explain.status(crystal.age.toFixed(1), size.length.toFixed(1), size.carats.toFixed(1))
  return [...explainGemNow(), numbers].join(' ')
}
