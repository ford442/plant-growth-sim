import type { ReactNode } from 'react'
import { useTimeStore } from '../stores/timeStore'
import { SessionControls } from './SessionControls'
import { m } from '../i18n'

interface Props {
  /** The mode's Reset: replant the seedling, replay the crystal, restart the run. */
  onReset: () => void
  /** Extra buttons after Reset (Reseed, Export GLB…). */
  actions?: ReactNode
  /** Lines under the buttons (an export note or error). */
  notes?: ReactNode
  /** Buttons for the mode's data files, among the session's. */
  data?: ReactNode
  /** The mode's readout, under the speed slider. */
  children?: ReactNode
}

/**
 * The simulation panel every mode starts its sidebar with: play / pause, reset, the shared speed
 * slider, and the session's save / load / share / reset (`SessionControls`, every mode at once). What Reset does, any extra buttons and the readout are the mode's own, passed in
 * (`modes/<mode>/*Controls.tsx`), so this knows no mode and imports no mode's simulation.
 */
export function SimControls({ onReset, actions, notes, data, children }: Props) {
  const isPlaying = useTimeStore((s) => s.isPlaying)
  const contextLost = useTimeStore((s) => s.contextLost)
  const play = useTimeStore((s) => s.play)
  const pause = useTimeStore((s) => s.pause)
  const speed = useTimeStore((s) => s.speed)
  const setSpeed = useTimeStore((s) => s.setSpeed)

  return (
    <div className="panel sim-controls">
      <h3>{m.sim.heading}</h3>

      <div className="btn-row">
        <button className="btn primary" onClick={isPlaying ? pause : play} disabled={contextLost}>
          {isPlaying ? m.sim.pause : m.sim.play}
        </button>
        <button className="btn" onClick={onReset}>
          {m.sim.reset}
        </button>
        {actions}
      </div>
      {notes}

      <div className="control">
        <label>
          {m.sim.speed}
          <span className="val">{m.sim.daysPerSecond(speed.toFixed(1))}</span>
        </label>
        <input
          type="range"
          aria-label={m.sim.speed}
          min={0.05}
          max={3}
          step={0.05}
          value={speed}
          onChange={(e) => setSpeed(+e.target.value)}
        />
      </div>

      {children}

      <SessionControls data={data} />
    </div>
  )
}
