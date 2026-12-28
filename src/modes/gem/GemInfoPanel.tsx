import { useMemo } from 'react'
import { useGemStore } from '../../stores/gemStore'
import { GEMSTONE_PRESETS } from '../../simulation/GemstonePresets'
import { growthMode, GROWTH_MODE_LABEL, specimenMetrics } from '../../simulation/CrystalGrowth'
import { ELEMENT_STYLE, STRUCTURES, unitCell, type Element } from '../../simulation/CrystalLattice'
import { GEM_GLOSSARY } from '../../content/glossary.gem'
import { Term } from '../../components/learn/Term'
import type { GemViewOptions } from './CrystalViewer'
import type { GemViewScale } from '../../simulation/scales'
import { gm } from '../../i18n/gem'

const SYSTEM_LABEL = gm.info.system

function formatLayers(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} G`
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)} M`
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)} k`
  return n.toFixed(0)
}

export function GemInfoPanel({
  scale,
  options,
  onOptions,
}: {
  scale: GemViewScale
  options: GemViewOptions
  onOptions: (o: GemViewOptions) => void
}) {
  const gemstone = useGemStore((s) => s.gemstone)
  const h = useGemStore((s) => s.crystal.h)
  const def = GEMSTONE_PRESETS[gemstone]
  const metrics = useMemo(() => specimenMetrics(def, h), [def, h])

  return (
    <div className="panel gem-info">
      <h3>
        {def.name} <span className="muted">{def.formula}</span>
      </h3>
      <p className="gem-blurb">{def.habitNote}</p>
      <p className="term-line">
        <Term term={GEM_GLOSSARY.wulff} /> · <Term term={GEM_GLOSSARY.inclusions} />
        {def.look.pleochroism && (
          <>
            {' '}
            · <Term term={GEM_GLOSSARY.pleochroism} />
          </>
        )}
        {def.look.fluorescence && (
          <>
            {' '}
            · <Term term={GEM_GLOSSARY.fluorescence} />
          </>
        )}
      </p>

      <div className="kv-grid">
        <span>{gm.info.crystalSystem}</span>
        <b>{SYSTEM_LABEL[def.system]}</b>
        <span>{gm.info.groups}</span>
        <b>
          {def.pointGroup} · {def.spaceGroup}
        </b>
        <span>{gm.info.ior}</span>
        <b>{def.optics.ior.toFixed(3)}</b>
        <span>{gm.info.dispersion}</span>
        <b>{def.optics.dispersion.toFixed(3)}</b>
        <span>{gm.info.densityHardness}</span>
        <b>
          {def.optics.density.toFixed(2)} g/cm³ · {def.optics.hardness}
        </b>
      </div>

      <div className="habit-list">
        <div className="status-label">{gm.info.habit}</div>
        {def.faces.map((f, i) => (
          <div key={f.symbol + f.form} className="habit-row">
            <span className="swatch" style={{ background: f.color }} />
            <span className="habit-name">
              <b>{f.symbol}</b> {f.form} <span className="muted">{f.name}</span>
            </span>
            <span className="habit-bar">
              <span style={{ width: `${metrics.faceShare[i] * 100}%`, background: f.color }} />
            </span>
            <span className="habit-pct">{(metrics.faceShare[i] * 100).toFixed(0)}%</span>
          </div>
        ))}
      </div>

      {scale !== 'lattice' && (
        <div className="toggle-row">
          {scale !== 'cut' && (
            <label className="toggle">
              <input
                type="checkbox"
                checked={options.faceIndexing}
                onChange={(e) => onOptions({ ...options, faceIndexing: e.target.checked })}
              />
              {gm.info.faceIndexing}
            </label>
          )}
          {scale !== 'formation' && (
            <label className="toggle">
              <input
                type="checkbox"
                checked={options.phantoms}
                onChange={(e) => onOptions({ ...options, phantoms: e.target.checked })}
              />
              {gm.info.phantoms}
            </label>
          )}
        </div>
      )}

      {scale === 'lattice' && <LatticeLegend />}
    </div>
  )
}

function LatticeLegend() {
  const gemstone = useGemStore((s) => s.gemstone)
  const geology = useGemStore((s) => s.geology)
  const layers = useGemStore((s) => s.crystal.layersDeposited)
  const def = GEMSTONE_PRESETS[gemstone]
  const structure = STRUCTURES[def.lattice]
  const elements = useMemo(() => [...new Set(unitCell(def.lattice).map((a) => a.el))], [def.lattice])
  const mode = growthMode(geology.saturation - 1, def.stability(geology))
  const dopant = def.dopant.element as Element

  return (
    <div className="lattice-legend">
      <div className="status-label">
        {structure.name} · a={structure.cell.a.toFixed(2)} c={structure.cell.c.toFixed(2)} Å
      </div>
      <div className="legend-items">
        {elements.map((el) => (
          <span key={el} className="legend-item">
            <span className="dot" style={{ background: ELEMENT_STYLE[el].color }} />
            {el}
          </span>
        ))}
        <span className="legend-item">
          <span className="dot" style={{ background: ELEMENT_STYLE[dopant].color }} />
          {dopant} → {def.dopant.replaces}
        </span>
        <span className="legend-item">
          <span className="dot ghost" />
          {gm.info.vacancy}
        </span>
      </div>
      <div className="kv-grid">
        <span>{gm.info.mechanism}</span>
        <b>{GROWTH_MODE_LABEL[mode]}</b>
        <span>{gm.info.layers}</span>
        <b>{formatLayers(layers)}</b>
      </div>
      <p className="muted small">
        Front shown time-lapsed; defect &amp; dopant densities exaggerated ~10³× so they are visible.
        Each layer keeps the conditions it grew under.
      </p>
    </div>
  )
}
