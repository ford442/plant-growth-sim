import type { CensusRecord } from '../../../simulation/ecosystem/ecosystem'
import { SmallMultiples } from '../../../components/charts/SmallMultiples'
import { populationColumns, populationSeries, thin, yearly } from './populationSeries'
import { m } from '../../../i18n'

/**
 * Plants per species over the years: one small line each, all on the same two scales, so heights
 * compare between rows. The table has a row a year.
 */
export function PopulationChart({ census }: { census: readonly CensusRecord[] }) {
  const points = thin(census)
  const series = populationSeries(points)
  const top = Math.max(4, ...series.flatMap((s) => s.counts))
  const name = (s: (typeof series)[number]) => m.explain.plant.name[s.species]

  return (
    <SmallMultiples
      className="population"
      heading={m.population.heading}
      xs={points.map((c) => c.day)}
      position={(i) => (i === null ? m.population.now : m.population.year((points[i].day / 365).toFixed(1)))}
      label={m.population.keys}
      lines={series.map((s) => ({
        id: s.species,
        name: name(s),
        top,
        values: s.counts,
        format: String,
        label: m.population.row(name(s), s.counts[s.counts.length - 1], Math.max(...s.counts)),
      }))}
      table={{
        summary: m.population.table,
        columns: [m.population.yearColumn, ...series.map(name)],
        rows: () => yearly(census).map(({ year, counts }) => ({ head: String(year), cells: populationColumns(series.map((s) => s.species), counts).map(String) })),
      }}
    />
  )
}
