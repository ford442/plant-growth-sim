import { SCALE_CAMERA, type ViewScale } from '../../simulation/scales'
import { defineMode } from '../types'
import { Scene, Selector, Sidebar, ViewportOverlay } from './PlantMode'
import { PLANT_TABS } from './tabs'

/** Plant mode: eager. It is what the page opens on, so its components are in the main chunk. */
export const plantMode = defineMode<ViewScale>({
  id: 'plant',
  switchLabel: 'Plants',
  icon: '🌿',
  title: 'Plant Growth Simulator',
  subtitle: 'Multi-scale botanical simulation',
  footer: 'L-systems · FSPM · Water uptake · Weather',

  tabs: PLANT_TABS,
  defaultScale: 'architecture',

  Selector,
  Scene,
  Sidebar,
  ViewportOverlay,

  cameraFor: (scale) => {
    const c = SCALE_CAMERA[scale]
    return { target: c.target, minDistance: c.minDistance, maxDistance: c.maxDistance, maxPolarAngle: Math.PI * 0.85 }
  },
  background: '#0a0f0a',
  fog: { near: 12, far: 35 },
  environment: { file: 'forest_slope_1k.hdr' },

  preload: () => {},
})
