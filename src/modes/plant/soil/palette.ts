import { clamp01, lerpColor, rampColor } from '../../../simulation/color'
import { m } from '../../../i18n'

/**
 * Colour language of the Roots view, shared by the 3D soil slice and the
 * sidebar legend. Every overlay also whitens cemented cells, so a hardpan is
 * visible whichever field is showing.
 */
export type SoilOverlay = 'moisture' | 'uptake' | 'silica' | 'calcite' | 'cement' | 'roots'

export interface OverlayDef {
  label: string
  /** Ramp over the overlay's 0–1 parameter. */
  stops: [number, string][]
  /** Legend tick labels at 0, ½ and 1. */
  ticks: [string, string, string]
  hint: string
}

export const OVERLAYS: Record<SoilOverlay, OverlayDef> = {
  moisture: {
    label: m.overlays.moisture.label,
    stops: [
      [0, '#9a7646'],
      [0.25, '#6e5332'],
      [0.6, '#3c3022'],
      [1, '#1c3a5a'],
    ],
    ticks: m.overlays.moisture.ticks,
    hint: 'Pore water as a share of the open pore space. Roots cannot pull water below ~16 %.',
  },
  uptake: {
    label: m.overlays.uptake.label,
    stops: [
      [0, '#211a12'],
      [0.2, '#16323f'],
      [0.5, '#1f7fae'],
      [1, '#9ee7ff'],
    ],
    ticks: m.overlays.uptake.ticks,
    hint: 'Water the roots drew from each cell today. Wet soil with dense roots is the sink; once the surface dries the draw moves down to the wetter soil beneath.',
  },
  silica: {
    label: m.overlays.silica.label,
    stops: [
      [0, '#231d16'],
      [0.45, '#33404f'],
      [0.6, '#5f77a6'],
      [0.75, '#a98bf0'],
      [1, '#f1d9ff'],
    ],
    ticks: m.overlays.silica.ticks,
    hint: 'Dissolved silica ÷ solubility. Above 1 it precipitates: nodules nucleate on roots, cement coats grains.',
  },
  calcite: {
    label: m.overlays.calcite.label,
    stops: [
      [0, '#231d16'],
      [0.45, '#4f4130'],
      [0.6, '#a88a52'],
      [0.75, '#e8cf8e'],
      [1, '#fff6dc'],
    ],
    ticks: m.overlays.calcite.ticks,
    hint: 'Dissolved calcium carbonate ÷ solubility. Root CO₂ raises the solubility, so it drops out where CO₂ escapes or the soil dries.',
  },
  cement: {
    label: m.overlays.cement.label,
    stops: [
      [0, '#2a2018'],
      [0.3, '#6b5a45'],
      [0.55, '#b9ab93'],
      [1, '#f4efe4'],
    ],
    ticks: m.overlays.cement.ticks,
    hint: 'Share of the pore space filled by precipitated silica or calcite. Above half, roots cannot get through.',
  },
  roots: {
    label: m.overlays.roots.label,
    stops: [
      [0, '#211a12'],
      [0.3, '#3d4a26'],
      [1, '#b6e07c'],
    ],
    ticks: m.overlays.roots.ticks,
    hint: 'Root length density. Dense roots draw water fastest, breathe the most CO₂ and give minerals a template to nucleate on.',
  },
}

/** Viridis, whose lightness rises evenly and reads the same with any colour vision. */
const VIRIDIS = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] as const

/** The colour-safe ramps, at the same positions that carry meaning (S = 1 at 0.6, the hardpan…). */
export const SAFE_STOPS: Record<SoilOverlay, [number, string][]> = {
  // darker still means wetter
  moisture: [[0, VIRIDIS[4]], [0.25, VIRIDIS[3]], [0.6, VIRIDIS[2]], [1, VIRIDIS[0]]],
  uptake: [[0, VIRIDIS[0]], [0.2, VIRIDIS[1]], [0.5, VIRIDIS[2]], [1, VIRIDIS[4]]],
  silica: [[0, VIRIDIS[0]], [0.45, VIRIDIS[1]], [0.6, VIRIDIS[2]], [0.75, VIRIDIS[3]], [1, VIRIDIS[4]]],
  calcite: [[0, VIRIDIS[0]], [0.45, VIRIDIS[1]], [0.6, VIRIDIS[2]], [0.75, VIRIDIS[3]], [1, VIRIDIS[4]]],
  cement: [[0, VIRIDIS[0]], [0.3, VIRIDIS[1]], [0.55, VIRIDIS[2]], [1, VIRIDIS[4]]],
  roots: [[0, VIRIDIS[0]], [0.3, VIRIDIS[2]], [1, VIRIDIS[4]]],
}

export const overlayStops = (overlay: SoilOverlay, safe: boolean): [number, string][] => (safe ? SAFE_STOPS[overlay] : OVERLAYS[overlay].stops)

export const SOIL_OVERLAY_IDS = Object.keys(OVERLAYS) as SoilOverlay[]

/** Uptake (mm/day from one cell) is mapped square-root, so weak lateral sinks still show next to the taproot's. */
export const UPTAKE_FULL = 1.5
export const uptakeParam = (mmPerDay: number) => clamp01(Math.sqrt(Math.max(0, mmPerDay) / UPTAKE_FULL))

/** Saturation indices are mapped so S = 1 sits at 0.6 of the ramp. */
export const saturationParam = (S: number) => clamp01(S / 1.7)

const CEMENT_TINT = '#ddd5c4'

export function overlayColor(overlay: SoilOverlay, value: number, cement: number, safe = false): string {
  const base = rampColor(overlayStops(overlay, safe), overlay === 'cement' ? value / 0.9 : value)
  return overlay === 'cement' ? base : lerpColor(base, CEMENT_TINT, clamp01(cement * 1.1))
}

export const MINERAL_HEX = {
  silica: '#b7a3ee',
  calcite: '#efe2c2',
  root: '#f3e2bd',
  rootTip: '#f2e6c8',
} as const

/** CSS gradient for a legend bar. */
export function overlayGradient(overlay: SoilOverlay, safe = false): string {
  const stops = overlayStops(overlay, safe).map(([t, c]) => `${c} ${Math.round(t * 100)}%`)
  return `linear-gradient(90deg, ${stops.join(', ')})`
}
