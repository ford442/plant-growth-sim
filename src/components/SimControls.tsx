import type { ReactNode } from 'react'
import { useTimeStore } from '../stores/timeStore'
import { SessionControls } from './SessionControls'

interface Props {
  /** The mode's Reset: replant the seedling, replay the crystal, restart the run. */
  onReset: () => void
  /** Extra buttons after Reset (Reseed, Export GLB…). */
  actions?: ReactNode
  /** Lines under the buttons (an export note or error). */
  notes?: ReactNode
  /** The mode's readout, under the speed slider. */
  children?: ReactNode
}

/**
 * The simulation panel every mode starts its sidebar with: play / pause, reset, the shared speed
 * slider, and the session's save / load / share / reset (`SessionControls`, every mode at once). What Reset does, any extra buttons and the readout are the mode's own, passed in
 * (`modes/<mode>/*Controls.tsx`), so this knows no mode and imports no mode's simulation.
 */
export function SimControls({ onReset, actions, notes, children }: Props) {
  const isPlaying = useTimeStore((s) => s.isPlaying)
  const contextLost = useTimeStore((s) => s.contextLost)
  const play = useTimeStore((s) => s.play)
  const pause = useTimeStore((s) => s.pause)
  const speed = useTimeStore((s) => s.speed)
  const setSpeed = useTimeStore((s) => s.setSpeed)

  return (
    <div className="panel sim-controls">
      <h3>Simulation</h3>

      <div className="btn-row">
        <button className="btn primary" onClick={isPlaying ? pause : play} disabled={contextLost}>
          {isPlaying ? '⏸ Pause' : '▶ Play'}
        </button>
        <button className="btn" onClick={onReset}>
          ↺ Reset
        </button>
        {actions}
      </div>
      {notes}

      <div className="control">
        <label>
          Speed
          <span className="val">{speed.toFixed(1)} d/s</span>
        </label>
        <input
          type="range"
          min={0.05}
          max={3}
          step={0.05}
          value={speed}
          onChange={(e) => setSpeed(+e.target.value)}
        />
      </div>

      {children}

      <SessionControls />
    </div>
  )
}
