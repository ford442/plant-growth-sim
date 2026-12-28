import { STEPS_PER_DAY } from '../simulation/plantSession'
import { useSessionStore } from '../stores/sessionStore'
import { m } from '../i18n'

/** The progress bar while a share link's plant bed is re-simulated (`persistence/shareLink.ts`), or one to compare with. */
export function ReplayOverlay() {
  const replay = useSessionStore((s) => s.replay)
  if (!replay) return null
  const fraction = replay.total > 0 ? replay.done / replay.total : 1
  return (
    <div className="replay-overlay" role="progressbar" aria-valuemin={0} aria-valuemax={replay.total} aria-valuenow={replay.done}>
      <div className="replay-card">
        <div>{replay.comparison ? m.session.regrowingOther : m.session.regrowing}</div>
        <div className="replay-bar">
          <div className="replay-fill" style={{ width: `${(fraction * 100).toFixed(1)}%` }} />
        </div>
        <div className="muted small">
          {m.session.regrowDay(Math.floor(replay.done / STEPS_PER_DAY), Math.floor(replay.total / STEPS_PER_DAY))}
        </div>
      </div>
    </div>
  )
}
