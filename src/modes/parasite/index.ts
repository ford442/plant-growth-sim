import { registerSectionLoader } from '../../persistence/snapshot'
import { PARASITE_VIEW_TARGET, type ParasiteViewScale } from '../../simulation/scales'
import { lazyViews } from '../lazyViews'
import { defineMode } from '../types'
import { PARASITE_TABS } from './tabs'
import type { PostSpec } from '../../rendering/post/settings'
import { m } from '../../i18n'

// a saved parasite run is checked by code in the lazy chunk; importing a save loads it first
registerSectionLoader('parasite', () => import('./persist'))

/** Stained parasites on a dark field glow; a cyst sits in the tissue around it. */
const GLOW = { threshold: 0.35, strength: 1 }
const POST: Record<ParasiteViewScale, PostSpec | null> = {
  environment: null,
  field: null,
  tissue: { bloom: GLOW },
  slice: { ao: { radius: 2, strength: 0.6 }, bloom: GLOW },
  cell: { bloom: GLOW },
  organelle: { bloom: GLOW },
  sandbox: { bloom: GLOW },
}

/**
 * Parasite mode: its components, stores and simulation are one lazy chunk (`ParasiteMode.tsx`,
 * which also registers the mode's ticker on the shared clock — see `runtime.ts`).
 */
export const parasiteMode = defineMode<ParasiteViewScale>({
  id: 'parasite',
  switchLabel: m.chrome.parasite.switchLabel,
  icon: '🦠',
  title: m.chrome.parasite.title,
  subtitle: m.chrome.parasite.subtitle,
  footer: m.chrome.parasite.footer,

  tabs: PARASITE_TABS,
  defaultScale: 'tissue',

  ...lazyViews<ParasiteViewScale>(() => import('./ParasiteMode')),

  // the four scales span four orders of magnitude of subject size, so ParasiteCameraRig re-frames
  // the camera per view; these are only the orbit limits that hold for all of them
  cameraFor: (scale) => ({ target: PARASITE_VIEW_TARGET[scale], minDistance: 1.5, maxDistance: 45, maxPolarAngle: Math.PI }),
  background: '#05080c',
  fog: null,
  postFor: (scale) => POST[scale],
  environment: null, // dark-field lights live in the scene (ParasiteLights)
})
