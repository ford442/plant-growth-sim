/**
 * The leaf's pores: how far they open, what they let out and what they let in (pure).
 *
 * A stoma is one valve for two gases. Open, it lets carbon dioxide in and water out; shut, it saves
 * the water and starves photosynthesis. The model is a handful of 0–1 numbers per unit of leaf:
 *
 *  - **opening** ({@link lightOpening}): how far the light asks the pores to open, less whatever
 *    CO₂ the leaf cannot use (cold or hot, it builds up inside and the pores ease shut);
 *  - **holding back**: dry air ({@link dryAirClosure}) and a leaf short of water
 *    ({@link thirstClosure}) each close them part way, whatever the light says;
 *  - the pores then take time to get there ({@link relaxStomata}): the aperture is a *state*,
 *    `PhysiologyState.stomata`, stepped on the plant's fixed step.
 *
 * What leaves is conductance × evaporative demand ({@link transpirationFlux}): the pores in series
 * with the film of still air on the leaf, which wind thins, times the vapour pressure deficit. What
 * the roots can lift through the stem is limited too, so a leaf that loses water faster than that
 * runs short even when the soil is wet ({@link leafWaterStatus}); that is the midday wilt.
 *
 * Shapes are the standard ones (closure with vapour pressure deficit after Leuning 1995, the drop
 * across the stem after the cohesion theory); the numbers in the species table are plausible, not
 * fitted. Nothing here knows about species or weather: `physiology.ts` hands it both.
 */

export interface StomatalSpec {
  /** Conductance with the pores wide open, relative to a typical herb's. */
  conductance: number
  /** Aperture that never closes (the cuticle and leaky pores), 0–1. */
  leak: number
  /** Light (relative 0–1) at which it stops asking the pores to open further. */
  lightSaturation: number
  /** How much of the opening is lost when the leaf can fix no CO₂ at all, 0–1. */
  co2Closure: number
  /** Vapour pressure deficit the pores put up with, kPa, … */
  vpdComfort: number
  /** …and how far past it halves them, kPa. Small = careful with water. */
  vpdHalf: number
  /** Leaf water (0–1) from which the pores are free to open… */
  waterOpen: number
  /** …and at which they are shut. */
  waterShut: number
  /** Conductance of the still air on the leaf in a 1 m/s breeze, on the same scale: large for small or cut leaves. */
  boundary: number
  /** Transpiration the stem can keep up with, on the scale of {@link transpirationFlux}. */
  xylemCapacity: number
  /** Time constant of opening and of closing, minutes. */
  openMinutes: number
  closeMinutes: number
}

/** Aperture a plant starts with. Within the hour it is wherever the weather puts it. */
export const STOMATA_START = 0.5
/** Vapour pressure deficit at which wide-open pores in a wind lose 1 unit of water, kPa. */
export const VPD_REFERENCE = 1.8
/** Share of the opening the light asks for at which CO₂ uptake is at half its slope: photosynthesis saturates, water loss does not. */
const CO2_HALF = 0.4
/** Sun-warmed leaves stir the air themselves: a still day counts as this much wind, m/s. */
const STILL_AIR = 0.3

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)

/** Water the air could still take up, kPa: saturation vapour pressure (Tetens) × what is missing. */
export function vapourPressureDeficit(temperature: number, humidity: number): number {
  return 0.6108 * Math.exp((17.27 * temperature) / (temperature + 237.3)) * (1 - clamp01(humidity))
}

/** How far light asks the pores to open, 0–1. `carbonUse` is how well the leaf can use CO₂ at its temperature, 0–1. */
export function lightOpening(light: number, carbonUse: number, p: Pick<StomatalSpec, 'lightSaturation' | 'co2Closure'>): number {
  const x = clamp01(light / p.lightSaturation)
  return (1 - (1 - x) * (1 - x)) * (1 - p.co2Closure * (1 - carbonUse))
}

/** What dry air leaves of the opening, 0–1. */
export function dryAirClosure(vpd: number, p: Pick<StomatalSpec, 'vpdComfort' | 'vpdHalf'>): number {
  return vpd <= p.vpdComfort ? 1 : 1 / (1 + (vpd - p.vpdComfort) / p.vpdHalf)
}

/** What a leaf short of water leaves of the opening, 0–1. */
export function thirstClosure(leafWater: number, p: Pick<StomatalSpec, 'waterOpen' | 'waterShut'>): number {
  return clamp01((leafWater - p.waterShut) / (p.waterOpen - p.waterShut))
}

/** Water lost per unit of leaf: conductance (pores and still air in series) × the pull of the air. About 1 at its briskest. */
export function transpirationFlux(stomata: number, vpd: number, wind: number, p: Pick<StomatalSpec, 'conductance' | 'boundary'>): number {
  const pores = stomata * p.conductance
  const film = p.boundary * Math.sqrt(Math.max(0, wind) + STILL_AIR)
  return ((pores * film) / (pores + film)) * (vpd / VPD_REFERENCE)
}

/** Water in the leaves, 0–1: the plant's own, less what leaves faster than the stem can bring it. */
export function leafWaterStatus(water: number, flux: number, p: Pick<StomatalSpec, 'xylemCapacity'>): number {
  return flux <= p.xylemCapacity ? water : (water * p.xylemCapacity) / flux
}

/**
 * CO₂ supply as a fraction of what the leaf could use, 0–1: 1 while the pores are as open as the
 * light asks. It falls slowly at first (photosynthesis is nearly saturated), then steeply.
 */
export function carbonSupply(stomata: number, opening: number): number {
  if (stomata >= opening) return 1
  const r = stomata / opening
  return (r * (1 + CO2_HALF)) / (r + CO2_HALF)
}

/** The aperture `days` later, on its way to `target`. Exact for a constant target, so any step is stable. */
export function relaxStomata(stomata: number, target: number, days: number, p: Pick<StomatalSpec, 'openMinutes' | 'closeMinutes'>): number {
  const minutes = target > stomata ? p.openMinutes : p.closeMinutes
  return clamp01(stomata + (target - stomata) * (1 - Math.exp((-days * 1440) / minutes)))
}
