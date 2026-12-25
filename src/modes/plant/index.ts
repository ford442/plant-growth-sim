import { SCALE_CAMERA, type ViewScale } from '../../simulation/scales'
import { defineMode } from '../types'
import { Scene, Selector, Sidebar, ViewportOverlay } from './PlantMode'
import { PLANT_TABS } from './tabs'
import { m } from '../../i18n'

/** Plant mode: eager. It is what the page opens on, so its components are in the main chunk. */
export const plantMode = defineMode<ViewScale>({
  id: 'plant',
  switchLabel: m.chrome.plant.switchLabel,
  icon: '🌿',
  title: m.chrome.plant.title,
  subtitle: m.chrome.plant.subtitle,
  footer: m.chrome.plant.footer,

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
