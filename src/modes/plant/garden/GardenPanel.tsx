import { useEffect, useState } from 'react'
import { calendarDate } from '../../../simulation/climate'
import type { LifeEvent } from '../../../simulation/ecosystem/ecosystem'
import { POPULATION_CAP } from '../../../simulation/ecosystem/population'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { PopulationChart } from './PopulationChart'
import { useDisplayStore } from '../../../stores/displayStore'
import { GARDEN_OVERLAYS, GARDEN_OVERLAY_IDS, gardenStops } from './soilVoxels'
import { GLOSSARY } from '../../../content/glossary'
import { Term } from '../../../components/learn/Term'
import { m } from '../../../i18n'

const SAMPLE_MS = 250

const read = () => {
  const { ecosystem, plot, focusId, climate } = useSimStore.getState()
  return { ecosystem, plot, climate, focus: plot.find((p) => p.id === focusId) }
}

const WHAT: Record<LifeEvent['what'], string> = m.garden.what

/** The shared soil and light: who competes, who comes up, who dies. Samples the store a few times a second. */
export function GardenPanel() {
  const [{ ecosystem, plot, climate, focus }, setSnap] = useState(read)
  useEffect(() => {
    const id = setInterval(() => setSnap(read()), SAMPLE_MS)
    return () => clearInterval(id)
  }, [])
  const setEcosystem = useSimStore((s) => s.setEcosystem)
  const removePlant = useSimStore((s) => s.removePlant)
  const on = useSimStore((s) => s.ecosystem !== null)
  const eco = focus?.eco

  return (
    <div className="panel garden-panel">
      <h3>
        {m.garden.heading} <span className="muted">{on ? m.garden.places(plot.length, POPULATION_CAP) : m.garden.apart}</span>
      </h3>
      <label className="soil-toggle">
        <input type="checkbox" checked={on} onChange={(e) => setEcosystem(e.target.checked)} />
        {m.garden.shared}
      </label>
      {!on && <p className="tissue-note">{m.garden.offNote}</p>}
      {on && (
        <p className="term-line">
          {m.garden.shading} <Term term={GLOSSARY.canopyLight} />
        </p>
      )}
      {on && climate.manual && <p className="tissue-note">{m.garden.manualNote}</p>}

      {on && focus && eco && (
        <div className="garden-focus">
          <Share label={m.garden.lightReaching(m.explain.plant.name[focus.species])} value={eco.lightMean} hint={m.garden.lightHint} />
          <Share label={m.garden.water} value={eco.supply} hint={m.garden.waterHint} />
          <Share label={m.garden.reserve} value={eco.reserve} hint={m.garden.reserveHint} />
          <div className="garden-line">
            <span>{eco.parent ? m.garden.child(eco.generation, eco.parent) : m.garden.planted}</span>
            <button className="btn small" disabled={plot.length < 2} onClick={() => removePlant(focus.id)} title={m.garden.fellTitle}>
              {m.garden.fell}
            </button>
          </div>
        </div>
      )}

      {on && <SoilControls />}

      {on && ecosystem && (
        <>
          <PopulationChart census={ecosystem.census} />
          <div className="tissue-kv">
            <span>{m.garden.births}</span>
            <b>
              {ecosystem.births} · {ecosystem.deaths}
            </b>
            <span>{m.garden.seeds}</span>
            <b>{ecosystem.seedBank.length}</b>
          </div>
          {ecosystem.log.length > 0 && (
            <ul className="garden-log" aria-label={m.garden.log}>
              {[...ecosystem.log]
                .reverse()
                .slice(0, 6)
                .map((e) => (
                  <li key={`${e.id}:${e.what}`}>
                    <span>
                      {m.explain.plant.name[e.species]} {WHAT[e.what]}
                    </span>
                    <span className="muted">{climate.manual ? e.id : calendarDate(e.day)}</span>
                  </li>
                ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function Share({ label, value, hint }: { label: string; value: number; hint: string }) {
  const percent = `${(value * 100).toFixed(0)} %`
  return (
    <div className="tissue-meter" title={hint}>
      <div className="tissue-meter-head">
        <span>{label}</span>
        <b>{percent}</b>
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: percent.replace(' ', ''), background: '#4ade80' }} />
      </div>
    </div>
  )
}

/** What the voxels show, and where the block is cut. */
function SoilControls() {
  const overlay = usePlantViewStore((s) => s.gardenOverlay)
  const setOverlay = usePlantViewStore((s) => s.setGardenOverlay)
  const cut = usePlantViewStore((s) => s.gardenCut)
  const setCut = usePlantViewStore((s) => s.setGardenCut)
  const o = GARDEN_OVERLAYS[overlay]
  const colourSafe = useDisplayStore((s) => s.colourSafe)
  return (
    <div className="soil-overlay">
      <div className="soil-chips" role="group" aria-label={m.garden.soilShows}>
        {GARDEN_OVERLAY_IDS.map((id) => (
          <button key={id} className={`soil-chip small ${id === overlay ? 'active' : ''}`} aria-pressed={id === overlay} onClick={() => setOverlay(id)}>
            {GARDEN_OVERLAYS[id].label}
          </button>
        ))}
      </div>
      <div className="soil-ramp" style={{ background: `linear-gradient(90deg, ${gardenStops(overlay, colourSafe).map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(', ')})` }} />
      <div className="soil-ramp-ticks">
        {o.ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      <p className="tissue-note">{o.hint}</p>
      <div className="control">
        <label>
          <span>{m.garden.cut}</span>
          <span className="value">{Math.round(cut * 100)} %</span>
        </label>
        <input type="range" min={0} max={0.95} step={0.05} value={cut} aria-label={m.garden.cut} onChange={(e) => setCut(Number(e.target.value))} />
      </div>
    </div>
  )
}
