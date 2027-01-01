import { useEffect, useState } from 'react'
import { useSimStore } from '../../stores/simStore'
import { useGemStore } from '../../stores/gemStore'
import { useModeStore } from '../../stores/modeStore'
import type { GeologyState } from '../../simulation/GemstonePresets'
import {
  geodeGeology,
  largestGeode,
  noduleLabel,
  soilMetrics,
  SOIL_PROFILE_IDS,
  SOIL_PROFILES,
  type SoilMetrics,
  type SoilNodule,
} from '../../simulation/SoilField'
import { focusPhenotype } from '../../simulation/plot'
import { OVERLAYS, overlayGradient, SOIL_OVERLAY_IDS, MINERAL_HEX, type SoilOverlay } from './soil/palette'
import { GLOSSARY } from '../../content/glossary'
import { Term } from '../../components/learn/Term'
import { useDisplayStore } from '../../stores/displayStore'
import { m as text } from '../../i18n'

interface Snapshot {
  metrics: SoilMetrics
  rootDepth: number
  blockedAt: number | null
  supply: number
  nutrient: number
  pco2: number
  demand: number
  uptake: number
  evaporation: number
  drainage: number
  geode: SoilNodule | null
  /** What the geode's own history makes of the lining Gem mode grows. */
  lining: GeologyState | null
  temperature: number
}

function read(): Snapshot {
  const { soil, soilProfile, weather, waterStatus } = useSimStore.getState()
  const geode = largestGeode(soil)
  const activity = Math.max(0, 1 - Math.abs(weather.temperature - 22) / 25) * waterStatus
  return {
    metrics: soilMetrics(soil, activity),
    rootDepth: soil.rootDepth,
    blockedAt: soil.blockedAt,
    supply: soil.supply,
    nutrient: soil.nutrient,
    pco2: soil.pco2,
    demand: soil.demand,
    uptake: soil.uptake,
    evaporation: soil.evaporation,
    drainage: soil.drainage,
    geode,
    lining: geode && geodeGeology(soil, geode, soilProfile),
    temperature: soil.temperature,
  }
}

/** The soil changes every tick; a person needs a few readings a second. */
function useSoilSnapshot(): Snapshot {
  const [snap, setSnap] = useState(read)
  useEffect(() => {
    const id = setInterval(() => setSnap(read()), 200)
    return () => clearInterval(id)
  }, [])
  return snap
}

const t = text.soilPanel
const pct = (v: number) => `${Math.round(v * 100)}%`

/** What the soil is doing to the plant right now, and what to try. */
function explain(s: Snapshot, profileName: string): string {
  const m = s.metrics
  if (s.blockedAt !== null)
    return `A cemented hardpan at ${s.blockedAt.toFixed(2)} m stops the main root, so the plant can only draw on the water above it and dries out sooner.`
  if (s.nutrient < 0.8)
    return 'Calcium is short in the root zone: heavy rain has leached it below the roots faster than weathering and the clay exchange pool can resupply it. Growth slows until it recovers.'
  if (s.supply < 0.7)
    return 'The roots cannot pull water fast enough from the drying soil. They take water but leave the minerals behind, so the rhizosphere is concentrating.'
  if (m.silicaS > 1.03 || m.calciteS > 1.03)
    return `The root zone is supersaturated (S > 1): minerals are precipitating as cement and as nodules nucleating on the roots. ${m.calciteS > 1.03 ? 'Root CO₂ falls as the plant slows, which drops calcite out on the roots.' : ''}`
  if (m.rootZoneMoisture > 0.7)
    return 'Wet soil: water percolates down through the root zone, dissolving minerals and carrying them deeper. Stop the rain and let the plant dry it to start precipitation.'
  return `${profileName}: minerals are dissolving from the parent material into the pore water. Dry spells concentrate them around the roots.`
}

function Meter({ label, value, hint }: { label: string; value: number; hint: string }) {
  const c = value > 0.6 ? '#4ade80' : value > 0.3 ? '#fbbf24' : '#f87171'
  return (
    <div className="tissue-meter" title={hint}>
      <div className="tissue-meter-head">
        <span>{label}</span>
        <b>{pct(value)}</b>
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${value * 100}%`, background: c }} />
      </div>
    </div>
  )
}

interface Props {
  overlay: SoilOverlay
  onOverlay: (o: SoilOverlay) => void
  /** Animated water particles (soil → root → stem) on or off. */
  flow: boolean
  onFlow: (on: boolean) => void
}

export function SoilPanel({ overlay, onOverlay, flow, onFlow }: Props) {
  const profileId = useSimStore((s) => s.soilProfile)
  const setProfile = useSimStore((s) => s.setSoilProfile)
  const roots = useSimStore((s) => focusPhenotype(s).roots)
  const setGemstone = useGemStore((s) => s.setGemstone)
  const setMode = useModeStore((s) => s.setMode)
  const snap = useSoilSnapshot()
  const profile = SOIL_PROFILES[profileId]
  const m = snap.metrics
  const ov = OVERLAYS[overlay]
  const colourSafe = useDisplayStore((s) => s.colourSafe)

  const openGeode = () => {
    const { lining } = read()
    if (!lining) return
    setGemstone('amethyst', lining)
    setMode('gem')
  }

  return (
    <div className="panel soil-panel">
      <h3>
        {t.heading} <span className="muted">{t.rootZone}</span>
      </h3>

      <div className="soil-profiles" data-lesson="soil" role="radiogroup" aria-label={t.profiles}>
        {SOIL_PROFILE_IDS.map((id) => (
          <button
            key={id}
            role="radio"
            aria-checked={id === profileId}
            className={`soil-chip ${id === profileId ? 'active' : ''}`}
            onClick={() => setProfile(id)}
            title={SOIL_PROFILES[id].parent}
          >
            {SOIL_PROFILES[id].name}
          </button>
        ))}
      </div>
      <p className="tissue-note">{profile.blurb}</p>

      <div className="tissue-status soil-status">
        <span className="tissue-dot" style={{ background: snap.supply > 0.7 && snap.nutrient > 0.8 ? '#4ade80' : '#fbbf24' }} />
        <p>{explain(snap, profile.name)}</p>
      </div>

      <div data-lesson="supply">
        <Meter label={t.supply} value={snap.supply} hint={t.supplyHint} />
      </div>
      <Meter label={t.calcium} value={snap.nutrient} hint={t.calciumHint} />

      <div className="tissue-kv">
        <span>{t.rootFront}</span>
        <b>
          {snap.rootDepth.toFixed(2)} m <span className="muted">{t.rootLimit(roots.maxDepth, roots.kind)}</span>
        </b>
        <span>{t.zoneWater}</span>
        <b>{pct(m.rootZoneMoisture)}</b>
        <span>{t.saturation}</span>
        <b>
          {m.silicaS.toFixed(2)} · {m.calciteS.toFixed(2)}
        </b>
        <span>{t.rootCo2}</span>
        <b>×{snap.pco2.toFixed(1)}</b>
        <span>{t.cement}</span>
        <b>
          {pct(m.maxCement)}
          {m.cementDepth !== null && <span className="muted">{t.cementFrom(m.cementDepth.toFixed(2))}</span>}
        </b>
        <span>
          <Term term={GLOSSARY.rhizolith}>{t.nodules}</Term>
        </span>
        <b>
          <span style={{ color: MINERAL_HEX.silica }}>{t.silicaCount(m.nodules.silica)}</span> ·{' '}
          <span style={{ color: MINERAL_HEX.calcite }}>{t.calciteCount(m.nodules.calcite)}</span>
        </b>
        <span>{t.largest}</span>
        <b>{m.largest ? `${noduleLabel(m.largest)}, ${(m.largest.radius * 2).toFixed(0)} mm` : '—'}</b>
        <span>
          <Term term={GLOSSARY.transpiration} /> · {t.uptake}
        </span>
        <b>
          {snap.demand.toFixed(1)} · {snap.uptake.toFixed(1)} <span className="muted">{t.perDay}</span>
        </b>
        <span>{t.evaporation}</span>
        <b>
          {snap.evaporation.toFixed(1)} · {snap.drainage.toFixed(1)} <span className="muted">{t.perDay}</span>
        </b>
        <span>{t.temperature}</span>
        <b>{snap.temperature.toFixed(1)}°C</b>
      </div>

      <div className="soil-overlay">
        <div className="soil-chips">
          {SOIL_OVERLAY_IDS.map((id) => (
            <button key={id} className={`soil-chip small ${id === overlay ? 'active' : ''}`} onClick={() => onOverlay(id)}>
              {OVERLAYS[id].label}
            </button>
          ))}
        </div>
        <div className="soil-ramp" style={{ background: overlayGradient(overlay, colourSafe) }} />
        <div className="soil-ramp-ticks">
          {ov.ticks.map((t, i) => (
            <span key={i}>{t}</span>
          ))}
        </div>
        <p className="tissue-note">{ov.hint}</p>
        <label className="soil-toggle">
          <input type="checkbox" checked={flow} onChange={(e) => onFlow(e.target.checked)} />
          <span>{t.showFlow}</span>
        </label>
        {flow && (
          <div className="tissue-legend-row">
            <span className="swatch round soil-water-dot" />
            <span>
              <b>Water</b> — each dot is water a root is drawing right now: it leaves the soil where the uptake is, runs up the roots
              (laterals merge into the main root), stem and branches to a leaf, and drifts off as vapour through the stomata. A thicker stream
              means a higher flux — it thins out as the soil dries, when the stomata shut, in the dark, or behind a hardpan.
            </span>
          </div>
        )}
        <div className="tissue-legend-row">
          <span className="swatch round" style={{ background: MINERAL_HEX.silica }} />
          <span>
            <b>Silica nodule</b> — chert; one that nucleated on a root and grew past 2 cm is a hollow, quartz-lined root-channel geode
          </span>
        </div>
        <div className="tissue-legend-row">
          <span className="swatch round" style={{ background: MINERAL_HEX.calcite }} />
          <span>
            <b>Calcite</b> — rhizoliths (calcified root sheaths) on roots, nodules in open soil
          </span>
        </div>
      </div>

      <button className="btn soil-geode-btn" disabled={!snap.geode} onClick={openGeode}>
        {snap.geode ? t.openGeode : t.noGeode}
      </button>
      {snap.lining && (
        <p className="tissue-note">
          Its lining starts from this nodule: S {snap.lining.saturation.toFixed(2)} (what its size and age say the silica averaged),{' '}
          {snap.lining.temperature.toFixed(0)}°C and {pct(snap.lining.impurity)} iron from this soil.
        </p>
      )}
      <p className="tissue-note">
        Mineral time is compressed like the gem sim: real calcretes and geodes take centuries. Gem mode grows the amethyst
        that lines a geode cavity at lab-synthesis rates.
      </p>
    </div>
  )
}
