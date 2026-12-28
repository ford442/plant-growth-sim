import { useGemStore } from '../../stores/gemStore'
import { GEMSTONE_PRESETS, GEOLOGY_RANGES } from '../../simulation/GemstonePresets'
import { growthMode, GROWTH_MODE_LABEL, type CrystalStatus } from '../../simulation/CrystalGrowth'
import { GEM_GLOSSARY } from '../../content/glossary.gem'
import { Term } from '../../components/learn/Term'
import { PhaseDiagram } from './PhaseDiagram'
import { gm } from '../../i18n/gem'

const LP_MIN = Math.log10(GEOLOGY_RANGES.pressure.min)
const LP_MAX = Math.log10(GEOLOGY_RANGES.pressure.max)

const STATUS_LABEL: Record<CrystalStatus, { text: string; tone: 'good' | 'warn' | 'bad' }> = {
  growing: { text: gm.geology.status.growing, tone: 'good' },
  mature: { text: gm.geology.status.mature, tone: 'good' },
  equilibrium: { text: gm.geology.status.equilibrium, tone: 'warn' },
  unstable: { text: gm.geology.status.unstable, tone: 'bad' },
  dissolving: { text: gm.geology.status.dissolving, tone: 'bad' },
  resorbing: { text: gm.geology.status.resorbing, tone: 'bad' },
}

const formatP = (p: number) => (p < 1 ? p.toFixed(2) : p < 10 ? p.toFixed(1) : p.toFixed(0))

export function GeologyPanel() {
  const gemstone = useGemStore((s) => s.gemstone)
  const geology = useGemStore((s) => s.geology)
  const setGeology = useGemStore((s) => s.setGeology)
  const status = useGemStore((s) => s.crystal.status)
  const peak = useGemStore((s) => s.crystal.peakTemperature)
  const def = GEMSTONE_PRESETS[gemstone]

  const stability = def.stability(geology)
  const sigma = geology.saturation - 1
  const mode = growthMode(sigma, stability)
  const note = def.phaseNote(geology, peak)
  const st = STATUS_LABEL[status]

  return (
    <div className="panel geology-panel">
      <h3>{gm.geology.heading}</h3>

      <div className="control">
        <label>
          {gm.geology.temperature}
          <span className="val">{geology.temperature.toFixed(0)}°C</span>
        </label>
        <input
          type="range"
          min={GEOLOGY_RANGES.temperature.min}
          max={GEOLOGY_RANGES.temperature.max}
          step={5}
          aria-label={gm.geology.temperature}
          value={geology.temperature}
          onChange={(e) => setGeology({ temperature: +e.target.value })}
        />
      </div>

      <div className="control">
        <label>
          {gm.geology.pressure}
          <span className="val">
            {formatP(geology.pressure)} kbar <span className="muted">≈ {(geology.pressure * 3.3).toFixed(geology.pressure < 3 ? 1 : 0)} km</span>
          </span>
        </label>
        <input
          type="range"
          min={LP_MIN}
          max={LP_MAX}
          step={0.005}
          aria-label={gm.geology.pressure}
          value={Math.log10(geology.pressure)}
          onChange={(e) => setGeology({ pressure: 10 ** +e.target.value })}
        />
      </div>

      <div className="control" data-lesson="saturation">
        <label>
          {gm.geology.saturationS}
          <span className="val">
            {geology.saturation.toFixed(2)} <span className="muted">σ {sigma >= 0 ? '+' : ''}{(sigma * 100).toFixed(0)}%</span>
          </span>
        </label>
        <input
          type="range"
          min={GEOLOGY_RANGES.saturation.min}
          max={GEOLOGY_RANGES.saturation.max}
          step={0.01}
          aria-label={gm.geology.saturation}
          value={geology.saturation}
          onChange={(e) => setGeology({ saturation: +e.target.value })}
        />
      </div>

      <div className="control">
        <label title={`${def.dopant.effect} (max ${def.dopant.maxLabel})`}>
          {def.dopant.label}
          <span className="val">{(geology.impurity * 100).toFixed(0)}%</span>
        </label>
        <input
          type="range"
          min={0}
          max={1}
          step={0.01}
          aria-label={def.dopant.label}
          value={geology.impurity}
          onChange={(e) => setGeology({ impurity: +e.target.value })}
        />
      </div>

      <PhaseDiagram def={def} geology={geology} onPick={(temperature, pressure) => setGeology({ temperature, pressure })} />

      <div className="status-bar">
        <div className="status-label">{gm.geology.stability}</div>
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{
              width: `${stability * 100}%`,
              background: stability > 0.6 ? 'var(--accent)' : stability > 0.2 ? '#fbbf24' : '#f87171',
            }}
          />
        </div>
        <div className={`gem-status tone-${st.tone}`}>{st.text}</div>
        <div className="gem-mode">{GROWTH_MODE_LABEL[mode]}</div>
        <p className="term-line">
          <Term term={GEM_GLOSSARY.supersaturation} /> · <Term term={GEM_GLOSSARY.bcf} />
        </p>
        {note && <div className="gem-note">{note}</div>}
        <button className="btn reset-conditions" onClick={() => setGeology({ ...def.defaults })}>
          {gm.geology.restore(def.name.toLowerCase())}
        </button>
      </div>
    </div>
  )
}
