import type { SoilState, SoilWeather } from '../simulation/SoilField'

const clamp01 = (x: number) => Math.max(0, Math.min(1, x))

/**
 * A `SoilPlant.transpiration` for tests of the soil alone: leaves that only follow light and the
 * dryness of the air at the soil's temperature, with no stomata. It is what the soil itself used to
 * work out, term for term, so runs recorded then still hold the soil's physics to the last digit.
 */
export function openLeaves(soil: Pick<SoilState, 'temperature'>, w: SoilWeather, days: number): number {
  const temperature = soil.temperature + (w.temperature - soil.temperature) * (1 - Math.exp(-days / 2))
  return clamp01(w.light) * (clamp01((temperature + 5) / 30) * (0.35 + 0.65 * (1 - w.humidity)) * (1 + 0.05 * w.wind))
}
