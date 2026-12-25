/** The glossary terms on screen right now, for the references drawer. */
import { create } from 'zustand'
import type { Term } from '../content/types'

export const useTermStore = create<{
  shown: Record<string, { term: Term; count: number }>
  add: (term: Term) => void
  remove: (term: Term) => void
}>((set) => ({
  shown: {},
  add: (term) => set((s) => ({ shown: { ...s.shown, [term.id]: { term, count: (s.shown[term.id]?.count ?? 0) + 1 } } })),
  remove: (term) =>
    set((s) => {
      const held = s.shown[term.id]
      if (!held) return s
      const shown = { ...s.shown }
      if (held.count <= 1) delete shown[term.id]
      else shown[term.id] = { term, count: held.count - 1 }
      return { shown }
    }),
}))
