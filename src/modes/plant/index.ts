import { SCALE_CAMERA, type ViewScale } from '../../simulation/scales'
import { defineMode } from '../types'
import { Scene, Selector, Sidebar, ViewportOverlay } from './PlantMode'
import { PLANT_TABS } from './tabs'
import type { PostSpec } from '../../rendering/post/settings'
import { m } from '../../i18n'

/** Stems meet the ground, leaves meet stems. The sections and the soil slice are drawings: nothing in them is shaded. */
const POST: Record<ViewScale, PostSpec | null> = {
  macro: { ao: { radius: 0.2, strength: 0.45 } },
  garden: { ao: { radius: 0.2, strength: 0.45 } },
  architecture: { ao: { radius: 0.25, strength: 0.4 } },
  leaf: null,
  cellular: null,
  roots: null,
}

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

  keys: [
    ['L  P  W  F', m.keys.tools],
    ['U', m.keys.undo],
  ],

  cameraFor: (scale) => {
    const c = SCALE_CAMERA[scale]
    return { target: c.target, minDistance: c.minDistance, maxDistance: c.maxDistance, maxPolarAngle: Math.PI * 0.85 }
  },
  background: '#0a0f0a',
  fog: { near: 12, far: 35 },
  // a small map: leaves and bark are too rough to show more of it (`public/env/README.md`)
  environment: { file: 'forest_slope_256.hdr' },
  postFor: (scale) => POST[scale],

  preload: () => {},
})
