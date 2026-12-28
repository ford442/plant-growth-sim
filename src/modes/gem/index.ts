import { gemGlow } from '../../components/gem/gemGlow'
import { GemLightformers } from '../../components/gem/GemLightformers'
import { GEM_SCALE_CAMERA, type GemViewScale } from '../../simulation/scales'
import { lazyViews } from '../lazyViews'
import { defineMode } from '../types'
import { GEM_TABS } from './tabs'
import type { PostSpec } from '../../rendering/post/settings'
import { m } from '../../i18n'

/** A ruby under the lamp, a crystal in a white-hot melt: only as much as the stone glows. The threshold is above the backlight's halo. */
const GLOW = { threshold: 0.25, strength: 1, level: () => gemGlow.current }
const POST: Record<GemViewScale, PostSpec | null> = {
  formation: { ao: { radius: 0.35, strength: 0.4 }, bloom: GLOW },
  crystal: { bloom: GLOW },
  cut: { bloom: GLOW },
  lattice: null,
}

/** Gem mode: its components are one lazy chunk (`GemMode.tsx`); only this data is in the first load. */
export const gemMode = defineMode<GemViewScale>({
  id: 'gem',
  switchLabel: m.chrome.gem.switchLabel,
  icon: '💎',
  title: m.chrome.gem.title,
  subtitle: m.chrome.gem.subtitle,
  footer: m.chrome.gem.footer,

  tabs: GEM_TABS,
  defaultScale: 'crystal',

  ...lazyViews<GemViewScale>(() => import('./GemMode')),

  cameraFor: (scale) => {
    const c = GEM_SCALE_CAMERA[scale]
    return { target: c.target, minDistance: c.minDistance, maxDistance: c.maxDistance, maxPolarAngle: Math.PI * 0.85 }
  },
  background: '#08070d',
  fog: { near: 12, far: 35 },
  environment: { file: 'potsdamer_platz_1k.hdr', Extras: GemLightformers, extrasClassicOnly: true },
  postFor: (scale) => POST[scale],
})
