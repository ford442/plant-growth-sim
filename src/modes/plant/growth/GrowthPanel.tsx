import { useMemo } from 'react'
import { ChartLegend, SmallMultiples, type LineRow } from '../../../components/charts/SmallMultiples'
import type { Values } from '../../../components/charts/chartMath'
import { m } from '../../../i18n'
import { growthText as t } from '../../../i18n/growth'
import type { HistoryRecord } from '../../../simulation/plantSession'
import { appliesTo, useComparisonStore } from '../../../stores/comparisonStore'
import { useSimStore } from '../../../stores/simStore'
import { ComparePicker } from './ComparePicker'
import { changeText } from './compareInputs'
import { alongside, chartedRun, growthSeries, lastBeside, type Measure } from './growthSeries'

const short = (v: number) => v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)
const FORMAT: Record<Measure, (v: number) => string> = {
  height: (v) => t.metres(short(v)),
  biomass: short,
  water: (v) => `${Math.round(v * 100)}%`,
  nutrition: (v) => `${Math.round(v * 100)}%`,
  growth: (v) => m.plantPanel.perDay(v.toFixed(3)),
}
/** The table has the units in its headings. */
const PLAIN: Record<Measure, (v: number) => string> = { ...FORMAT, height: short, growth: (v) => v.toFixed(3) }
/** The top of a scale is a round number: without the zeros. */
const TOP: Record<Measure, (v: number) => string> = {
  height: (v) => t.metres(String(v)),
  biomass: String,
  water: () => '100%',
  nutrition: () => '100%',
  growth: (v) => m.plantPanel.perDay(String(v)),
}

/**
 * The focused plant's history in numbers: a line each for what it became, and under its growth
 * which factor held it back, day by day. With a second run beside it once one has been grown
 * (`ComparePicker`).
 */
export function GrowthPanel() {
  // the history gets a new array once per simulated day, so this re-renders at most that often
  const history = useSimStore((s) => s.history)
  const focusId = useSimStore((s) => s.focusId)
  const species = useSimStore((s) => s.species)
  const run = useMemo(() => chartedRun(history, focusId, species), [history, focusId, species])

  return (
    <div className="panel growth-panel" data-testid="growth">
      <h3>{t.heading}</h3>
      {run.length < 2 ? <p className="tissue-note">{t.wait(m.explain.plant.name[species])}</p> : <Curves run={run} />}
    </div>
  )
}

function Curves({ run }: { run: HistoryRecord[] }) {
  const found = useComparisonStore((s) => s.comparison)
  const journal = useSimStore((s) => s.journal)
  const reached = useSimStore((s) => found !== null && s.steps >= found.steps)
  const comparison = useMemo(
    () => (found && reached && found.id === run[0].id && appliesTo(found, { journal, steps: found.steps }) ? found : null),
    [found, reached, journal, run],
  )
  const beside = useMemo(() => comparison && alongside(run, comparison.history), [comparison, run])
  const { days, measures, limits } = useMemo(() => growthSeries(run, beside ?? undefined), [run, beside])
  const last = days.length - 1
  // the other run stops where it was grown to, while this one goes on: read both where both are
  const common = beside && beside.reduce((at, h, i) => (h ? i : at), -1)

  const lines = measures.map(({ id, values, other, top }): LineRow => {
    const format = FORMAT[id]
    const say = (v: number | null | undefined) => (v == null ? '–' : format(v))
    const known = values.filter((v) => v !== null)
    const row = t.row(t.measure[id], say(known[0]), say(values[last]), say(known.length ? Math.max(...known) : null))
    return { id, name: t.measure[id], scale: t.upTo(TOP[id](top)), top, values, other, format, label: other ? t.rowBeside(row, say(other[last])) : row }
  })
  const pair = (a: string, b: string | undefined) => (b === undefined ? a : `${a} / ${b}`)
  const cell = (values: Values, format: (v: number) => string, i: number) => (values[i] === null ? '–' : format(values[i]))
  const limitAt = (which: 'marks' | 'other', i: number) => {
    const lane = limits.find((l) => l[which]?.[i])
    return lane ? m.plantPanel.limit[lane.factor] : '–'
  }

  return (
    <>
      {comparison && <ChartLegend main={t.thisRun} other={changeText(comparison.change)} />}
      <SmallMultiples
        heading={t.of(m.species[run[0].species])}
        height={34}
        rest={common !== null && common >= 0 ? common : undefined}
        xs={days}
        position={(i) => (i === null ? t.latest(days[last]) : t.day(days[i]))}
        label={t.keys}
        lines={lines}
        lanes={{
          id: 'limits',
          name: t.limitedBy,
          lanes: limits.map((l) => ({ id: l.factor, name: m.plantPanel.limit[l.factor], marks: l.marks, other: l.other })),
          label: `${t.limitedBy}: ${limits.map((l) => t.limitDays(m.plantPanel.limit[l.factor], l.marks.filter(Boolean).length)).join(', ')}`,
        }}
        ends={[t.day(days[0]), t.day(days[last])]}
        table={{
          summary: t.table,
          columns: [t.dayColumn, ...measures.map((s) => t.column[s.id]), t.limitColumn],
          rows: () =>
            days.map((day, i) => ({
              head: String(day),
              cells: [
                ...measures.map((s) => pair(cell(s.values, PLAIN[s.id], i), s.other && cell(s.other, PLAIN[s.id], i))),
                pair(limitAt('marks', i), beside ? limitAt('other', i) : undefined),
              ],
            })),
        }}
      />
      {comparison && beside && <Ending grownTo={comparison.history[comparison.history.length - 1].day} last={lastBeside(beside)} now={days[last]} />}
      <ComparePicker run={run} comparing={comparison !== null} />
    </>
  )
}

/** Why the other line stops short, if it does. */
function Ending({ grownTo, last, now }: { grownTo: number; last: number | null; now: number }) {
  const note = last === null ? t.never : last < grownTo ? t.gone(last) : grownTo < now ? t.behind(grownTo) : null
  return note && <p className="tissue-note">{note}</p>
}
