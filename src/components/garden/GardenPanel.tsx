import { useEffect, useState } from 'react'
import { calendarDate } from '../../simulation/climate'
import type { LifeEvent } from '../../simulation/ecosystem/ecosystem'
import { POPULATION_CAP } from '../../simulation/ecosystem/population'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { useSimStore } from '../../stores/simStore'
import { PopulationChart } from './PopulationChart'
import { GARDEN_OVERLAYS, GARDEN_OVERLAY_IDS } from './soilVoxels'

const SAMPLE_MS = 250

const read = () => {
  const { ecosystem, plot, focusId, climate } = useSimStore.getState()
  return { ecosystem, plot, climate, focus: plot.find((p) => p.id === focusId) }
}

const WHAT: Record<LifeEvent['what'], string> = {
  born: 'came up',
  starved: 'starved for light',
  old: 'died of age',
  withered: 'withered after seeding',
  felled: 'was felled',
}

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
        Garden <span className="muted">{on ? `${plot.length} of ${POPULATION_CAP} places` : 'plants that never meet'}</span>
      </h3>
      <label className="soil-toggle">
        <input type="checkbox" checked={on} onChange={(e) => setEcosystem(e.target.checked)} />
        Shared soil and light
      </label>
      {!on && <p className="tissue-note">Turn it on to let the plants shade each other, drink from the same ground, set seed and die.</p>}
      {on && climate.manual && <p className="tissue-note">With the weather set by hand the calendar stands still, so nothing sets seed, comes up or dies. Turn the climate on in the weather panel.</p>}

      {on && focus && eco && (
        <div className="garden-focus">
          <Share label={`Light reaching the ${focus.species}`} value={eco.lightMean} hint="Share of the light above the canopy that its neighbours let through, over the last few days." />
          <Share label="Water it gets ÷ needs" value={eco.supply} hint="What its roots drew from the shared soil at the last soil step, against its transpiration." />
          <Share label="Carbon reserve" value={eco.reserve} hint="Falls while it respires more than it can photosynthesise; at zero it starves." />
          <div className="garden-line">
            <span>{eco.parent ? `Generation ${eco.generation}, child of ${eco.parent}` : 'Planted with the bed'}</span>
            <button className="btn small" disabled={plot.length < 2} onClick={() => removePlant(focus.id)} title="Take this plant out: its neighbours get its light and water">
              Fell it
            </button>
          </div>
        </div>
      )}

      {on && <SoilControls />}

      {on && ecosystem && (
        <>
          <PopulationChart census={ecosystem.census} />
          <div className="tissue-kv">
            <span>Came up · died</span>
            <b>
              {ecosystem.births} · {ecosystem.deaths}
            </b>
            <span>Seeds in the ground</span>
            <b>{ecosystem.seedBank.length}</b>
          </div>
          {ecosystem.log.length > 0 && (
            <ul className="garden-log" aria-label="Latest births and deaths">
              {[...ecosystem.log]
                .reverse()
                .slice(0, 6)
                .map((e) => (
                  <li key={`${e.id}:${e.what}`}>
                    <span>
                      {e.species} {WHAT[e.what]}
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
  return (
    <div className="soil-overlay">
      <div className="soil-chips" role="group" aria-label="What the soil shows">
        {GARDEN_OVERLAY_IDS.map((id) => (
          <button key={id} className={`soil-chip small ${id === overlay ? 'active' : ''}`} aria-pressed={id === overlay} onClick={() => setOverlay(id)}>
            {GARDEN_OVERLAYS[id].label}
          </button>
        ))}
      </div>
      <div className="soil-ramp" style={{ background: `linear-gradient(90deg, ${o.stops.map(([t, c]) => `${c} ${Math.round(t * 100)}%`).join(', ')})` }} />
      <div className="soil-ramp-ticks">
        {o.ticks.map((t, i) => (
          <span key={i}>{t}</span>
        ))}
      </div>
      <p className="tissue-note">{o.hint}</p>
      <div className="control">
        <label>
          <span>Cut the block open</span>
          <span className="value">{Math.round(cut * 100)} %</span>
        </label>
        <input type="range" min={0} max={0.95} step={0.05} value={cut} aria-label="Cut the block open" onChange={(e) => setCut(Number(e.target.value))} />
      </div>
    </div>
  )
}
