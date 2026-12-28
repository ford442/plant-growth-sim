import { useParasiteStore } from '../../stores/parasiteStore'
import { MODIFIER_DEFS, PARASITE_SPECIES } from '../../simulation/parasite/modifiers'
import { LIFE_CYCLE } from '../../simulation/parasite/lifeCycleGraph'
import { COMPARTMENT_LABEL, STAGE_DEFS } from '../../simulation/parasite/stages'
import type { ParasiteViewScale } from '../../simulation/scales'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'
import { CellReadout } from './CellReadout'
import { JunctionStrip } from './JunctionStrip'
import { CystReadout } from './CystReadout'
import { OocystReadout } from './OocystReadout'
import { OrganelleReadout } from './OrganelleReadout'

/** Reference panel: what is on screen, the challenge modifiers, the FSM. */
export function ParasiteInfoPanel({ scale }: { scale: ParasiteViewScale }) {
  const config = useParasiteStore((s) => s.config)
  const world = useParasiteStore((s) => s.world)
  const setModifier = useParasiteStore((s) => s.setModifier)
  const setForceEgress = useParasiteStore((s) => s.setForceEgress)

  const species = PARASITE_SPECIES[config.species]
  const locked = species.modifiers.lockedLatency

  return (
    <div className="panel parasite-info">
      <h3>
        {species.short} <span className="muted">{COMPARTMENT_LABEL[world.compartment]}</span>
      </h3>
      <p className="gem-blurb">{species.mechanic}</p>

      <div className="kv-grid">
        <span>{pm.info.definitiveHost}</span>
        <b>{species.definitiveHost}</b>
        <span>{pm.info.intermediate}</span>
        <b>{species.intermediateHost}</b>
        <span>{pm.info.vertical}</span>
        <b>{species.vertical}</b>
      </div>

      {scale === 'cell' && <CellReadout world={world} />}

      <JunctionStrip world={world} />

      {(scale === 'tissue' || scale === 'slice') && <CystReadout world={world} />}

      {scale === 'environment' && <OocystReadout world={world} />}

      {scale === 'organelle' && <OrganelleReadout />}

      <div className="status-label">{pm.info.modifiers}</div>
      <div className="toggle-column">
        {MODIFIER_DEFS.map((m) => {
          const forced = m.id === 'lockedLatency' && locked
          return (
            <label className="toggle" key={m.id} title={`${m.gene} — ${m.effect}`}>
              <input
                type="checkbox"
                checked={config.modifiers[m.id] || forced}
                disabled={forced}
                onChange={(e) => setModifier(m.id, e.target.checked)}
              />
              {m.name}
              {forced && <span className="muted">{` ${pm.info.bySpecies}`}</span>}
            </label>
          )
        })}
        <label className="toggle" title={pm.info.forceEgressTitle}>
          <input
            type="checkbox"
            checked={config.forceEgress}
            onChange={(e) => setForceEgress(e.target.checked)}
          />
          {pm.info.forceEgress}
        </label>
      </div>

      <div className="status-label">{pm.info.stageReference}</div>
      <p className="term-line">
        <Term term={PARASITE_GLOSSARY.tachyzoite} /> · <Term term={PARASITE_GLOSSARY.bradyzoite} /> · <Term term={PARASITE_GLOSSARY.oocyst} /> ·{' '}
        <Term term={PARASITE_GLOSSARY.glideosome} />
      </p>
      <div className="habit-list">
        {(['tachyzoite', 'bradyzoite', 'tissueCyst', 'sporulatedOocyst', 'sporozoite'] as const).map((id) => {
          const s = STAGE_DEFS[id]
          return (
            <div key={id} className="habit-row" title={s.note}>
              <span className="swatch" style={{ background: s.color }} />
              <span className="habit-name">{s.name}</span>
              <span className="habit-pct">
                {s.length === s.width ? `${s.length} µm` : `${s.length} × ${s.width} µm`}
              </span>
            </div>
          )
        })}
      </div>

      <details className="fsm-details">
        <summary>{pm.info.transitions}</summary>
        <ul className="fsm-list">
          {LIFE_CYCLE.map((t) => (
            <li key={t.id}>
              <b>{t.name}</b>
              <span>{t.note}</span>
            </li>
          ))}
        </ul>
      </details>
    </div>
  )
}
