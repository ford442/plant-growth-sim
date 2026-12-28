/**
 * DOM side of the tissue slice: the scale bar and hover tooltip that sit over
 * the viewport, and the sidebar panel (tissue palette, level of detail, scale
 * reference). Like the other parasite panels it only reads stores — the tooltip
 * samples the simulation a few times a second rather than re-rendering per tick.
 */

import { Fragment, useEffect, useMemo, useReducer, useRef } from 'react'
import { LOD_TIERS, type LodTier } from '../../rendering/lod/adaptiveLod'
import { NICHES, NICHE_DEFS } from '../../simulation/parasite/hostImmunity'
import { CYST_MAX_DIAMETER, CYST_MIN_DIAMETER, CYST_WALL_MAX, STAGE_DEFS } from '../../simulation/parasite/stages'
import { CELL_RADIUS, MATURE_CYST_BRADYZOITES } from '../../simulation/parasite/world'
import { useParasiteStore } from '../../stores/parasiteStore'
import { useSliceViewStore } from '../../stores/sliceViewStore'
import { describeCyst } from './slice/cystInfo'
import { SLICE_PALETTES } from './slice/palette'
import { SLICE_LOD } from './slice/sliceLod'
import { stressCysts } from './slice/syntheticCysts'
import { pm } from '../../i18n/parasite'

const TIER_LABEL: Record<LodTier, string> = pm.slice.tier

/** The scale bar: a rule whose width really spans `um` micrometres at the focal plane. */
function SliceScaleBar() {
  const bar = useSliceViewStore((s) => s.scaleBar)
  if (!bar) return null
  return (
    <div className="slice-scalebar" aria-label={pm.slice.scaleBar(bar.label)}>
      <div className="slice-scalebar-rule" style={{ width: bar.px }} />
      <span>{bar.label}</span>
    </div>
  )
}

/** Stage, age and bradyzoite count of the cyst under the pointer. Follows the pointer in the DOM, not through React state. */
function SliceTooltip() {
  const hoverId = useSliceViewStore((s) => s.hoverId)
  const stress = useSliceViewStore((s) => s.stress)
  const el = useRef<HTMLDivElement>(null)
  const [, refresh] = useReducer((n: number) => n + 1, 0)

  // follow the pointer
  useEffect(() => {
    const host = el.current?.parentElement
    if (!host) return
    const move = (e: PointerEvent) => {
      const tip = el.current
      if (!tip) return
      const r = host.getBoundingClientRect()
      const x = e.clientX - r.left
      const y = e.clientY - r.top
      // to the pointer's right, else its left, and always inside the view
      const right = x + 16
      const left = right + tip.offsetWidth <= r.width - 8 ? right : x - 16 - tip.offsetWidth
      tip.style.left = `${Math.max(8, left)}px`
      tip.style.top = `${Math.max(8, Math.min(y + 16, r.height - tip.offsetHeight - 8))}px`
    }
    // `pointerdown` too: a tap moves nothing
    host.addEventListener('pointermove', move)
    host.addEventListener('pointerdown', move)
    return () => {
      host.removeEventListener('pointermove', move)
      host.removeEventListener('pointerdown', move)
    }
  }, [])

  // a cyst's age and count move with the sim, but a person reads them a few times a second
  useEffect(() => {
    if (hoverId === null) return
    const id = setInterval(refresh, 200)
    return () => clearInterval(id)
  }, [hoverId])

  const synthetic = useMemo(() => (stress > 0 ? stressCysts(stress) : null), [stress])
  const cyst =
    hoverId === null ? undefined : (synthetic ?? useParasiteStore.getState().world.cysts).find((c) => c.id === hoverId)
  const info = cyst ? describeCyst(cyst) : null

  return (
    <div ref={el} className={`slice-tooltip ${info ? 'show' : ''}`} role="tooltip">
      {info && (
        <>
          <div className={`slice-tooltip-title ${info.stage}`}>{info.title}</div>
          <div className="kv-grid">
            {info.rows.map(([label, value]) => (
              <Fragment key={label}>
                <span>{label}</span>
                <b>{value}</b>
              </Fragment>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** Everything that floats over the slice viewport. Absent while there is no host, as the scene itself is. */
export function SliceOverlay() {
  const inHost = useParasiteStore((s) => s.world.compartment !== 'environment')
  if (!inHost) return null
  return (
    <>
      <SliceScaleBar />
      <SliceTooltip />
    </>
  )
}

/** Sidebar: tissue palette, level of detail, and the real sizes everything is drawn at. */
export function SlicePanel() {
  const niche = useSliceViewStore((s) => s.niche)
  const tier = useSliceViewStore((s) => s.lodTier)
  const auto = useSliceViewStore((s) => s.lodAuto)
  const stress = useSliceViewStore((s) => s.stress)
  const stats = useSliceViewStore((s) => s.stats)
  const setNiche = useSliceViewStore((s) => s.setNiche)
  const setLodTier = useSliceViewStore((s) => s.setLodTier)
  const setLodAuto = useSliceViewStore((s) => s.setLodAuto)

  const budget = SLICE_LOD[tier].bradyzoiteBudget
  const capped = stats.drawn < stats.total

  return (
    <div className="panel slice-panel">
      <h3>{pm.slice.heading}</h3>
      <p className="gem-blurb">{pm.slice.blurb}</p>

      <div className="status-label">{pm.slice.tissue}</div>
      <div className="niche-row">
        {NICHES.map((id) => (
          <button
            key={id}
            className={`niche-btn ${niche === id ? 'active' : ''}`}
            style={{ borderColor: niche === id ? NICHE_DEFS[id].color : undefined }}
            onClick={() => setNiche(id)}
            title={NICHE_DEFS[id].note}
          >
            <span className="swatch" style={{ background: SLICE_PALETTES[id].cell }} />
            {SLICE_PALETTES[id].name}
          </button>
        ))}
      </div>

      <div className="status-label">{pm.slice.detail}</div>
      <div className="slice-tier-row">
        {LOD_TIERS.map((t) => (
          <button
            key={t}
            className={`niche-btn ${tier === t ? 'active' : ''}`}
            onClick={() => setLodTier(t)}
            title={pm.slice.tierTitle(SLICE_LOD[t].bradyzoiteBudget.toLocaleString())}
          >
            {TIER_LABEL[t]}
          </button>
        ))}
      </div>
      <label className="toggle" title={pm.slice.adaptTitle}>
        <input type="checkbox" checked={auto} onChange={(e) => setLodAuto(e.target.checked)} />
        {pm.slice.adapt}
      </label>

      <div className="kv-grid">
        <span>{pm.slice.cystsShown}</span>
        <b>{stats.cysts}</b>
        <span>{pm.slice.drawn}</span>
        <b>
          {stats.drawn.toLocaleString()} <span className="muted">{pm.slice.of(stats.total.toLocaleString())}</span>
        </b>
        <span>{pm.slice.budget}</span>
        <b>{budget.toLocaleString()}</b>
      </div>
      {capped && (
        <div className="gem-note">{pm.slice.capped(TIER_LABEL[tier].toLowerCase())}</div>
      )}
      {stress > 0 && (
        <div className="gem-note tone-warn">
          {pm.slice.stressBefore(stress)}<code>?stress={stress}</code>{pm.slice.stressAfter}
        </div>
      )}

      <div className="status-label">{pm.slice.trueSize}</div>
      <div className="habit-list">
        <div className="habit-row">
          <span className="swatch" style={{ background: SLICE_PALETTES[niche].cell }} />
          <span className="habit-name">{pm.slice.hostCell}</span>
          <span className="habit-pct">{2 * CELL_RADIUS} µm</span>
        </div>
        <div className="habit-row">
          <span className="swatch" style={{ background: STAGE_DEFS.tissueCyst.color }} />
          <span className="habit-name">{pm.slice.youngCyst}</span>
          <span className="habit-pct">{CYST_MIN_DIAMETER} µm</span>
        </div>
        <div className="habit-row">
          <span className="swatch" style={{ background: STAGE_DEFS.tissueCyst.color }} />
          <span className="habit-name">{pm.slice.matureCyst(MATURE_CYST_BRADYZOITES)}</span>
          <span className="habit-pct">→ {CYST_MAX_DIAMETER} µm</span>
        </div>
        <div className="habit-row">
          <span className="swatch" style={{ background: STAGE_DEFS.bradyzoite.color }} />
          <span className="habit-name">{pm.slice.bradyzoite}</span>
          <span className="habit-pct">
            {STAGE_DEFS.bradyzoite.length} × {STAGE_DEFS.bradyzoite.width} µm
          </span>
        </div>
        <div className="habit-row">
          <span className="swatch" style={{ background: '#e9d8ff' }} />
          <span className="habit-name">{pm.slice.wall}</span>
          <span className="habit-pct">&lt; {CYST_WALL_MAX} µm</span>
        </div>
      </div>
    </div>
  )
}
