import { daySummary, type ClimateState, type DaySummary } from '../simulation/climate'
import type { WeatherState } from './simStore'

let held: { key: string; climate: Pick<ClimateState, 'offsets'>; day: DaySummary } | null = null

/** Today's summary, worked out once a day (and once a change of settings). */
export function today(c: ClimateState): DaySummary {
  const key = `${c.preset}:${c.seed}:${Math.floor(c.day)}`
  if (!held || held.key !== key || held.climate.offsets !== c.offsets) held = { key, climate: c, day: daySummary(c) }
  return held.day
}

/**
 * The weather a readout should judge the plants by. At the usual speeds the hours race past, and
 * "too dark" every other second says nothing: with a climate running this is the day's noon,
 * under hand-set weather it is the weather.
 */
export function readoutWeather(s: { climate: ClimateState; weather: WeatherState }): WeatherState {
  return s.climate.manual ? s.weather : today(s.climate).noon
}
