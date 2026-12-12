import { GemLightformers } from '../../components/gem/GemLightformers'
import { GEM_SCALE_CAMERA, type GemViewScale } from '../../simulation/scales'
import { lazyViews } from '../lazyViews'
import { defineMode } from '../types'
import { GEM_TABS } from './tabs'

/** Gem mode: its components are one lazy chunk (`GemMode.tsx`); only this data is in the first load. */
export const gemMode = defineMode<GemViewScale>({
  id: 'gem',
  switchLabel: 'Gems',
  icon: '💎',
  title: 'Gemstone Growth Simulator',
  subtitle: 'Multi-scale crystal growth',
  footer: 'Kinetic Wulff habits · BCF growth · Nucleation · Real lattices',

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
})
