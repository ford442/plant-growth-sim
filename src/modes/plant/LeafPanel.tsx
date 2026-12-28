import { useEffect, useState } from 'react'
import { leafStatus, type LeafStatus, type LeafStatusId } from '../../explain/leaf'
import { GLOSSARY } from '../../content/glossary'
import { useDisplayStore } from '../../stores/displayStore'
import { useSimStore } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import type { SpeciesId } from '../../simulation/species'
import { HEX, LEAF_COLOUR } from './cellular/palette'
import { LEAF_ANATOMY, poreWidth } from './leaf/anatomy'
import { leafReading, type LeafReading } from './leaf/reading'
import { Term } from '../../components/learn/Term'
import { m } from '../../i18n'

interface Snapshot {
  leaf: LeafReading
  status: LeafStatus
  species: SpeciesId
}

function read(): Snapshot {
  const s = useSimStore.getState()
  const leaf = leafReading(s, useTimeStore.getState().speed)
  return { leaf, status: leafStatus(leaf, s.waterStatus, s.soil.supply), species: s.species }
}

/** The stomata move on every step; a person needs a few readings a second (as `TissuePanel`). */
function useLeafSnapshot(): Snapshot {
  const [snap, setSnap] = useState(read)
  useEffect(() => {
    const id = setInterval(() => setSnap(read()), 200)
    return () => clearInterval(id)
  }, [])
  return snap
}

const STATUS_COLOR: Record<LeafStatusId, string> = {
  open: '#4ade80',
  held: '#fbbf24',
  shut: '#f87171',
  dark: '#7dd3fc',
  bare: '#7dd3fc',
}

const pct = (v: number) => `${Math.round(v * 100)}%`

function Meter({ label, value, text, color, hint }: { label: string; value: number; text: string; color: string; hint: string }) {
  return (
    <div className="tissue-meter" title={hint}>
      <div className="tissue-meter-head">
        <span>{label}</span>
        <b>{text}</b>
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${Math.min(1, value) * 100}%`, background: color }} />
      </div>
    </div>
  )
}

const level = (v: number) => (v > 0.8 ? '#4ade80' : v > 0.5 ? '#fbbf24' : '#f87171')

/** Glanceable strip over the viewport: how open the stomata are, why, what goes out and what comes in. */
export function LeafHud() {
  useDisplayStore((s) => s.colourSafe) // the bars read the palette in use
  const { leaf, status } = useLeafSnapshot()
  const t = m.leaf
  return (
    <div className="tissue-hud leaf-hud">
      <div className="tissue-status" style={{ borderColor: STATUS_COLOR[status.id] }}>
        <span className="tissue-dot" style={{ background: STATUS_COLOR[status.id] }} />
        <div>
          <b style={{ color: STATUS_COLOR[status.id] }}>
            {t.stomataOpen(Math.round(leaf.stomata * 100))}
            {leaf.midday && ` ${t.midday}`}
          </b>
          <p>{status.text}</p>
        </div>
      </div>
      <div className="tissue-hud-col">
        <Meter label={t.leafWater} value={leaf.water} text={pct(leaf.water)} color={level(leaf.water)} hint={t.leafWaterHint} />
        <Meter label={t.pull} value={leaf.vpd / 4} text={`${leaf.vpd.toFixed(1)} kPa`} color="#94b8c8" hint={t.pullHint} />
      </div>
      <div className="tissue-hud-col">
        <Meter label={t.waterOut} value={leaf.flux * leaf.leaves} text={pct(leaf.flux * leaf.leaves)} color={HEX.water} hint={t.waterOutHint} />
        <Meter label={t.carbonIn} value={leaf.fixing * leaf.leaves} text={pct(leaf.fixing * leaf.leaves)} color={HEX.carbon} hint={t.carbonInHint} />
      </div>
    </div>
  )
}

export function LeafPanel() {
  useDisplayStore((s) => s.colourSafe)
  const { leaf, species } = useLeafSnapshot()
  const a = LEAF_ANATOMY[species]
  const t = m.leaf
  const row = (key: string, colour: string, label: React.ReactNode, role: string, round = false) => (
    <div key={key} className="tissue-legend-row">
      <span className={round ? 'swatch round' : 'swatch'} style={{ background: colour }} />
      <span>
        <b>{label}</b> — {role}
      </span>
    </div>
  )
  return (
    <div className="panel tissue-panel">
      <h3>
        {t.heading} <span className="muted">{t.sub}</span>
      </h3>
      <div className="tissue-kv">
        <span>{t.pore}</span>
        <b>{t.poreValue(poreWidth(leaf.stomata, a).toFixed(1), a.stomaLength)}</b>
        <span>{t.density}</span>
        <b>{t.densityValue(a.stomaDensity)}</b>
        <span>{t.thickness}</span>
        <b>{a.thickness} µm</b>
      </div>
      <div className="tissue-legend">
        {row('stomata', HEX[LEAF_COLOUR.stomata], <Term term={GLOSSARY.stomata}>{t.kind.stomata.label}</Term>, t.kind.stomata.role)}
        {row('epidermis', HEX[LEAF_COLOUR.epidermis], t.kind.epidermis.label, t.kind.epidermis.role)}
        {a.palisadeRows > 0 && row('palisade', HEX[LEAF_COLOUR.palisade], t.kind.palisade.label, t.kind.palisade.role)}
        {row('spongy', HEX[LEAF_COLOUR.spongy], t.kind.spongy.label, t.kind.spongy.role)}
        {row('sheath', HEX[LEAF_COLOUR.sheath], t.vein, t.veinRole)}
        {row('water', HEX.water, <Term term={GLOSSARY.transpiration}>{t.water}</Term>, t.waterRole, true)}
        {row('vapour', HEX.vapour, <Term term={GLOSSARY.vpd}>{t.vapour}</Term>, t.vapourRole, true)}
        {row('carbon', HEX.carbon, t.carbon, t.carbonRole, true)}
      </div>
      <p className="tissue-note">{t.note}</p>
    </div>
  )
}
