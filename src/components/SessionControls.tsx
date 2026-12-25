import { useRef, useState } from 'react'
import { copyShareLink, downloadSnapshot, importSnapshotFile, resetSession, restoreBackup, savePng } from '../persistence/session'
import { useSessionStore } from '../stores/sessionStore'

/**
 * Save / load / share / reset the whole session (every mode at once; `persistence/`).
 * Part of `SimControls`, so every mode's sidebar has it. The session also autosaves to
 * this browser every few seconds.
 */
export function SessionControls() {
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
    if (window.confirm('Start a new session? The plants, the crystal and the parasite run will all start over, and the autosave is cleared.')) {
      resetSession()
    }
  }

  return (
    <div className="session-controls" aria-label="Session">
      <div className="btn-row">
        <button className="btn" onClick={() => void downloadSnapshot()} disabled={replaying} title="Download the whole session as a .plantlab.json file">
          ⭳ Save
        </button>
        <button className="btn" onClick={() => file.current?.click()} disabled={busy || replaying} title="Load a .plantlab.json file">
          ⭱ Load
        </button>
        <button className="btn" onClick={share} disabled={busy || replaying} title="Copy a link that re-grows this plant bed for whoever opens it">
          🔗 Share
        </button>
        <input ref={file} type="file" accept=".json,application/json" hidden onChange={onFile} />
      </div>
      <div className="btn-row">
        <button className="btn" onClick={() => void savePng()} title="Download a picture of the 3D view (without the labels over it)">
          📷 Save PNG
        </button>
        {hasBackup && (
          <button className="btn" onClick={() => restoreBackup()} title="Go back to the session you had before opening a shared link">
            ↶ Previous session
          </button>
        )}
        <button className="btn" onClick={reset} title="Forget the autosave and start every simulation over">
          ⟲ Reset session
        </button>
      </div>
      <div className="muted small export-note">Autosaved in this browser. Add ?fresh to the address to start clean.</div>
    </div>
  )
}
