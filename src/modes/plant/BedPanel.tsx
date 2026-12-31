import { useEffect, useState, type ReactNode } from 'react'
import { useSimStore } from '../../stores/simStore'
import { STAGE_ICON, STAGE_LABEL } from './phenologyText'
import type { Individual } from '../../simulation/plot'
import { m } from '../../i18n'

const SAMPLE_MS = 250

/**
 * The bed as a list: pick the focused plant (the one Architecture, Cellular and
 * Roots show). Samples the store a few times a second rather than per tick.
 * `children` go under the list: what can be done to the plant picked in it.
 */
export function BedPanel({ children }: { children?: ReactNode }) {
  const focusId = useSimStore((s) => s.focusId)
  const setFocus = useSimStore((s) => s.setFocus)
  const manual = useSimStore((s) => s.climate.manual)
  const [plot, setPlot] = useState<Individual[]>(() => useSimStore.getState().plot)
  useEffect(() => {
    const id = setInterval(() => setPlot(useSimStore.getState().plot), SAMPLE_MS)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="panel bed-panel">
      <h3>{m.bed.heading}</h3>
      <ul className="bed-list">
        {plot.map((p) => (
          <li key={p.id}>
            <button className={`bed-row ${p.id === focusId ? 'active' : ''}`} onClick={() => setFocus(p.id)}>
              <span className="bed-name" title={manual ? undefined : STAGE_LABEL[p.phenology.stage]}>
                {!manual && `${STAGE_ICON[p.phenology.stage]} `}
                {m.explain.plant.name[p.species]}
              </span>
              <span className="bed-stat">{m.plantPanel.days(p.age.toFixed(0))}</span>
              <span className="bed-stat">{p.height.toFixed(2)} m</span>
              <span className="bed-stat">💧 {(p.waterStatus * 100).toFixed(0)}%</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="bed-hint">{m.bed.hint}</p>
      {children}
    </div>
  )
}
