/** The arithmetic of small-multiple charts (pure; `SmallMultiples.tsx` draws them). */

/** A measurement per position along the chart; null where there is none. */
export type Values = readonly (number | null)[]

/** Two runs in one chart, told apart with any vision (`palettes.test.ts`): the switch for colour-safe palettes has nothing to do here. */
export const CHART_COLOURS = { main: '#4caf6e', other: '#8b7cf0' } as const

/** The smallest of 1, 1.5, 2, 3, 4, 5, 6, 8 × 10ⁿ that is no less than every value (1 if none is above 0). */
export function niceTop(...lines: Values[]): number {
  let most = 0
  for (const line of lines) for (const v of line) if (v !== null && v > most) most = v
  if (most === 0) return 1
  const unit = 10 ** Math.floor(Math.log10(most))
  const step = [1, 1.5, 2, 3, 4, 5, 6, 8, 10].find((s) => s * unit >= most * (1 - 1e-9)) ?? 10
  // (0.3 rather than 3 × 0.1)
  return Number((step * unit).toPrecision(2))
}

/** An SVG path through `values`, broken where one is missing. */
export function linePath(values: Values, x: (i: number) => number, y: (v: number) => number): string {
  let path = ''
  let pen = false
  values.forEach((v, i) => {
    if (v !== null) path += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`
    pen = v !== null
  })
  return path
}

/** Runs of true, as [first, last]. */
export function spans(marks: readonly boolean[]): [number, number][] {
  const out: [number, number][] = []
  marks.forEach((on, i) => {
    if (!on) return
    if (i > 0 && marks[i - 1]) out[out.length - 1][1] = i
    else out.push([i, i])
  })
  return out
}

/** Index of the position nearest to `x`. */
export function nearest(xs: readonly number[], x: number): number {
  let best = 0
  for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i
  return best
}

/** Where a key takes the reader from `at`, or null if it is not one of the chart's. */
export function keyTo(key: string, at: number, last: number): number | null {
  if (key === 'ArrowLeft') return Math.max(0, at - 1)
  if (key === 'ArrowRight') return Math.min(last, at + 1)
  if (key === 'Home') return 0
  if (key === 'End') return last
  return null
}
