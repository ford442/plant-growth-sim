import { WhyChip } from '../../components/learn/WhyChip'
import { explainParasiteNow } from '../../explain/parasiteNow'
import { SimControls } from '../../components/SimControls'
import { useLyticStore } from '../../stores/lyticStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { useTimeStore } from '../../stores/timeStore'
import { ACTION_SECONDS_PER_SECOND, LESION_HOURS_PER_SECOND, REFERENCE_SPEED } from '../../simulation/parasite/stages'
import { pm } from '../../i18n/parasite'

/**
 * Parasite mode's simulation panel. While the lytic sandbox is showing, Reset / Reseed act on it,
 * not on the world.
 */
export function ParasiteControls() {
  const resetParasite = useParasiteStore((s) => s.reset)
  const rerollParasite = useParasiteStore((s) => s.reroll)
  const sandbox = useLyticStore((s) => s.active)
  const replayLytic = useLyticStore((s) => s.replay)
  const rerollLytic = useLyticStore((s) => s.reroll)
  return (
    <SimControls
      onReset={sandbox ? replayLytic : resetParasite}
      actions={
        <button className="btn" onClick={sandbox ? rerollLytic : rerollParasite} title={pm.controls.reseedTitle}>
          {pm.controls.reseed}
        </button>
      }
    >
      {sandbox ? <LyticStats /> : <ParasiteStats />}
      <WhyChip explain={explainParasiteNow} />
    </SimControls>
  )
}

/** The lytic sandbox's two gears; it has no population to report. */
function LyticStats() {
  const speed = useTimeStore((s) => s.speed)
  const lesionHours = useLyticStore((s) => Math.floor(s.lytic.lesionHours * 10) / 10)
  const actionSeconds = useLyticStore((s) => Math.floor(s.lytic.actionSeconds))
  const k = speed / REFERENCE_SPEED
  return (
    <div className="stats-grid">
      <div className="stat">
        <span className="stat-label">{pm.controls.lesionClock}</span>
        <span className="stat-value">{lesionHours.toFixed(1)} h</span>
      </div>
      <div className="stat">
        <span className="stat-label">{pm.controls.actionClock}</span>
        <span className="stat-value">{actionSeconds} s</span>
      </div>
      <div className="stat">
        <span className="stat-label">{pm.controls.gearing}</span>
        <span className="stat-value">
          {pm.controls.gearingValue((LESION_HOURS_PER_SECOND * k).toFixed(1), (ACTION_SECONDS_PER_SECOND * k).toFixed(0))}
        </span>
      </div>
    </div>
  )
}

/**
 * Parasite-mode readout. The two gears are shown side by side so the time
 * abstraction is visible rather than hidden: biomechanics run near real time,
 * development is compressed roughly 800×.
 */
function ParasiteStats() {
  const speed = useTimeStore((s) => s.speed)
  const lesionHours = useParasiteStore((s) => Math.floor(s.world.lesionHours))
  const actionSeconds = useParasiteStore((s) => Math.floor(s.world.actionSeconds))
  const free = useParasiteStore((s) => s.world.tally.extracellular + s.world.tally.overflow)
  const inside = useParasiteStore((s) => s.world.tally.intracellular)
  const brady = useParasiteStore((s) => s.world.tally.bradyzoitesInCysts)
  const cycles = useParasiteStore((s) => s.world.tally.lyticCycles)
  const lysed = useParasiteStore((s) => Math.round(s.world.host.cellsLysed))

  const k = speed / REFERENCE_SPEED
  return (
    <>
      <div className="stats-grid">
        <div className="stat">
          <span className="stat-label">{pm.controls.lesionClock}</span>
          <span className="stat-value">
            {lesionHours < 48 ? `${lesionHours} h` : `${(lesionHours / 24).toFixed(1)} d`}
          </span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.actionClock}</span>
          <span className="stat-value">{actionSeconds} s</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.freeZoites}</span>
          <span className="stat-value">{free}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.inVacuoles}</span>
          <span className="stat-value">{inside}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.bradyzoites}</span>
          <span className="stat-value">{brady}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.lyticCycles}</span>
          <span className="stat-value">{cycles}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.cellsLysed}</span>
          <span className="stat-value">{lysed}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{pm.controls.gearing}</span>
          <span className="stat-value">
            {pm.controls.gearingValue((LESION_HOURS_PER_SECOND * k).toFixed(1), (ACTION_SECONDS_PER_SECOND * k).toFixed(0))}
          </span>
        </div>
      </div>
    </>
  )
}
