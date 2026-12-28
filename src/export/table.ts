/**
 * Growth data as files other programs read (pure). A mode describes its records once, as
 * {@link Column}s; CSV and JSON both come from the same rows, so they cannot disagree.
 */

export type Cell = number | string | null
export type Row = Record<string, Cell>

export interface Column<T> {
  /** The CSV heading and the JSON key: snake_case, with the unit at the end (`height_m`). */
  key: string
  read: (record: T) => Cell
}

export const toRows = <T>(columns: readonly Column<T>[], records: readonly T[]): Row[] =>
  records.map((r) => Object.fromEntries(columns.map((c) => [c.key, c.read(r)])))

const quoted = (text: string) => (/[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text)

/**
 * RFC 4180: a heading row, then one line a record. Numbers are written so that they read back as
 * the same number (never rounded), and a missing value is an empty field.
 */
export function toCsv<T>(columns: readonly Column<T>[], records: readonly T[]): string {
  const lines = [columns.map((c) => c.key), ...records.map((r) => columns.map((c) => c.read(r)))]
  return lines.map((cells) => cells.map((v) => (v === null ? '' : quoted(String(v)))).join(',') + '\r\n').join('')
}
