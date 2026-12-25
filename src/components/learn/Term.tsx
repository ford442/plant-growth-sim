/**
 * A word with its definition: hover, focus or tap shows it, Escape puts it away. Do not put one
 * inside a `<label>` or a `<button>`: it is a button itself.
 */
import { useEffect, useId, useState, type ReactNode } from 'react'
import { m } from '../../i18n'
import type { Term as TermData } from '../../content/types'
import { useTermStore } from '../../stores/termStore'
import './term.css'

const TIP_WIDTH = 260

export function Term({ term, children }: { term: TermData; children?: ReactNode }) {
  // where the popover hangs; null while it is closed
  const [at, setAt] = useState<{ left: number; top: number; above: boolean } | null>(null)
  const id = useId()

  useEffect(() => {
    useTermStore.getState().add(term)
    return () => useTermStore.getState().remove(term)
  }, [term])

  // a popover that stayed put while its word scrolled away would point at nothing
  useEffect(() => {
    if (!at) return
    const close = () => setAt(null)
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [at])

  const open = (el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const above = r.bottom > window.innerHeight - 160
    setAt({
      left: Math.max(8, Math.min(r.left, window.innerWidth - TIP_WIDTH - 8)),
      top: above ? r.top - 6 : r.bottom + 6,
      above,
    })
  }

  return (
    <span className="term" onMouseEnter={(e) => open(e.currentTarget)} onMouseLeave={() => setAt(null)}>
      <button
        type="button"
        className="term-word"
        aria-describedby={id}
        onFocus={(e) => open(e.currentTarget)}
        onBlur={() => setAt(null)}
        onClick={(e) => open(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key !== 'Escape' || !at) return
          e.stopPropagation()
          setAt(null)
        }}
      >
        {children ?? term.term}
      </button>
      <span
        role="tooltip"
        id={id}
        className={`term-tip ${at?.above ? 'above' : ''}`}
        hidden={!at}
        style={at ? { left: at.left, top: at.top, width: TIP_WIDTH } : undefined}
      >
        <strong>{term.term}</strong>
        <span>{term.definition}</span>
        <span className="term-source">
          {m.terms.source} {term.refs.map((r) => `${r.authors.split(',')[0]} ${r.year}`).join('; ')}
        </span>
      </span>
    </span>
  )
}
