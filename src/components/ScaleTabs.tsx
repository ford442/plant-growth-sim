import { useEffect, useRef } from 'react'
import { m } from '../i18n'
import type { TabDef } from '../modes/types'

interface Props<T extends string> {
  tabs: readonly TabDef<T>[]
  scale: T
  onChange: (s: T) => void
}

export function ScaleTabs<T extends string>({ tabs, scale, onChange }: Props<T>) {
  const strip = useRef<HTMLElement>(null)

  // on a narrow screen the strip scrolls: a tab picked by key or by a lesson is brought into it.
  // Only the strip is moved; `scrollIntoView` would move every ancestor too
  useEffect(() => {
    const nav = strip.current
    const active = nav?.querySelector('[aria-pressed="true"]')
    if (!nav || !active) return
    const tab = active.getBoundingClientRect()
    const box = nav.getBoundingClientRect()
    if (tab.left < box.left) nav.scrollLeft -= box.left - tab.left
    else if (tab.right > box.right) nav.scrollLeft += tab.right - box.right
  }, [tabs, scale])

  return (
    <nav ref={strip} className="scale-tabs" aria-label={m.shell.views}>
      {tabs.map((tab, i) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={scale === tab.id}
          aria-keyshortcuts={String(i + 1)}
          className={`scale-tab ${scale === tab.id ? 'active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          <span className="icon" aria-hidden="true">
            {tab.icon}
          </span>
          {tab.label}
        </button>
      ))}
    </nav>
  )
}
