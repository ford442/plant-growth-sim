/**
 * The climate generator (pure): a seeded year of weather for one place.
 *
 * {@link ClimateState} is a calendar day plus a gust, and {@link climateWeather} turns it into
 * the five numbers the plants already read ({@link WeatherState}). What each is made of:
 *
 *  - **light**: the sun's elevation (`solar.ts`) for the preset's latitude, dimmed by cloud;
 *  - **temperature**: a seasonal mean, a slow random anomaly (weather systems a few days long)
 *    and a day / night swing that peaks mid-afternoon, smaller under cloud;
 *  - **rain**: a Poisson process of storms, each with an exponential depth and duration;
 *  - **humidity**: up with rain, down as the day warms;
 *  - **wind**: an Ornstein–Uhlenbeck gust about a mean, stronger in storms.
 *
 * All chance comes from a counter-based hash of (seed, stream, index), as `leafNoise` does for
 * leaves: nothing has to be replayed to know the storms of day 200, and the same seed and day
 * give the same weather whatever the speed. The gust is the one value with memory; it is
 * stepped on the plant clock's constant step, so it obeys the same rule.
 *
 * `manual: true` is the app without a climate: the calendar stands still, nothing here touches
 * the weather, and the sliders set it directly. The seasons (`phenology.ts`, the growth rings)
 * run only while the climate does.
 */
import { clamp01, smoothstep } from './color'
import { hash01 } from './LSystem'
import { DAYS_PER_YEAR, dayLength, dayOfYear, hourOfDay, solarPosition } from './solar'
// type-only (erased at build time)
import type { WeatherState } from '../stores/simStore'

export type ClimatePresetId = 'temperate' | 'mediterranean' | 'tropical' | 'continental'

export interface ClimatePreset {
  name: string
  note: string
  /** Degrees north. */
  latitude: number
  /** Annual mean and half the summer–winter difference of the daily mean, °C. */
  tMean: number
  tSeasonal: number
  /** Half the clear-sky day–night difference, °C. */
  tDiurnal: number
  /** Standard-ish size of the day-to-day anomaly, °C. */
  tAnomaly: number
  /** Storms per day: annual mean, seasonal half-range, and the day of the year they peak. */
  storms: number
  stormSeasonal: number
  stormPeak: number
  /** Mean depth (mm) and duration (hours) of a storm. */
  stormDepth: number
  stormHours: number
  /** Mean cloud cover (0–1) and relative humidity (0–1) between storms. */
  cloud: number
  humidity: number
  /** Mean wind and gust size, m/s. */
  wind: number
  gust: number
}

/** Tuned to the character of each climate (annual means and totals are about right), not fitted to a station. */
export const CLIMATE_PRESETS: Record<ClimatePresetId, ClimatePreset> = {
  temperate: {
    name: 'Temperate',
    note: 'Mild and damp, with four clear seasons (49° N).',
    latitude: 49,
    tMean: 11,
    tSeasonal: 8.5,
    tDiurnal: 5,
    tAnomaly: 3,
    storms: 0.42,
    stormSeasonal: 0.06,
    stormPeak: 330,
    stormDepth: 4.8,
    stormHours: 6,
    cloud: 0.42,
    humidity: 0.68,
    wind: 2.6,
    gust: 1.3,
  },
  mediterranean: {
    name: 'Mediterranean',
    note: 'Wet mild winters, long dry summers (37° N).',
    latitude: 37,
    tMean: 17,
    tSeasonal: 7.5,
    tDiurnal: 6,
    tAnomaly: 2,
    storms: 0.19,
    stormSeasonal: 0.17,
    stormPeak: 350,
    stormDepth: 8,
    stormHours: 5,
    cloud: 0.22,
    humidity: 0.56,
    wind: 2.8,
    gust: 1.2,
  },
  tropical: {
    name: 'Tropical',
    note: 'Always warm, twelve-hour days, afternoon downpours in the wet season (5° N).',
    latitude: 5,
    tMean: 26.5,
    tSeasonal: 0.9,
    tDiurnal: 4.5,
    tAnomaly: 0.8,
    storms: 0.55,
    stormSeasonal: 0.3,
    stormPeak: 200,
    stormDepth: 9,
    stormHours: 2.5,
    cloud: 0.4,
    humidity: 0.78,
    wind: 1.8,
    gust: 0.8,
  },
  continental: {
    name: 'Continental',
    note: 'Hot summers and hard winters far from the sea (45° N).',
    latitude: 45,
    tMean: 7.5,
    tSeasonal: 15.5,
    tDiurnal: 6,
    tAnomaly: 3.5,
    storms: 0.26,
    stormSeasonal: 0.1,
    stormPeak: 170,
    stormDepth: 7,
    stormHours: 4,
    cloud: 0.34,
    humidity: 0.6,
    wind: 3,
    gust: 1.5,
  },
}

export const CLIMATE_PRESET_IDS = Object.keys(CLIMATE_PRESETS) as ClimatePresetId[]

/** What the weather sliders do to the generator. Temperature and humidity are added, the rest multiply. */
export interface ClimateOffsets {
  temperature: number // °C
  humidity: number // relative humidity, ±
  light: number // ×
  precipitation: number // ×
  wind: number // ×
}

export const NO_OFFSETS: ClimateOffsets = { temperature: 0, humidity: 0, light: 1, precipitation: 1, wind: 1 }

/** The user's choices (a plant event carries these). */
export interface ClimateSettings {
  /** The weather is set by hand and there are no seasons. */
  manual: boolean
  preset: ClimatePresetId
  offsets: ClimateOffsets
}

export interface ClimateState extends ClimateSettings {
  seed: number
  /** Days since 1 January of the first year, local mean solar time. Does not advance while `manual`. */
  day: number
  /** The wind's departure from its mean, in standard deviations. */
  gust: number
}

/** A run starts on 1 April: the first thing to see is buds opening, and the year ends in winter. */
export const START_DAY = 90
export const CLIMATE_SEED = 20260401

export function createClimate(over: Partial<ClimateState> = {}): ClimateState {
  return { manual: false, preset: 'temperate', offsets: NO_OFFSETS, seed: CLIMATE_SEED, day: START_DAY, gust: 0, ...over }
}

/** What a session has when nobody turned a climate on: hand-set weather. */
export const MANUAL_CLIMATE: ClimateState = Object.freeze(createClimate({ manual: true }))

/** `c`, back at the start of its first year with the same seed and settings. */
export const restartClimate = (c: ClimateState): ClimateState => ({ ...c, day: START_DAY, gust: 0 })

// ---------------------------------------------------------------------------
// Chance
// ---------------------------------------------------------------------------

const STREAM = { stormCount: 1, stormStart: 2, stormHours: 3, stormDepth: 4, cloud: 5, anomaly: 6, gustA: 7, gustB: 8 } as const

/** Uniform [0, 1) for draw number `index` of one stream. */
function draw(seed: number, stream: number, index: number): number {
  return hash01((Math.imul(seed, 0x9e3779b1) + Math.imul(stream, 0x5bd1e995) + index) | 0)
}

/** A smooth curve through one uniform draw per `period` days. */
function drift(seed: number, stream: number, day: number, period: number): number {
  const x = day / period
  const i = Math.floor(x)
  const a = draw(seed, stream, i)
  return a + (draw(seed, stream, i + 1) - a) * smoothstep(0, 1, x - i)
}

// ---------------------------------------------------------------------------
// Storms
// ---------------------------------------------------------------------------

export interface Storm {
  /** Climate day it starts, and how long it lasts (≤ 1 day). */
  start: number
  days: number
  /** Total rain, mm. */
  depth: number
}

const MAX_STORMS_PER_DAY = 4
const yearWave = (day: number, peak: number) => Math.cos((2 * Math.PI * (dayOfYear(day) - peak)) / DAYS_PER_YEAR)

/** Storms expected per day at this time of the year. */
export function stormRate(preset: ClimatePreset, day: number): number {
  return Math.max(0, preset.storms + preset.stormSeasonal * yearWave(day, preset.stormPeak))
}

/** The storms that start on whole day `d`. */
export function stormsOn(seed: number, preset: ClimatePreset, d: number): Storm[] {
  // Poisson count by inversion of one uniform draw
  const rate = stormRate(preset, d)
  let u = draw(seed, STREAM.stormCount, d)
  let p = Math.exp(-rate)
  let n = 0
  while (u >= p && n < MAX_STORMS_PER_DAY) {
    u -= p
    n++
    p *= rate / n
  }
  const storms: Storm[] = []
  for (let k = 0; k < n; k++) {
    const i = d * MAX_STORMS_PER_DAY + k
    const exponential = (stream: number) => -Math.log(1 - draw(seed, stream, i))
    storms.push({
      start: d + draw(seed, STREAM.stormStart, i),
      days: Math.max(1 / 24, Math.min(1, (exponential(STREAM.stormHours) * preset.stormHours) / 24)),
      depth: exponential(STREAM.stormDepth) * preset.stormDepth,
    })
  }
  return storms
}

/** Fraction of a storm's depth fallen after `x` of its duration: rain builds up and dies away as a half sine. */
const fallen = (x: number) => (1 - Math.cos(Math.PI * clamp01(x))) / 2

/** Rain between two climate days, mm (before the user's factor). */
export function rainBetween(c: Pick<ClimateState, 'seed' | 'preset'>, from: number, to: number): number {
  const preset = CLIMATE_PRESETS[c.preset]
  let mm = 0
  for (let d = Math.floor(from) - 1; d <= Math.floor(to); d++) {
    for (const s of stormsOn(c.seed, preset, d)) {
      mm += s.depth * (fallen((to - s.start) / s.days) - fallen((from - s.start) / s.days))
    }
  }
  return mm
}

/** Hours the sky takes to cloud over before a storm, and to clear after it. */
const STORM_EDGE = 2 / 24

/** 0 in clear air, 1 in the middle of a storm. */
function storminess(c: ClimateState): number {
  const preset = CLIMATE_PRESETS[c.preset]
  let most = 0
  const today = Math.floor(c.day)
  for (let d = today - 1; d <= today + 1; d++) {
    for (const s of stormsOn(c.seed, preset, d)) {
      const inside = smoothstep(-STORM_EDGE, 0, c.day - s.start) * smoothstep(-STORM_EDGE, 0, s.start + s.days - c.day)
      if (inside > most) most = inside
    }
  }
  return most
}

// ---------------------------------------------------------------------------
// The step, and the weather it gives
// ---------------------------------------------------------------------------

/** Days over which a gust is forgotten. */
const GUST_MEMORY = 0.12
/** Gust draws are numbered in half-hour slots, the plant clock's step. */
const GUST_SLOTS_PER_DAY = 48

/** Advance the calendar and the gust by `days`. Pure; a manual climate (or no time) is returned as it is. */
export function stepClimate(c: ClimateState, days: number): ClimateState {
  if (c.manual || !(days > 0) || !Number.isFinite(days)) return c
  const day = c.day + days
  const slot = Math.round(day * GUST_SLOTS_PER_DAY)
  // the exact step of an Ornstein–Uhlenbeck process, so its spread does not depend on `days`
  const keep = Math.exp(-days / GUST_MEMORY)
  const radius = Math.sqrt(-2 * Math.log(1 - draw(c.seed, STREAM.gustA, slot)))
  const normal = radius * Math.cos(2 * Math.PI * draw(c.seed, STREAM.gustB, slot))
  return { ...c, day, gust: c.gust * keep + Math.sqrt(1 - keep * keep) * normal }
}

/** Coldest day of the year: the seasons lag the solstice by a month. */
const COLDEST_DAY = 20
/** Warmest hour of the day. */
const WARMEST_HOUR = 15

/** Daily mean temperature normal for this day of the year, °C, with the user's offset. */
export function normalTemperature(c: ClimateSettings, day: number): number {
  const p = CLIMATE_PRESETS[c.preset]
  return p.tMean - p.tSeasonal * yearWave(day, COLDEST_DAY) + c.offsets.temperature
}

/** The day / night swing as a fraction of its half-range: +1 mid-afternoon, −1 before dawn. */
export const diurnalWave = (day: number) => Math.cos(((hourOfDay(day) - WARMEST_HOUR) * Math.PI) / 12)

/** Cloud between storms, 0–1; drifts over a couple of days. */
export function fairCloud(c: Pick<ClimateState, 'seed' | 'preset'>, day: number): number {
  return clamp01(CLIMATE_PRESETS[c.preset].cloud + (drift(c.seed, STREAM.cloud, day, 1.7) - 0.5) * 0.9)
}

/** Clear-sky light, relative PAR 0–1, for a sun this high (radians). */
const clearSky = (elevation: number) => (elevation > 0 ? Math.min(1, 1.04 * Math.pow(Math.sin(elevation), 0.75)) : 0)

/**
 * The weather at `c.day`; `days` is the step it stands for, over which the rain is averaged
 * (so a storm delivers exactly its depth however it falls across the steps).
 */
export function climateWeather(c: ClimateState, days = 1 / GUST_SLOTS_PER_DAY): WeatherState {
  const p = CLIMATE_PRESETS[c.preset]
  const o = c.offsets
  const storm = storminess(c)
  const fair = fairCloud(c, c.day)
  const cloud = fair + (0.95 - fair) * storm

  const anomaly = (drift(c.seed, STREAM.anomaly, c.day, 4) - 0.5) * 2 * p.tAnomaly
  const swing = p.tDiurnal * (1 - 0.55 * fair) * diurnalWave(c.day)
  const temperature = normalTemperature(c, c.day) + anomaly + swing - 2 * storm

  const humidity = p.humidity - 0.018 * swing + 0.12 * (fair - p.cloud) + (0.96 - p.humidity) * storm + o.humidity
  const { elevation } = solarPosition(c.day, p.latitude)
  return {
    temperature: Math.max(-60, Math.min(60, temperature)),
    humidity: Math.max(0.1, Math.min(1, humidity)),
    light: clamp01(clearSky(elevation) * (1 - 0.68 * Math.pow(cloud, 1.5)) * o.light),
    precipitation: Math.min(200, (rainBetween(c, c.day - days, c.day) / (24 * days)) * o.precipitation),
    wind: Math.max(0, Math.min(60, (p.wind * (1 + 0.6 * storm) + p.gust * c.gust) * o.wind)),
  }
}

export interface DaySummary {
  tMin: number
  tMax: number
  /** Rain over the calendar day, mm. */
  rain: number
  /** Hours of daylight. */
  photoperiod: number
  /** The weather at noon with an average wind: what "today" is like, steady while the hours race by. */
  noon: WeatherState
}

/** The calendar day `c` is in, as a forecast would put it. */
export function daySummary(c: ClimateState): DaySummary {
  const d = Math.floor(c.day)
  const at = (hour: number) => climateWeather({ ...c, day: d + hour / 24, gust: 0 })
  let tMin = Infinity
  let tMax = -Infinity
  for (let h = 0; h < 24; h += 3) {
    const { temperature } = at(h)
    tMin = Math.min(tMin, temperature)
    tMax = Math.max(tMax, temperature)
  }
  return {
    tMin,
    tMax,
    rain: rainBetween(c, d, d + 1) * c.offsets.precipitation,
    photoperiod: dayLength(c.day, CLIMATE_PRESETS[c.preset].latitude),
    noon: at(12),
  }
}

// ---------------------------------------------------------------------------
// The season, as the plants feel it
// ---------------------------------------------------------------------------

/** What a plant can sense of the time of the year. */
export interface SeasonInput {
  /** Hours of daylight. */
  photoperiod: number
  /** Are the days getting shorter? */
  shortening: boolean
  /** Normal daily mean temperature, °C. */
  normal: number
  /**
   * The wood year: it turns at the winter solstice, so one ring is one summer. `phase` is the
   * position in the growing season, below 0 before it and above 1 after it.
   */
  ringYear: number
  ringPhase: number
}

/** The winter solstice, and the growing season of the cambium (early March to late October). */
const SOLSTICE_DAY = 355
const GROWTH_START = 75
const GROWTH_END = 310

/** The season at `c.day`, or null while the weather is manual (then there is none). */
export function seasonOf(c: ClimateState | undefined): SeasonInput | null {
  if (!c || c.manual) return null
  const { latitude } = CLIMATE_PRESETS[c.preset]
  const photoperiod = dayLength(c.day, latitude)
  const sinceSolstice = c.day + DAYS_PER_YEAR - SOLSTICE_DAY
  const ringYear = Math.floor(sinceSolstice / DAYS_PER_YEAR)
  return {
    photoperiod,
    shortening: dayLength(c.day + 1, latitude) < photoperiod,
    normal: normalTemperature(c, c.day),
    ringYear,
    ringPhase: (sinceSolstice - ringYear * DAYS_PER_YEAR - GROWTH_START) / (GROWTH_END - GROWTH_START),
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]

/** Day of the year each month starts on. */
export const MONTH_STARTS: readonly number[] = MONTH_DAYS.map((_, m) => MONTH_DAYS.slice(0, m).reduce((a, b) => a + b, 0))

/** "12 Jun" for a climate day. */
export function calendarDate(day: number): string {
  const d = Math.floor(dayOfYear(day))
  let m = 11
  while (MONTH_STARTS[m] > d) m--
  return `${d - MONTH_STARTS[m] + 1} ${MONTHS[m]}`
}

/** The name of the season: by the calendar, or wet / dry inside the tropics. */
export function seasonName(c: ClimateSettings, day: number): string {
  const p = CLIMATE_PRESETS[c.preset]
  if (p.latitude < 23.5) return stormRate(p, day) >= p.storms ? 'Wet season' : 'Dry season'
  const d = dayOfYear(day)
  if (d < 59 || d >= 334) return 'Winter'
  return d < 151 ? 'Spring' : d < 243 ? 'Summer' : 'Autumn'
}
