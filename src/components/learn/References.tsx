/** The footer's "References": the citations behind the terms that are on screen. */
import { useRef, useState } from 'react'
import { m } from '../../i18n'
import type { Reference } from '../../content/types'
import { useTermStore } from '../../stores/termStore'

export function References() {
  const dialog = useRef<HTMLDialogElement>(null)
  const count = useTermStore((s) => Object.keys(s.shown).length)
  // what was on screen when it was opened: a list that changed while being read would be no use
  const [list, setList] = useState<{ ref: Reference; terms: string[] }[]>([])

  const open = () => {
    const byTitle = new Map<string, { ref: Reference; terms: string[] }>()
    for (const { term } of Object.values(useTermStore.getState().shown)) {
      for (const ref of term.refs) {
        const entry = byTitle.get(ref.title) ?? { ref, terms: [] }
        entry.terms.push(term.term)
        byTitle.set(ref.title, entry)
      }
    }
    setList([...byTitle.values()].sort((a, b) => a.ref.authors.localeCompare(b.ref.authors)))
    dialog.current?.showModal()
  }

  return (
    <>
      <button type="button" className="footer-btn" onClick={open} disabled={count === 0} aria-haspopup="dialog">
        {m.terms.references}
      </button>
      <dialog ref={dialog} className="sheet" aria-labelledby="references-heading">
        <h2 id="references-heading">{m.terms.referencesHeading}</h2>
        <p className="muted small">{m.terms.referencesNote}</p>
        <ul className="reference-list">
          {list.map(({ ref, terms }) => (
            <li key={ref.title}>
              {ref.authors} ({ref.year}). <cite>{ref.title}</cite>. {ref.venue}.{' '}
              {ref.doi && (
                <a href={`https://doi.org/${ref.doi}`} target="_blank" rel="noreferrer">
                  doi {ref.doi}
                </a>
              )}
              <div className="muted small">{terms.join(', ')}</div>
            </li>
          ))}
        </ul>
        <form method="dialog">
          <button type="submit" className="btn primary">
            {m.terms.close}
          </button>
        </form>
      </dialog>
    </>
  )
}
