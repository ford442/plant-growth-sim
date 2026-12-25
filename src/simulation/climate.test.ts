import { describe, expect, it } from 'vitest'
import {
  CLIMATE_PRESET_IDS,
  CLIMATE_PRESETS,
  MANUAL_CLIMATE,
  calendarDate,
  climateWeather,
  createClimate,
  daySummary,
  rainBetween,
  seasonName,
  seasonOf,
  stepClimate,
  stormsOn,
  type ClimateState,
} from './climate'
import { PLANT_STEP_DAYS, advanceClock } from './clock'

/** Run the climate through real frames, as the store does. */
function run(speed: number, days: number, fps = 60, from: ClimateState = createClimate()): ClimateState {
  let s = from
  let acc = 0
  let steps = 0
  const want = Math.round(days / PLANT_STEP_DAYS)
  while (steps < want) {
    const r = advanceClock(
      s,
      (c, d) => {
        if (steps >= want) return c
        steps++
        return stepClimate(c, d)
      },
      acc,
      { dt: 1 / fps, speed, playing: true },
    )
    s = r.state
    acc = r.accumulator
  }
  return s
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length

/** Hourly weather over whole years. */
function hourly(c: ClimateState, years: number) {
  const out: (ReturnType<typeof climateWeather> & { day: number })[] = []
  for (let h = 0; h < 365 * 24 * years; h++) {
    const day = c.day + h / 24
    out.push({ ...climateWeather({ ...c, day }, 1 / 24), day })
  }
  return out
}

describe('determinism', () => {
  it('gives the same weather on the same day at any speed and frame rate', () => {
    const slow = run(0.3, 40)
    expect(run(3, 40)).toEqual(slow)
    expect(run(1.1, 40, 24)).toEqual(slow)
    expect(climateWeather(run(3, 40))).toEqual(climateWeather(slow))
  })

  it('gives another year for another seed', () => {
    const a = createClimate({ day: 200 })
    expect(climateWeather({ ...a, seed: 1 })).not.toEqual(climateWeather({ ...a, seed: 2 }))
  })

  it('needs nothing replayed: the rain of a day depends only on the seed and the day', () => {
    const c = createClimate()
    expect(rainBetween(c, 200, 201)).toBe(rainBetween(run(1, 5), 200, 201))
  })

  it('stands still while manual, and never mutates its input', () => {
    expect(stepClimate(MANUAL_CLIMATE, 1)).toBe(MANUAL_CLIMATE)
    const c = Object.freeze(createClimate())
    expect(stepClimate(c, 0)).toBe(c)
    expect(stepClimate(c, 0.5).day).toBe(c.day + 0.5)
  })
})

describe('rain', () => {
  it('delivers each storm once, however the time is cut up', () => {
    const c = createClimate()
    let cut = 0
    for (let i = 0; i < 30 * 48; i++) cut += rainBetween(c, 100 + i / 48, 100 + (i + 1) / 48)
    const whole = rainBetween(c, 100, 130)
    expect(whole).toBeGreaterThan(10)
    expect(cut).toBeCloseTo(whole, 6)
  })

  it('is a Poisson process with exponential depths', () => {
    const preset = { ...CLIMATE_PRESETS.temperate, stormSeasonal: 0 }
    const counts: number[] = []
    const depths: number[] = []
    for (let d = 0; d < 20_000; d++) {
      const storms = stormsOn(7, preset, d)
      counts.push(storms.length)
      for (const s of storms) depths.push(s.depth)
    }
    const m = mean(counts)
    expect(m).toBeCloseTo(preset.storms, 1)
    expect(mean(counts.map((n) => (n - m) ** 2)) / m).toBeCloseTo(1, 1) // variance = mean
    const depth = mean(depths)
    expect(depth / preset.stormDepth).toBeCloseTo(1, 1)
    expect(Math.sqrt(mean(depths.map((x) => (x - depth) ** 2))) / depth).toBeCloseTo(1, 1) // sd = mean
  })

  it('falls at the season each climate has it', () => {
    const c = createClimate({ preset: 'mediterranean' })
    let winter = 0
    let summer = 0
    for (let y = 0; y < 20; y++) {
      winter += rainBetween(c, y * 365, y * 365 + 60)
      summer += rainBetween(c, y * 365 + 180, y * 365 + 240)
    }
    expect(winter).toBeGreaterThan(2.5 * summer)
  })
})

describe('the weather of a year', () => {
  it.each(CLIMATE_PRESET_IDS)('%s has the means it was given, and stays within physical bounds', (preset) => {
    const p = CLIMATE_PRESETS[preset]
    const hours = hourly(createClimate({ preset, day: 0 }), 3)
    expect(Math.abs(mean(hours.map((h) => h.temperature)) - p.tMean)).toBeLessThan(1)
    for (const h of hours) {
      expect(h.light).toBeGreaterThanOrEqual(0)
      expect(h.light).toBeLessThanOrEqual(1)
      expect(h.humidity).toBeGreaterThanOrEqual(0.1)
      expect(h.humidity).toBeLessThanOrEqual(1)
      expect(h.precipitation).toBeGreaterThanOrEqual(0)
      expect(h.wind).toBeGreaterThanOrEqual(0)
    }
  })

  it('is warmest in the afternoon, dark at night, and humid in the rain', () => {
    const hours = hourly(createClimate({ day: 150 }), 0.25)
    const at = (h: number) => hours.filter((x) => Math.abs((x.day % 1) * 24 - h) < 0.01)
    expect(mean(at(15).map((h) => h.temperature))).toBeGreaterThan(mean(at(3).map((h) => h.temperature)) + 4)
    expect(at(0).every((h) => h.light === 0)).toBe(true)
    expect(mean(at(12).map((h) => h.light))).toBeGreaterThan(0.6)
    const wet = hours.filter((h) => h.precipitation > 0.3)
    expect(mean(wet.map((h) => h.humidity))).toBeGreaterThan(mean(hours.map((h) => h.humidity)) + 0.08)
  })

  it('has gusts that keep the same spread whatever the step', () => {
    const spread = (step: number) => {
      let c = createClimate()
      const xs: number[] = []
      for (let i = 0; i < 6000; i++) {
        c = stepClimate(c, step)
        xs.push(c.gust)
      }
      return Math.sqrt(mean(xs.map((x) => x * x)))
    }
    expect(spread(1 / 48)).toBeCloseTo(1, 0.8)
    expect(spread(1 / 12)).toBeCloseTo(1, 0.8)
  })

  it('applies the user’s offsets', () => {
    const c = createClimate({ day: 170.5 })
    const base = climateWeather(c)
    const w = climateWeather({ ...c, offsets: { temperature: 5, humidity: -0.1, light: 0.5, precipitation: 0, wind: 2 } })
    expect(w.temperature).toBeCloseTo(base.temperature + 5, 9)
    expect(w.humidity).toBeCloseTo(base.humidity - 0.1, 9)
    expect(w.light).toBeCloseTo(base.light / 2, 9)
    expect(w.wind).toBeCloseTo(base.wind * 2, 9)
    expect(w.precipitation).toBe(0)
  })
})

describe('the calendar', () => {
  it('starts on 1 April and names dates and seasons', () => {
    const c = createClimate()
    expect(calendarDate(c.day)).toBe('1 Apr')
    expect(calendarDate(364.9)).toBe('31 Dec')
    expect(calendarDate(365)).toBe('1 Jan')
    expect(seasonName(c, 172)).toBe('Summer')
    expect(seasonName(c, 10)).toBe('Winter')
  })

  it('has no season under manual weather', () => {
    expect(seasonOf(MANUAL_CLIMATE)).toBeNull()
    expect(seasonOf(undefined)).toBeNull()
  })

  it('opens a new wood year at the winter solstice', () => {
    const year = (day: number) => seasonOf(createClimate({ day }))!.ringYear
    expect(year(354)).toBe(year(90))
    expect(year(355)).toBe(year(90) + 1)
    expect(year(355 + 365)).toBe(year(90) + 2)
  })

  it('sums a day up', () => {
    const c = createClimate({ day: 172.3 })
    const d = daySummary(c)
    expect(d.tMax).toBeGreaterThan(d.tMin + 2)
    expect(d.photoperiod).toBeGreaterThan(16)
    expect(d.noon.light).toBeGreaterThan(0.2)
    expect(daySummary({ ...c, day: 172.9 })).toEqual({ ...d })
  })
})
