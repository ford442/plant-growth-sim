/** The census as one line per species (pure; `PopulationChart.tsx` draws it). */
import type { CensusRecord } from '../../../simulation/ecosystem/ecosystem'
import { SPECIES_IDS, type SpeciesId } from '../../../simulation/species'

export interface PopulationSeries {
  species: SpeciesId
  counts: number[]
}

/** Most points a line is drawn with; a longer census is thinned evenly, its newest entry kept. */
export const MAX_POINTS = 160

export function thin(census: readonly CensusRecord[], most = MAX_POINTS): CensusRecord[] {
  if (census.length <= most) return [...census]
  const every = Math.ceil(census.length / most)
  return census.filter((_, i) => (census.length - 1 - i) % every === 0)
}

/** Every species that was ever there, in the fixed order of `SPECIES_IDS`. */
export const populationSeries = (census: readonly CensusRecord[]): PopulationSeries[] =>
  SPECIES_IDS.map((species, i) => ({ species, counts: census.map((c) => c.counts[i]) })).filter((s) => s.counts.some((n) => n > 0))

/** One row a year for the table: the census nearest to a year after the last one. */
export function yearly(census: readonly CensusRecord[]): { year: number; counts: number[] }[] {
  const rows: { year: number; counts: number[] }[] = []
  for (const c of census) {
    const year = Math.floor(c.day / 365)
    if (rows.length === 0 || year > rows[rows.length - 1].year) rows.push({ year, counts: c.counts })
  }
  return rows
}

/** `counts` (in the order of `SPECIES_IDS`) for just these species. */
export const populationColumns = (species: readonly SpeciesId[], counts: readonly number[]) => species.map((s) => counts[SPECIES_IDS.indexOf(s)])
