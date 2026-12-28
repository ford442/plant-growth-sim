import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { CHART_COLOURS, keyTo, linePath, nearest, spans, type Values } from './chartMath'

const W = 132
/** Room for the line's own width and the end dot. */
const PAD = 3
/** Height of one lane, and of the mark in it. */
const LANE = 8
const MARK = 5

/** One measurement: a line, and a second one where two runs are compared. */
export interface LineRow {
  id: string
  name: string
  /** What the row's height stands for ("0–1.5 m"), if rows differ. */
  scale?: string | undefined
  /** The value at the top of the row; the foot is 0. */
  top: number
  values: Values
  other?: Values | undefined
  format: (v: number) => string
  /** The whole row for a screen reader. */
  label: string
}

/** Something that is one of several things at each position: a lane each, marked where it is. */
export interface LaneRow {
  id: string
  name: string
  lanes: { id: string; name: string; marks: readonly boolean[]; other?: readonly boolean[] | undefined }[]
  label: string
}

export interface ChartTable {
  summary: string
  /** The first heads the rows. */
  columns: string[]
  rows: () => { head: string; cells: string[] }[]
}

interface Props {
  heading: ReactNode
  /** Positions, ascending. All rows share them. */
  xs: readonly number[]
  /** What the reader is looking at; `null` is "the latest". */
  position: (i: number | null) => string
  /** The group for a screen reader, with how to move in it. */
  label: (position: string) => string
  lines: LineRow[]
  lanes?: LaneRow | undefined
  /** Height of a line's row, of a width of 132. */
  height?: number
  /** Where the readings are taken while nobody points anywhere: the last position unless told. */
  rest?: number | undefined
  /** Under the rows: what the ends of the chart are. */
  ends?: [string, string] | undefined
  table: ChartTable
  className?: string | undefined
}

/**
 * Small multiples: a row per measurement, one line to a row, all over the same stretch of time, so
 * no colour has to be told from another to know what is what. Pointing at any row (or the arrow
 * keys, Home and End) reads every row at that position. The table has the same numbers.
 */
export function SmallMultiples({ heading, xs, position, label, lines, lanes, height: H = 22, rest, ends, table, className = '' }: Props) {
  const [at, setAt] = useState<number | null>(null)
  // what the keyboard has just moved to, for a screen reader; a mouse passing over says nothing
  const [said, setSaid] = useState('')
  const last = xs.length - 1
  const shown = Math.min(at ?? rest ?? last, last)
  const reads = position(at === null && shown === last ? null : shown)
  const span = Math.max(1, xs[last] - xs[0])
  const x = (i: number) => PAD + ((xs[i] - xs[0]) / span) * (W - 2 * PAD)

  const point = (e: PointerEvent<SVGSVGElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    setAt(nearest(xs, xs[0] + (((e.clientX - box.left) / box.width) * W - PAD) * (span / (W - 2 * PAD))))
  }
  const leave = () => setAt(null)
  const key = (e: KeyboardEvent) => {
    const to = keyTo(e.key, shown, last)
    if (to === null) return
    e.preventDefault()
    setAt(to)
    setSaid([position(to), ...lines.map((l) => `${l.name} ${reading(l, l.values[to])}`), ...namesAt(lanes, to).map((n) => `${lanes!.name}: ${n}`)].join(', '))
  }
  const hair = (height: number) => at !== null && <line className="chart-hair" x1={x(shown)} x2={x(shown)} y1={0} y2={height} />
  const svg = (height: number) => ({ viewBox: `0 0 ${W} ${height}`, role: 'img', onPointerMove: point, onPointerDown: point, onPointerLeave: leave })

  return (
    <div className={`chart ${className}`}>
      <div className="chart-head">
        <span>{heading}</span>
        <span>{reads}</span>
      </div>
      <div
        className="chart-rows"
        tabIndex={0}
        role="group"
        aria-label={label(reads)}
        onKeyDown={key}
        onBlur={() => {
          setAt(null)
          setSaid('')
        }}
      >
        {lines.map((line) => {
          const y = (v: number) => H - PAD - (v / line.top) * (H - 2 * PAD)
          const dot = (values: Values | undefined, fill: string) => {
            const v = values?.[shown]
            return v != null && <circle className="chart-dot" cx={x(shown)} cy={y(v)} r={2.5} fill={fill} />
          }
          return (
            <div className="chart-row" key={line.id}>
              <span className="chart-name">
                {line.name}
                {line.scale && <small>{line.scale}</small>}
              </span>
              <svg {...svg(H)} aria-label={line.label}>
                <line className="chart-base" x1={PAD} x2={W - PAD} y1={y(0)} y2={y(0)} />
                {line.other && <path className="chart-line" stroke={CHART_COLOURS.other} d={linePath(line.other, x, y)} />}
                <path className="chart-line" stroke={CHART_COLOURS.main} d={linePath(line.values, x, y)} />
                {hair(H)}
                {dot(line.other, CHART_COLOURS.other)}
                {dot(line.values, CHART_COLOURS.main)}
              </svg>
              <span className="chart-value">
                <b>{reading(line, line.values[shown])}</b>
                {line.other && <span>{reading(line, line.other[shown])}</span>}
              </span>
            </div>
          )
        })}
        {lanes && (
          <div className="chart-lanes" role="img" aria-label={lanes.label}>
            <span className="chart-lanes-name">{lanes.name}</span>
            {lanes.lanes.map((lane) => (
              <div className="chart-row" key={lane.id}>
                <span className={`chart-name ${lane.marks[shown] ? 'on' : ''}`}>{lane.name}</span>
                <svg {...svg(LANE)} aria-hidden>
                  <line className="chart-base" x1={PAD} x2={W - PAD} y1={LANE - 0.5} y2={LANE - 0.5} />
                  {marks(lane.marks, x, CHART_COLOURS.main, lane.other ? 0 : 1, lane.other ? MARK / 2 : MARK)}
                  {lane.other && marks(lane.other, x, CHART_COLOURS.other, 3.5, MARK / 2)}
                  {hair(LANE)}
                </svg>
              </div>
            ))}
          </div>
        )}
      </div>
      {ends && (
        <div className="chart-row chart-ends" aria-hidden>
          <span />
          <span>
            <span>{ends[0]}</span>
            <span>{ends[1]}</span>
          </span>
        </div>
      )}
      <span className="sr-only" aria-live="polite">
        {said}
      </span>
      <Table {...table} />
    </div>
  )
}

const reading = (line: LineRow, v: number | null | undefined) => (v == null ? '–' : line.format(v))

const namesAt = (lanes: LaneRow | undefined, i: number) => (lanes ? lanes.lanes.filter((l) => l.marks[i]).map((l) => l.name) : [])

/** Each mark reaches half way to its neighbours, so days in a row are one bar. */
function marks(on: readonly boolean[], x: (i: number) => number, fill: string, y: number, height: number) {
  const last = on.length - 1
  const edge = (i: number, j: number) => (j < 0 || j > last ? x(i) : (x(i) + x(j)) / 2)
  return spans(on).map(([a, b]) => {
    const from = edge(a, a - 1)
    return <rect key={a} x={from} y={y} width={Math.max(1, edge(b, b + 1) - from)} height={height} fill={fill} />
  })
}

/** Its rows are only made while it is open: a year of days is a long table. */
function Table({ summary, columns, rows }: ChartTable) {
  const [open, setOpen] = useState(false)
  return (
    <details className="chart-table" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{summary}</summary>
      {open && (
        <table>
          <thead>
            <tr>
              {columns.map((c) => (
                <th scope="col" key={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows().map(({ head, cells }) => (
              <tr key={head}>
                <th scope="row">{head}</th>
                {cells.map((c, i) => (
                  <td key={i}>{c}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </details>
  )
}

/** Which colour is which run. */
export function ChartLegend({ main, other }: { main: string; other: string }) {
  return (
    <div className="chart-legend">
      {[
        { name: main, colour: CHART_COLOURS.main },
        { name: other, colour: CHART_COLOURS.other },
      ].map(({ name, colour }) => (
        <span key={colour}>
          <i style={{ background: colour }} />
          {name}
        </span>
      ))}
    </div>
  )
}
