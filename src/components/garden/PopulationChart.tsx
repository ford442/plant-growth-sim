import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { CensusRecord } from '../../simulation/ecosystem/ecosystem'
import { populationColumns, populationSeries, thin, yearly } from './populationSeries'
import { m } from '../../i18n'

const W = 132
const H = 22
/** Room for the line's own width and the end dot. */
const PAD = 3

/**
 * Plants per species over the years: one small line each, all on the same two scales, so heights
 * compare between rows and no colour has to be told from another. Pointing at any of them (or the
 * arrow keys) reads every species at that date; the table has a row a year.
 */
export function PopulationChart({ census }: { census: readonly CensusRecord[] }) {
  const [at, setAt] = useState<number | null>(null)
  const points = thin(census)
  const series = populationSeries(points)
  const last = points.length - 1
  const shown = Math.min(at ?? last, last)
  const first = points[0].day
  const span = Math.max(1, points[last].day - first)
  const most = Math.max(4, ...series.flatMap((s) => s.counts))
  const x = (i: number) => PAD + ((points[i].day - first) / span) * (W - 2 * PAD)
  const y = (n: number) => H - PAD - (n / most) * (H - 2 * PAD)

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    const t = ((e.clientX - box.left) / box.width) * W
    let best = 0
    for (let i = 1; i <= last; i++) if (Math.abs(x(i) - t) < Math.abs(x(best) - t)) best = i
    setAt(best)
  }
  const key = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0
    if (step === 0) return
    e.preventDefault()
    setAt(Math.max(0, Math.min(last, shown + step)))
  }
  const date = m.population.year((points[shown].day / 365).toFixed(1))

  return (
    <div className="population">
      <div className="population-head">
        <span>{m.population.heading}</span>
        <span>{at === null ? m.population.now : date}</span>
      </div>
      <div className="population-rows" tabIndex={0} role="group" aria-label={m.population.keys(date)} onKeyDown={key} onBlur={() => setAt(null)}>
        {series.map(({ species, counts }) => (
          <div className="population-row" key={species}>
            <span className="population-name">{m.explain.plant.name[species]}</span>
            <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={m.population.row(m.explain.plant.name[species], counts[last], Math.max(...counts))} onPointerMove={point} onPointerLeave={() => setAt(null)}>
              <line className="population-base" x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} />
              {last > 0 && <polyline className="population-line" points={counts.map((n, i) => `${x(i).toFixed(1)},${y(n).toFixed(1)}`).join(' ')} />}
              {at !== null && <line className="population-hair" x1={x(shown)} x2={x(shown)} y1={0} y2={H} />}
              <circle className="population-dot" cx={x(shown)} cy={y(counts[shown])} r={2.5} />
            </svg>
            <b>{counts[shown]}</b>
          </div>
        ))}
      </div>
      <details className="population-table">
        <summary>{m.population.table}</summary>
        <table>
          <thead>
            <tr>
              <th scope="col">{m.population.yearColumn}</th>
              {series.map((s) => (
                <th scope="col" key={s.species}>
                  {m.explain.plant.name[s.species]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {yearly(census).map(({ year, counts }) => (
              <tr key={year}>
                <th scope="row">{year}</th>
                {populationColumns(series.map((s) => s.species), counts).map((n, i) => (
                  <td key={i}>{n}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  )
}
