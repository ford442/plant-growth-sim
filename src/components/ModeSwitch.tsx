import { m as t } from '../i18n'
import { MODE_LIST } from '../modes/registry'
import { useModeStore } from '../stores/modeStore'

export function ModeSwitch() {
  const mode = useModeStore((s) => s.mode)
  const setMode = useModeStore((s) => s.setMode)
  return (
    <div className="mode-switch" role="tablist" aria-label={t.chrome.modeSwitch}>
      {MODE_LIST.map((m) => (
        <button
          key={m.id}
          role="tab"
          aria-selected={mode === m.id}
          className={`mode-btn ${mode === m.id ? 'active' : ''}`}
          onClick={() => setMode(m.id)}
          // start the chunk's download on intent, so the switch itself rarely waits for it
          onPointerEnter={m.preload}
          onFocus={m.preload}
        >
          <span className="icon" aria-hidden="true">
            {m.icon}
          </span>
          {m.switchLabel}
        </button>
      ))}
    </div>
  )
}
