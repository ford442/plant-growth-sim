/** Glossary terms and the references they point to. */
import type { SimMode } from '../stores/modeStore'

export interface Reference {
  authors: string
  year: number
  title: string
  /** Journal, volume and pages, or the publisher. */
  venue: string
  doi?: string
}

export interface GlossaryEntry<Key extends string> {
  term: string
  definition: string
  mode: SimMode
  /** Keys into the reference table (`docs/research/`). */
  source: readonly Key[]
}

/** A term ready to show: its sources looked up. */
export interface Term {
  id: string
  term: string
  definition: string
  mode: SimMode
  refs: Reference[]
}

export function defineGlossary<R extends Record<string, Reference>, Id extends string>(
  references: R,
  entries: Record<Id, GlossaryEntry<keyof R & string>>,
): Record<Id, Term> {
  const out = {} as Record<Id, Term>
  for (const id in entries) {
    const { source, ...rest } = entries[id]
    out[id] = { id, ...rest, refs: source.map((key) => references[key]) }
  }
  return out
}
