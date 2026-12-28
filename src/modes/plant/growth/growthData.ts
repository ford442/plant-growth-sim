/** The focused plant's history and the garden's census as data files. Loaded when one is asked for. */
import { toCsv, toRows, type Column } from '../../../export/table'
import { downloadBlob, fileStamp } from '../../../persistence/download'
import type { CensusRecord } from '../../../simulation/ecosystem/ecosystem'
import type { HistoryRecord } from '../../../simulation/plantSession'
import { SPECIES_IDS } from '../../../simulation/species'
import { useSimStore } from '../../../stores/simStore'

/**
 * A row per day. The history follows the focus, so `plant` and `species` say whose day it was.
 * Height, biomass, water and nutrition are as they stood when the day ended; growth and the weather
 * are the day's means.
 */
export const HISTORY_COLUMNS: readonly Column<HistoryRecord>[] = [
  { key: 'day', read: (h) => h.day },
  { key: 'plant', read: (h) => h.id },
  { key: 'species', read: (h) => h.species },
  { key: 'height_m', read: (h) => h.height },
  { key: 'biomass', read: (h) => h.biomass },
  { key: 'growth_per_day', read: (h) => h.growth },
  { key: 'limiting_factor', read: (h) => h.limiting },
  { key: 'water_status', read: (h) => h.waterStatus },
  { key: 'nutrient_status', read: (h) => h.nutrientStatus },
  { key: 'development_stage', read: (h) => h.lsystemProgress },
  { key: 'season_stage', read: (h) => h.phenology?.stage ?? null },
  { key: 'temperature_c', read: (h) => h.weather && h.weather.temperature },
  { key: 'light', read: (h) => h.weather && h.weather.light },
  { key: 'humidity', read: (h) => h.weather && h.weather.humidity },
  { key: 'rain_mm_per_h', read: (h) => h.weather && h.weather.precipitation },
  { key: 'wind_m_per_s', read: (h) => h.weather && h.weather.wind },
]

/** Plants of each species standing in the garden, every ten days. */
export const CENSUS_COLUMNS: readonly Column<CensusRecord>[] = [
  { key: 'day', read: (c) => c.day },
  ...SPECIES_IDS.map((species, i) => ({ key: species, read: (c: CensusRecord) => c.counts[i] })),
]

export const historyCsv = (history: readonly HistoryRecord[]) => toCsv(HISTORY_COLUMNS, history)
export const censusCsv = (census: readonly CensusRecord[]) => toCsv(CENSUS_COLUMNS, census)

/** Both tables in one file; `census` is null where the plants do not share a garden. */
export const growthJson = (history: readonly HistoryRecord[], census: readonly CensusRecord[] | null) =>
  JSON.stringify({ format: 'plantlab-growth', version: 1, history: toRows(HISTORY_COLUMNS, history), census: census && toRows(CENSUS_COLUMNS, census) }, null, 1)

export type GrowthFile = 'history' | 'census' | 'json'

export function downloadGrowth(file: GrowthFile, now = new Date()): void {
  const { history, ecosystem } = useSimStore.getState()
  const census = ecosystem && ecosystem.census
  const csv = (text: string, name: string) => downloadBlob(new Blob([text], { type: 'text/csv' }), `plantlab-${name}-${fileStamp(now)}.csv`)
  if (file === 'history') csv(historyCsv(history), 'history')
  else if (file === 'census') csv(censusCsv(census ?? []), 'census')
  else downloadBlob(new Blob([growthJson(history, census)], { type: 'application/json' }), `plantlab-growth-${fileStamp(now)}.json`)
}
