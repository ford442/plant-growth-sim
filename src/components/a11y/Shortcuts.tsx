/**
 * The keyboard shortcuts and their cheat sheet (`?`), with the display options that go with it.
 * Mode-agnostic: digits pick among whatever tabs the shell hands in.
 */
import { useEffect, useRef } from 'react'
import { nextSpeed, shortcutFor, targetKind } from '../../a11y/shortcuts'
import { m } from '../../i18n'
import { useDisplayStore } from '../../stores/displayStore'
import { useTimeStore } from '../../stores/timeStore'

interface Props {
  /** The active mode's view tabs, in order. */
  tabs: readonly { id: string; label: string }[]
  /** Keys the active mode binds itself. */
  keys?: readonly (readonly [key: string, what: string])[] | undefined
  onScale: (id: string) => void
}

export function Shortcuts({ tabs, keys = [], onScale }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const colourSafe = useDisplayStore((s) => s.colourSafe)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || document.querySelector('dialog[open]')) return
      const el = e.target instanceof HTMLElement ? e.target : document.body
      const action = shortcutFor({
        key: e.key,
        modified: e.ctrlKey || e.metaKey || e.altKey,
        target: targetKind({ tagName: el.tagName, type: (el as HTMLInputElement).type, isContentEditable: el.isContentEditable, role: el.getAttribute('role') }),
      })
      if (!action) return
      const time = useTimeStore.getState()
      switch (action.kind) {
        case 'toggle':
          time.toggle()
          break
        case 'speed':
          time.setSpeed(nextSpeed(time.speed, action.direction))
          break
        case 'scale': {
          const tab = tabs[action.index]
          if (!tab) return
          onScale(tab.id)
          break
        }
        case 'help':
          dialog.current?.showModal()
          break
      }
      e.preventDefault() // Space would scroll the sidebar
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tabs, onScale])

  const t = m.keys
  const rows: (readonly [string, string])[] = [
    ['Space', t.toggle],
    ['[  ]', t.speed],
    [`1 – ${tabs.length}`, t.views(tabs.map((tab) => tab.label).join(', '))],
    ...keys,
    ['?', t.help],
    ['Tab / Shift+Tab', t.move],
    ['Esc', t.close],
  ]

  return (
    <>
      <button type="button" className="footer-btn" aria-haspopup="dialog" aria-keyshortcuts="?" onClick={() => dialog.current?.showModal()}>
        {t.button}
      </button>
      <dialog ref={dialog} className="sheet" aria-labelledby="keys-heading">
        <h2 id="keys-heading">{t.heading}</h2>
        <dl className="key-list">
          {rows.map(([key, what]) => (
            <div key={key}>
              <dt>
                <kbd>{key}</kbd>
              </dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <label className="toggle">
          <input type="checkbox" checked={colourSafe} onChange={(e) => useDisplayStore.getState().setColourSafe(e.target.checked)} />
          {t.colourSafe}
        </label>
        <p className="muted small">{t.motion}</p>
        <form method="dialog">
          <button type="submit" className="btn primary">
            {m.terms.close}
          </button>
        </form>
      </dialog>
    </>
  )
}
