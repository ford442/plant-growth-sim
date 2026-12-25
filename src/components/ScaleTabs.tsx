import { m } from '../i18n'
import type { TabDef } from '../modes/types'

interface Props<T extends string> {
  tabs: readonly TabDef<T>[]
  scale: T
  onChange: (s: T) => void
}

export function ScaleTabs<T extends string>({ tabs, scale, onChange }: Props<T>) {
  return (
    <nav className="scale-tabs" aria-label={m.shell.views}>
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
