import { useEffect, useState } from 'react'
import { GEMSTONE_PRESETS } from '../../../simulation/GemstonePresets'
import { CUT_DESIGNS, CUT_IDS, CUT_PARAM_RANGES, type CutParams } from '../../../simulation/lapidary/cuts'
import type { CutOrientation, OrientationPlan } from '../../../simulation/lapidary/fit'
import type { ClarityGrade } from '../../../simulation/lapidary/grade'
import { useGemStore } from '../../../stores/gemStore'
import { useLapidaryStore, type CutStone } from '../../../stores/lapidaryStore'
import { downloadCutGLB } from './cutExport'
import { gm } from '../../../i18n/gem'

/** How long a slider has to rest before the light is traced again. */
const MEASURE_AFTER_MS = 120

const PARAM_LABEL: Record<keyof CutParams, string> = gm.cut.param
const isAngle = (key: keyof CutParams) => key === 'crownAngle' || key === 'pavilionAngle'

const TURNS: { key: keyof CutOrientation; label: string; max: number; hint: string }[] = [
  { key: 'tilt', max: 90, ...gm.cut.turns.tilt },
  { key: 'azimuth', max: 360, ...gm.cut.turns.azimuth },
  { key: 'spin', max: 360, ...gm.cut.turns.spin },
]

const PLAN_LABEL: Record<OrientationPlan, string> = gm.cut.plan

const CLARITY_NOTE: Record<ClarityGrade, string> = gm.cut.clarityNote

const pct = (v: number, digits = 0) => `${(v * 100).toFixed(digits)}%`

/** The lapidary bench's controls: the design, its proportions, which way round it lies, and what that grades as. */
export function CutPanel() {
  const { cut, params, orientation, plan, stone, quality, finished, turntable } = useLapidaryStore()
  const { setCut, setParams, setOrientation, orientBest, measure, setView } = useLapidaryStore.getState()
  const design = CUT_DESIGNS[cut]

  const pending = stone !== null && quality === null
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(measure, MEASURE_AFTER_MS)
    return () => clearTimeout(timer)
  }, [pending, params, measure])

  return (
    <div className="panel cut-panel">
      <h3>{gm.cut.heading}</h3>
      <div className="cut-picker" role="group" aria-label={gm.cut.picker}>
        {CUT_IDS.map((id) => (
          <button key={id} type="button" className={`btn ${id === cut ? 'primary' : ''}`} aria-pressed={id === cut} onClick={() => setCut(id)}>
            {CUT_DESIGNS[id].name}
          </button>
        ))}
      </div>
      <p className="gem-blurb">{design.blurb}</p>

      <div className="btn-row" role="group" aria-label={gm.cut.show}>
        <button type="button" className={`btn ${finished ? '' : 'primary'}`} aria-pressed={!finished} onClick={() => setView({ finished: false })}>
          {gm.cut.inRough}
        </button>
        <button type="button" className={`btn ${finished ? 'primary' : ''}`} aria-pressed={finished} onClick={() => setView({ finished: true })}>
          {gm.cut.finished}
        </button>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={turntable} onChange={(e) => setView({ turntable: e.target.checked })} />
        {gm.cut.turntable}
      </label>

      {stone && <GradingCard stone={stone} />}

      <div className="status-bar">
        <div className="status-label">{gm.cut.orientation}</div>
        {TURNS.map(({ key, label, max, hint }) => (
          <div className="control" key={key}>
            <label title={hint}>
              {label}
              <span className="val">{orientation[key].toFixed(0)}°</span>
            </label>
            <input type="range" aria-label={label} min={0} max={max} step={1} value={orientation[key]} onChange={(e) => setOrientation({ [key]: +e.target.value })} />
          </div>
        ))}
        <button type="button" className="btn cut-wide" onClick={orientBest}>
          {gm.cut.best}
        </button>
        <p className="muted small">
          {plan ? gm.cut.chosen(PLAN_LABEL[plan]) : gm.cut.byHand}
        </p>
      </div>

      <div className="status-bar">
        <div className="status-label">{gm.cut.proportions}</div>
        {design.controls.map((key) => {
          const { min, max, step } = CUT_PARAM_RANGES[key]
          return (
            <div className="control" key={key}>
              <label>
                {PARAM_LABEL[key]}
                <span className="val">{isAngle(key) ? `${params[key].toFixed(2).replace(/0$/, '')}°` : pct(params[key], step < 0.01 ? 1 : 0)}</span>
              </label>
              <input type="range" aria-label={PARAM_LABEL[key]} min={min} max={max} step={step} value={params[key]} onChange={(e) => setParams({ [key]: +e.target.value })} />
            </div>
          )
        })}
        <button type="button" className="btn cut-wide" disabled={params === design.defaults} onClick={() => setParams(design.defaults)}>
          {gm.cut.standard}
        </button>
      </div>

    </div>
  )
}

function Row({ label, grade, children }: { label: string; grade: string; children: React.ReactNode }) {
  return (
    <div className="grade-row">
      <span className="grade-label">{label}</span>
      <b className="grade-word">{grade}</b>
      <span className="grade-why">{children}</span>
    </div>
  )
}

function GradingCard({ stone }: { stone: CutStone }) {
  const quality = useLapidaryStore((s) => s.quality)
  const zones = useGemStore((s) => s.crystal.zones)
  const [error, setError] = useState<string | null>(null)
  const { grade, fit, cut } = stone
  const { clarity, colour } = grade
  const def = GEMSTONE_PRESETS[stone.gemstone]
  const worst = clarity.worstZone && zones[clarity.worstZone.index]

  const save = async () => {
    setError(null)
    try {
      await downloadCutGLB(stone)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div
      className="grading-card"
      data-testid="grading-card"
      // whether the light has been traced for the stone shown, and at which pavilion (the browser tests wait on these)
      data-measured={quality !== null}
      data-pavilion={stone.params.pavilionAngle}
    >
      <div className="grading-title">
        <span className="swatch" style={{ background: colour.faceUp }} />
        <span>
          {grade.carats < 0.095 ? grade.carats.toFixed(3) : grade.carats.toFixed(2)} ct {def.name.toLowerCase()}
          <small>
            {CUT_DESIGNS[cut].name} · {grade.length.toFixed(1)} × {grade.width.toFixed(1)} × {grade.depth.toFixed(1)} mm
          </small>
        </span>
      </div>

      <div className="kv-grid">
        <span>{gm.cut.yield}</span>
        <b data-testid="cut-yield">{pct(fit.yield, 1)}</b>
        <span>{gm.cut.tableToC}</span>
        <b>{fit.tableToC.toFixed(0)}°</b>
      </div>

      <Row label={gm.cut.clarity} grade={clarity.grade}>
        {CLARITY_NOTE[clarity.grade]}
        {worst && clarity.trapped > 0.02
          ? gm.cut.trapped(pct(clarity.trapped), worst.age.toFixed(0), worst.saturation.toFixed(2))
          : gm.cut.clean}
      </Row>
      <Row label={gm.cut.colour} grade={colour.grade}>
        {gm.cut.colourWhy(pct(colour.saturation), pct(colour.tone))}
      </Row>
      {CUT_DESIGNS[cut].style === 'cabochon' ? (
        <Row label={gm.cut.star} grade={gm.cut.starGrade[grade.star > 0.7 ? 'strong' : grade.star > 0.3 ? 'weak' : grade.star > 0 ? 'faint' : 'none']}>
          {def.look.inclusions.kind !== 'silk'
            ? gm.cut.noSilk(def.name.toLowerCase())
            : grade.star > 0
              ? gm.cut.silk
              : gm.cut.domeNeeded}
        </Row>
      ) : (
        <Row label={gm.cut.cutGrade} grade={quality?.grade ?? '…'}>
          {quality ? gm.cut.ratio(pct(quality.ratio)) : gm.cut.tracing}
        </Row>
      )}
      {quality?.light && (
        <div className="kv-grid cut-light">
          <span>{gm.cut.brightness}</span>
          <b>{pct(quality.light.brightness)}</b>
          <span>{gm.cut.fire}</span>
          <b>{quality.light.fire.toFixed(2)}°</b>
          <span>{gm.cut.leaks}</span>
          <b>{pct(quality.light.leakage)}</b>
        </div>
      )}

      <button type="button" className="btn cut-wide" onClick={save} title={gm.cut.exportTitle}>
        {gm.cut.exportGlb}
      </button>
      {error && <div className="stat-label">{gm.cut.exportFailed(error)}</div>}
      <p className="muted small">{gm.cut.thresholds}</p>
    </div>
  )
}
