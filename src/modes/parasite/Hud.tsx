import { useLyticStore } from '../../stores/lyticStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { useTimeStore } from '../../stores/timeStore'
import { LYTIC_PHASE_DEFS, lyticSettled } from '../../simulation/parasite/lytic/sandbox'
import { COMPARTMENT_LABEL } from '../../simulation/parasite/stages'
import type { ParasiteViewScale } from '../../simulation/scales'
import { pm } from '../../i18n/parasite'

/**
 * Parasite HUD. Selectors return coarse, rounded values so the overlay only
 * re-renders when a figure actually changes rather than on every tick.
 */
export function ParasiteHud({ scale }: { scale: ParasiteViewScale }) {
  const isPlaying = useTimeStore((s) => s.isPlaying)
  const compartment = useParasiteStore((s) => s.world.compartment)
  const lesionHours = useParasiteStore((s) => Math.floor(s.world.lesionHours))
  const status = useParasiteStore((s) => s.progress.status)
  const free = useParasiteStore((s) => s.world.tally.extracellular + s.world.tally.overflow)
  const inside = useParasiteStore((s) => s.world.tally.intracellular)
  const cysts = useParasiteStore((s) => s.world.tally.cysts)

  const days = lesionHours / 24
  return (
    <div className="hud">
      <div className="hud-item">
        <span className="label">{pm.hud.compartment}</span>
        <span className="value">{COMPARTMENT_LABEL[compartment]}</span>
      </div>
      <div className="hud-item hud-view">
        <span className="label">{pm.hud.view}</span>
        <span className="value">{pm.hud.scale[scale]}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.controls.lesionClock}</span>
        <span className="value">{days < 2 ? `${lesionHours} h` : `${days.toFixed(1)} d`}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.population}</span>
        <span className="value">
          {pm.hud.populationValue(free, inside, cysts)}
        </span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.sim}</span>
        <span className={`value ${isPlaying && status === 'active' ? 'playing' : ''}`}>
          {status === 'won' ? pm.hud.won : status === 'lost' ? pm.hud.lost : isPlaying ? pm.hud.running : pm.hud.paused}
        </span>
      </div>
    </div>
  )
}

/** HUD for the lytic sandbox: only values that change rarely, so it re-renders rarely. */
export function LyticHud() {
  const isPlaying = useTimeStore((s) => s.isPlaying)
  const phase = useLyticStore((s) => s.lytic.phase)
  const seed = useLyticStore((s) => s.seed)
  const parasites = useLyticStore((s) => s.lytic.pv?.parasites ?? 1)
  const settled = useLyticStore((s) => lyticSettled(s.lytic))
  return (
    <div className="hud">
      <div className="hud-item hud-view">
        <span className="label">{pm.hud.view}</span>
        <span className="value">{pm.hud.lyticView}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.phase}</span>
        <span className="value">{LYTIC_PHASE_DEFS[phase].name}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.tachyzoites}</span>
        <span className="value">{parasites}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.seed}</span>
        <span className="value">{seed}</span>
      </div>
      <div className="hud-item">
        <span className="label">{pm.hud.sim}</span>
        <span className={`value ${isPlaying && !settled ? 'playing' : ''}`}>
          {settled ? pm.hud.loopDone : isPlaying ? pm.hud.running : pm.hud.paused}
        </span>
      </div>
    </div>
  )
}
