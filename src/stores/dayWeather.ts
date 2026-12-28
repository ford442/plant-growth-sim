import { daySummary, type ClimateState, type DaySummary } from '../simulation/climate'
import { STEPS_PER_DAY } from '../simulation/plantSession'
import type { SimState } from './simStore'
import type { WeatherState } from '../simulation/weather'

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

/**
 * The growth rate a readout should show, biomass per day. The rate itself is zero every night, so
 * with a climate running this is the last whole day's mean, or today's so far until the focused
 * plant has one. Hand-set weather has no nights: then it is the rate as it is.
 */
export function readoutGrowth(s: Pick<SimState, 'climate' | 'growthRate' | 'history' | 'today' | 'focusId' | 'species' | 'age'>): number {
  if (s.climate.manual) return s.growthRate
  const day = s.history[s.history.length - 1]
  // (a slot replanted since then has a plant younger than the day in progress)
  const same = day?.id === s.focusId && day.species === s.species && s.age * STEPS_PER_DAY > s.today.steps + 0.5
  return (same ? day.growth : null) ?? s.today.growth
}
