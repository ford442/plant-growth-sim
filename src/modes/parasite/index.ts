import { registerSectionLoader } from '../../persistence/snapshot'
import { PARASITE_VIEW_TARGET, type ParasiteViewScale } from '../../simulation/scales'
import { lazyViews } from '../lazyViews'
import { defineMode } from '../types'
import { PARASITE_TABS } from './tabs'

// a saved parasite run is checked by code in the lazy chunk; importing a save loads it first
registerSectionLoader('parasite', () => import('./persist'))

/**
 * Parasite mode: its components, stores and simulation are one lazy chunk (`ParasiteMode.tsx`,
 * which also registers the mode's ticker on the shared clock — see `runtime.ts`).
 */
export const parasiteMode = defineMode<ParasiteViewScale>({
  id: 'parasite',
  switchLabel: 'Parasites',
  icon: '🦠',
  title: 'Toxoplasma Life-Cycle Simulator',
  subtitle: 'Multi-scale host–parasite sim-game',
  footer: 'Glideosome traction · Moving junction · BFD1 latency · TgPLP1 egress',

  tabs: PARASITE_TABS,
  defaultScale: 'tissue',

  ...lazyViews<ParasiteViewScale>(() => import('./ParasiteMode')),

  // the four scales span four orders of magnitude of subject size, so ParasiteCameraRig re-frames
  // the camera per view; these are only the orbit limits that hold for all of them
  cameraFor: (scale) => ({ target: PARASITE_VIEW_TARGET[scale], minDistance: 1.5, maxDistance: 45, maxPolarAngle: Math.PI }),
  background: '#05080c',
  fog: null,
  environment: null, // dark-field lights live in the scene (ParasiteLights)
})
