/**
 * A word with its definition: hover, focus or tap shows it, Escape puts it away. Do not put one
 * inside a `<label>` or a `<button>`: it is a button itself.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { m } from '../../i18n'
import type { Term as TermData } from '../../content/types'
import { useTermStore } from '../../stores/termStore'
import './term.css'

const TIP_WIDTH = 260

export function Term({ term, children }: { term: TermData; children?: ReactNode }) {
  // the word's box while the popover is open; null while it is closed
  const [at, setAt] = useState<DOMRect | null>(null)
  const root = useRef<HTMLSpanElement>(null)
  const tip = useRef<HTMLSpanElement>(null)
  // opened by a mouse resting on it, so the mouse leaving closes it. A tap is not that: its
  // emulated mouse events must not take away what it has just opened
  const hovering = useRef(false)
  const id = useId()

  useEffect(() => {
    useTermStore.getState().add(term)
    return () => useTermStore.getState().remove(term)
  }, [term])

  // a popover that stayed put while its word scrolled away would point at nothing
  useEffect(() => {
    if (!at) return
    const close = () => setAt(null)
    // a tap elsewhere: not every touch browser focuses a tapped button, so `blur` alone is not enough
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('scroll', close, true)
    document.addEventListener('pointerdown', outside, true)
    return () => {
      window.removeEventListener('scroll', close, true)
      document.removeEventListener('pointerdown', outside, true)
    }
  }, [at])

  // under the word if it fits there, else over it, and wholly on screen either way
  useLayoutEffect(() => {
    const el = tip.current
    if (!at || !el) return
    const width = Math.min(TIP_WIDTH, window.innerWidth - 16)
    el.style.width = `${width}px`
    el.style.left = `${Math.max(8, Math.min(at.left, window.innerWidth - width - 8))}px`
    const height = el.offsetHeight
    const under = at.bottom + 6
    const top = under + height <= window.innerHeight - 8 ? under : at.top - 6 - height
    el.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`
  }, [at])

  const open = (el: HTMLElement) => setAt(el.getBoundingClientRect())

  return (
    <span
      ref={root}
      className="term"
      onPointerEnter={(e) => {
        hovering.current = e.pointerType === 'mouse'
        if (hovering.current) open(e.currentTarget)
      }}
      onPointerLeave={() => {
        if (hovering.current) setAt(null)
        hovering.current = false
      }}
    >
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
      <span ref={tip} role="tooltip" id={id} className="term-tip" hidden={!at}>
        <strong>{term.term}</strong>
        <span>{term.definition}</span>
        <span className="term-source">
          {m.terms.source} {term.refs.map((r) => `${r.authors.split(',')[0]} ${r.year}`).join('; ')}
        </span>
      </span>
    </span>
  )
}
