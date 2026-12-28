import { describe, expect, it } from 'vitest'
import { toCsv, type Column, type Row } from '../../../export/table'
import { createClimate } from '../../../simulation/climate'
import type { CensusRecord } from '../../../simulation/ecosystem/ecosystem'
import { applyPlantEvent, createPlantSession, stepSession, STEPS_PER_DAY } from '../../../simulation/plantSession'
import { SPECIES_IDS } from '../../../simulation/species'
import { CENSUS_COLUMNS, censusCsv, growthJson, HISTORY_COLUMNS, historyCsv } from './growthData'

/** A reader of its own (RFC 4180), so the writer is not checked against itself. */
function readCsv(text: string): string[][] {
  const rows: string[][] = [[]]
  let field = ''
  let quoted = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      if (c !== '"') field += c
      else if (text[i + 1] === '"') field += text[++i]
      else quoted = false
    } else if (c === '"') quoted = true
    else if (c === ',' || c === '\r') {
      rows[rows.length - 1].push(field)
      field = ''
      if (c === '\r') {
        i++
        rows.push([])
      }
    } else field += c
  }
  rows.pop() // (the file ends with a line end)
  return rows
}

/** CSV text → the rows it was written from; `texts` are the columns that hold words. */
function parse(text: string, texts: string[]): Row[] {
  const [head, ...lines] = readCsv(text)
  return lines.map((cells) => {
    expect(cells).toHaveLength(head.length)
    return Object.fromEntries(head.map((key, i) => [key, cells[i] === '' ? null : texts.includes(key) ? cells[i] : Number(cells[i])]))
  })
}

const WORDS = ['plant', 'species', 'limiting_factor', 'season_stage']

/** A few days of a garden, with a change of focus and a day from an old save. */
function garden() {
  let s = createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather: { temperature: 20, humidity: 0.6, light: 0.8, precipitation: 0, wind: 1 }, climate: createClimate(), ecosystem: true })
  const days = (n: number) => {
    for (let i = 0; i < n * STEPS_PER_DAY; i++) s = stepSession(s)
  }
  days(3)
  s = applyPlantEvent(s, { kind: 'focus', id: 'p1' })
  days(2)
  const history = s.history.map((h, i) => (i === 1 ? { ...h, biomass: null, nutrientStatus: null } : h))
  const census: CensusRecord[] = [...s.ecosystem!.census, { day: 10, counts: [3, 1, 1, 4, 0, 2] }]
  return { history, census }
}

describe('growth data files', () => {
  const { history, census } = garden()

  it('round-trips the history through CSV and JSON, every number exact', () => {
    const rows = parse(historyCsv(history), WORDS)
    expect(rows).toHaveLength(history.length)
    rows.forEach((row, i) => {
      const h = history[i]
      expect(row).toEqual({
        day: h.day,
        plant: h.id,
        species: h.species,
        height_m: h.height,
        biomass: h.biomass,
        growth_per_day: h.growth,
        limiting_factor: h.limiting,
        water_status: h.waterStatus,
        nutrient_status: h.nutrientStatus,
        development_stage: h.lsystemProgress,
        season_stage: h.phenology!.stage,
        temperature_c: h.weather?.temperature ?? null,
        light: h.weather?.light ?? null,
        humidity: h.weather?.humidity ?? null,
        rain_mm_per_h: h.weather?.precipitation ?? null,
        wind_m_per_s: h.weather?.wind ?? null,
      })
    })
    expect(new Set(rows.map((r) => r['plant']))).toEqual(new Set(['p0', 'p1']))
    expect((JSON.parse(growthJson(history, census)) as { history: Row[] }).history).toEqual(rows)
  })

  it('round-trips the census', () => {
    const rows = parse(censusCsv(census), [])
    expect(rows.map((r) => ({ day: r['day'], counts: SPECIES_IDS.map((id) => r[id]) }))).toEqual(census)
    const file = JSON.parse(growthJson(history, census)) as { format: string; version: number; census: Row[] }
    expect(file).toMatchObject({ format: 'plantlab-growth', version: 1 })
    expect(file.census).toEqual(rows)
    expect(JSON.parse(growthJson(history, null))).toMatchObject({ census: null })
  })

  it('names every column once', () => {
    for (const columns of [HISTORY_COLUMNS, CENSUS_COLUMNS]) {
      const keys = columns.map((c) => c.key)
      expect(new Set(keys).size).toBe(keys.length)
    }
  })

  it('quotes what would break a line', () => {
    const columns: Column<string>[] = [{ key: 'a', read: (t) => t }, { key: 'b', read: () => 1 }]
    const nasty = ['plain', 'a, b', 'say "hi"', 'two\r\nlines']
    expect(parse(toCsv(columns, nasty), ['a']).map((r) => r['a'])).toEqual(nasty)
  })
})
