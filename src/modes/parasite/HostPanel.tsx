import { useParasiteStore } from '../../stores/parasiteStore'
import { leverToPh, NICHES, NICHE_DEFS, type EffectorFlags } from '../../simulation/parasite/hostImmunity'
import { effectiveImmunity } from '../../simulation/parasite/bfdSwitch'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'
import { pct } from './pct'

/**
 * The effector *loci* this strain carries. Unticking one is a knockout for the
 * whole run; whether a carried effector is being secreted at this moment is the
 * ability button in the viewport HUD (`parasite/GameHud.tsx`).
 */
const EFFECTOR_LABELS: { key: keyof EffectorFlags; name: string; detail: string }[] = [
  { key: 'rop16', name: 'ROP16', detail: pm.host.effectorDetail.rop16 },
  { key: 'rop18rop5', name: 'ROP18 + ROP5', detail: pm.host.effectorDetail.rop18rop5 },
  { key: 'tgist', name: 'TgIST', detail: pm.host.effectorDetail.tgist },
]

/** Host immunity, tissue niche and the stressors that drive the BFD1 switch. */
export function HostPanel() {
  const config = useParasiteStore((s) => s.config)
  const host = useParasiteStore((s) => s.world.host)
  const compartment = useParasiteStore((s) => s.world.compartment)
  const setConfig = useParasiteStore((s) => s.setConfig)
  const setStress = useParasiteStore((s) => s.setStress)
  const setEffector = useParasiteStore((s) => s.setEffector)
  const setNicheFocus = useParasiteStore((s) => s.setNicheFocus)

  const immunity = effectiveImmunity(host.fields.ifnGamma, host.fields.irg)
  const inEnvironment = compartment === 'environment'

  return (
    <div className="panel host-panel">
      <h3>{inEnvironment ? pm.host.soil : pm.host.heading}</h3>

      {inEnvironment ? (
        <>
          <p className="gem-blurb">{pm.host.soilBlurb}</p>
          <div className="control">
            <label>
              {pm.host.temperature}
              <span className="val">{config.temperature.toFixed(0)} °C</span>
            </label>
            <input
              type="range"
              min={-5}
              max={45}
              step={1}
              aria-label={pm.host.temperature}
              value={config.temperature}
              onChange={(e) => setConfig({ temperature: +e.target.value })}
            />
          </div>
          <div className="control">
            <label>
              {pm.host.moisture}
              <span className="val">
                {pct(config.moisture)} <span className="muted">{pm.host.oxygen}</span>
              </span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              aria-label={pm.host.moisture}
              value={config.moisture}
              onChange={(e) => setConfig({ moisture: +e.target.value })}
            />
          </div>
        </>
      ) : (
        <>
          <div className="status-bar">
            <div className="status-label">{pm.host.health}</div>
            <div className="bar-track">
              <div
                className="bar-fill"
                style={{
                  width: `${host.health * 100}%`,
                  background: host.health > 0.6 ? '#4ade80' : host.health > 0.25 ? '#fbbf24' : '#f87171',
                }}
              />
            </div>
          </div>

          <div className="field-grid">
            <FieldBar label="IL-12" value={host.fields.il12} color="#60a5fa" />
            <FieldBar label="IFN-γ" value={host.fields.ifnGamma} color="#fbbf24" />
            <FieldBar label="IRG" value={host.fields.irg} color="#f87171" />
            <FieldBar label="NO" value={host.fields.no} color="#a78bfa" />
            <FieldBar label="ROS" value={host.fields.ros} color="#fb923c" />
            <FieldBar label="M2" value={host.m2} color="#34d399" />
          </div>
          <div className={`gem-status ${host.collapsed ? 'tone-bad' : immunity > 0.3 ? 'tone-good' : 'tone-warn'}`}>
            {host.collapsed
              ? pm.host.collapsed
              : pm.host.immunity(pct(immunity))}
          </div>

          <div className="control" data-lesson="immunity">
            <label title={pm.host.immunosuppressionTitle}>
              {pm.host.immunosuppression}
              <span className="val">{pct(config.immunosuppression)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              aria-label={pm.host.immunosuppression}
              value={config.immunosuppression}
              onChange={(e) => setConfig({ immunosuppression: +e.target.value })}
            />
          </div>

          <div data-lesson="stress">
          <div className="status-label">
            {pm.host.stressorsBefore} <Term term={PARASITE_GLOSSARY.bfd1} /> {pm.host.stressorsAfter}
          </div>
          <div className="control">
            <label>
              {pm.host.alkaline}
              <span className="val">pH {leverToPh(config.stress.alkaline).toFixed(1)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              aria-label={pm.host.alkaline}
              value={config.stress.alkaline}
              onChange={(e) => setStress({ alkaline: +e.target.value })}
            />
          </div>
          <div className="control">
            <label>
              {pm.host.starvation}
              <span className="val">{pct(config.stress.starvation)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              aria-label={pm.host.starvation}
              value={config.stress.starvation}
              onChange={(e) => setStress({ starvation: +e.target.value })}
            />
          </div>
          <div className="control">
            <label>
              {pm.host.heatShock}
              <span className="val">{(37 + config.stress.heatShock * 6).toFixed(1)} °C</span>
            </label>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              aria-label={pm.host.heatShock}
              value={config.stress.heatShock}
              onChange={(e) => setStress({ heatShock: +e.target.value })}
            />
          </div>

          </div>

          <div className="status-label">{pm.host.effectors}</div>
          <p className="term-line">
            <Term term={PARASITE_GLOSSARY.rop16} /> · <Term term={PARASITE_GLOSSARY.tgist} /> · <Term term={PARASITE_GLOSSARY.irg} />
          </p>
          <div className="toggle-column">
            {EFFECTOR_LABELS.map((e) => (
              <label className="toggle" key={e.key} title={e.detail}>
                <input
                  type="checkbox"
                  checked={config.effectors[e.key]}
                  onChange={(ev) => setEffector(e.key, ev.target.checked)}
                />
                {e.name}
              </label>
            ))}
          </div>
          <div className="gem-note">{pm.host.knockoutNote}</div>

          <div className="status-label">{pm.host.niche}</div>
          <div className="niche-row">
            {NICHES.map((id) => (
              <button
                key={id}
                className={`niche-btn ${config.nicheFocus === id ? 'active' : ''}`}
                style={{ borderColor: config.nicheFocus === id ? NICHE_DEFS[id].color : undefined }}
                onClick={() => setNicheFocus(id)}
                title={NICHE_DEFS[id].note}
              >
                <span className="swatch" style={{ background: NICHE_DEFS[id].color }} />
                {NICHE_DEFS[id].name}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function FieldBar({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <span className="field-bar">
        <span style={{ width: `${Math.min(1, value) * 100}%`, background: color }} />
      </span>
    </div>
  )
}
