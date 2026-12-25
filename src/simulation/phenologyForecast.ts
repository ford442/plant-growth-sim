/**
 * What the calendar holds next for a plant (pure): its phenology run forward through a year
 * of *normal* weather — the climate's seasonal means with an ordinary day / night swing, no
 * storms and no anomalies. A forecast, not a peek at the seeded weather: a warm spell can
 * still bring the buds forward.
 */
import { CLIMATE_PRESETS, diurnalWave, normalTemperature, seasonOf, type ClimateState } from './climate'
import { stepPhenology, type PhenologyState, type PhenoStage } from './phenology'
import { SPECIES_PHYSIOLOGY } from './physiology'
import type { SpeciesId } from './species'

export interface PhenologyEvent {
  /** The stage the plant enters. */
  stage: PhenoStage
  from: PhenoStage
  /** Days from now. */
  inDays: number
}

/** Look this far ahead. */
const HORIZON_DAYS = 400
/** Temperature samples a day (every six hours). */
const SAMPLES = 4

/** The next change of stage, or null: none within a year, no seasons, or the plant is dead. */
export function nextPhenologyEvent(species: SpeciesId, phenology: PhenologyState, climate: ClimateState): PhenologyEvent | null {
  if (climate.manual || phenology.stage === 'dead') return null
  const spec = SPECIES_PHYSIOLOGY[species].phenology
  const preset = CLIMATE_PRESETS[climate.preset]
  const swing = preset.tDiurnal * (1 - 0.55 * preset.cloud)
  const step = 1 / SAMPLES
  let s = phenology
  for (let d = 0; d < HORIZON_DAYS; d++) {
    // the day length and the normal move slowly: once a day is enough
    const season = seasonOf({ ...climate, day: climate.day + d })!
    for (let k = 0; k < SAMPLES; k++) {
      const day = climate.day + d + k * step
      s = stepPhenology(s, spec, season, normalTemperature(climate, day) + swing * diurnalWave(day), step)
      if (s.stage !== phenology.stage) return { stage: s.stage, from: phenology.stage, inDays: d + (k + 1) * step }
    }
  }
  return null
}
