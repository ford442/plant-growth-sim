import type { TabDef } from '../modes/types'

interface Props<T extends string> {
  tabs: readonly TabDef<T>[]
  scale: T
  onChange: (s: T) => void
}

export function ScaleTabs<T extends string>({ tabs, scale, onChange }: Props<T>) {
  return (
    <div className="scale-tabs">
      {tabs.map((tab) => (
        <button
          key={tab.id}
          className={`scale-tab ${scale === tab.id ? 'active' : ''}`}
          onClick={() => onChange(tab.id)}
        >
          <span className="icon">{tab.icon}</span>
          {tab.label}
        </button>
      ))}
    </div>
  )
}
