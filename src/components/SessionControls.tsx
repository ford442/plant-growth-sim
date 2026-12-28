import { useRef, useState, type ReactNode } from 'react'
import { copyShareLink, downloadSnapshot, importSnapshotFile, resetSession, restoreBackup, savePng } from '../persistence/session'
import { useSessionStore } from '../stores/sessionStore'
import { m } from '../i18n'

/**
 * Save / load / share / reset the whole session (every mode at once; `persistence/`).
 * Part of `SimControls`, so every mode's sidebar has it. The session also autosaves to
 * this browser every few seconds. `data` is the mode's own: buttons for its data files.
 */
export function SessionControls({ data }: { data?: ReactNode }) {
  const file = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const hasBackup = useSessionStore((s) => s.hasBackup)
  const replaying = useSessionStore((s) => s.replay !== null)

  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]
    e.target.value = '' // picking the same file again still fires
    if (!f) return
    setBusy(true)
    await importSnapshotFile(f)
    setBusy(false)
  }

  const share = async () => {
    setBusy(true)
    await copyShareLink()
    setBusy(false)
  }

  const reset = () => {
    if (window.confirm(m.session.resetConfirm)) {
      resetSession()
    }
  }

  return (
    <div className="session-controls" aria-label={m.session.label}>
      <div className="btn-row">
        <button className="btn" onClick={() => void downloadSnapshot()} disabled={replaying} title={m.session.saveTitle}>
          {m.session.save}
        </button>
        <button className="btn" onClick={() => file.current?.click()} disabled={busy || replaying} title={m.session.loadTitle}>
          {m.session.load}
        </button>
        <button className="btn" onClick={share} disabled={busy || replaying} title={m.session.shareTitle}>
          {m.session.share}
        </button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={onFile} />
      </div>
      <div className="btn-row">
        <button className="btn" onClick={() => void savePng()} title={m.session.savePngTitle}>
          {m.session.savePng}
        </button>
        {hasBackup && (
          <button className="btn" onClick={() => restoreBackup()} title={m.session.previousTitle}>
            {m.session.previous}
          </button>
        )}
        <button className="btn" onClick={reset} title={m.session.resetTitle}>
          {m.session.reset}
        </button>
      </div>
      {data}
      <div className="muted small export-note">{m.session.autosaved}</div>
    </div>
  )
}
