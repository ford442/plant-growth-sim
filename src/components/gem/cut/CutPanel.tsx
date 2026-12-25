import { useEffect, useState } from 'react'
import { GEMSTONE_PRESETS } from '../../../simulation/GemstonePresets'
import { CUT_DESIGNS, CUT_IDS, CUT_PARAM_RANGES, type CutParams } from '../../../simulation/lapidary/cuts'
import type { CutOrientation, OrientationPlan } from '../../../simulation/lapidary/fit'
import type { ClarityGrade } from '../../../simulation/lapidary/grade'
import { useGemStore } from '../../../stores/gemStore'
import { useLapidaryStore, type CutStone } from '../../../stores/lapidaryStore'
import { downloadCutGLB } from './cutExport'

/** How long a slider has to rest before the light is traced again. */
const MEASURE_AFTER_MS = 120

const PARAM_LABEL: Record<keyof CutParams, string> = {
  crownAngle: 'Crown angle',
  pavilionAngle: 'Pavilion angle',
  table: 'Table',
  girdle: 'Girdle',
  star: 'Star facets',
  lowerHalf: 'Lower halves',
}
const isAngle = (key: keyof CutParams) => key === 'crownAngle' || key === 'pavilionAngle'

const TURNS: { key: keyof CutOrientation; label: string; max: number; hint: string }[] = [
  { key: 'tilt', label: 'Tilt from the c-axis', max: 90, hint: '0° looks straight down c through the table; 90° has c lying in the table.' },
  { key: 'azimuth', label: 'Lean direction', max: 360, hint: 'Which side of the crystal the table leans to.' },
  { key: 'spin', label: 'Turn of the outline', max: 360, hint: 'Turns the stone about the axis of its own table.' },
]

const PLAN_LABEL: Record<OrientationPlan, string> = {
  'c-perpendicular': 'table square to the c-axis',
  'c-parallel': 'c-axis in the table',
  longest: 'outline along the longest line of the rough',
}

const CLARITY_NOTE: Record<ClarityGrade, string> = {
  IF: 'internally flawless',
  VVS: 'very, very slightly included',
  VS: 'very slightly included',
  SI: 'slightly included',
  I1: 'included',
  I2: 'heavily included',
  I3: 'clouded by inclusions',
}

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
      <h3>Lapidary</h3>
      <div className="cut-picker" role="group" aria-label="Cut">
        {CUT_IDS.map((id) => (
          <button key={id} type="button" className={`btn ${id === cut ? 'primary' : ''}`} aria-pressed={id === cut} onClick={() => setCut(id)}>
            {CUT_DESIGNS[id].name}
          </button>
        ))}
      </div>
      <p className="gem-blurb">{design.blurb}</p>

      <div className="btn-row" role="group" aria-label="Show">
        <button type="button" className={`btn ${finished ? '' : 'primary'}`} aria-pressed={!finished} onClick={() => setView({ finished: false })}>
          In the rough
        </button>
        <button type="button" className={`btn ${finished ? 'primary' : ''}`} aria-pressed={finished} onClick={() => setView({ finished: true })}>
          Finished stone
        </button>
      </div>
      <label className="toggle">
        <input type="checkbox" checked={turntable} onChange={(e) => setView({ turntable: e.target.checked })} />
        Turntable with a moving lamp
      </label>

      {stone && <GradingCard stone={stone} />}

      <div className="status-bar">
        <div className="status-label">Orientation in the crystal</div>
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
          Best orientation
        </button>
        <p className="muted small">
          {plan ? `Chosen for yield × colour: ${PLAN_LABEL[plan]}.` : 'Set by hand.'}
        </p>
      </div>

      <div className="status-bar">
        <div className="status-label">Proportions</div>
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
          Standard proportions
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
    <div className="grading-card" data-testid="grading-card">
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
        <span>Yield from the rough</span>
        <b data-testid="cut-yield">{pct(fit.yield, 1)}</b>
        <span>Table to c-axis</span>
        <b>{fit.tableToC.toFixed(0)}°</b>
      </div>

      <Row label="Clarity" grade={clarity.grade}>
        {CLARITY_NOTE[clarity.grade]}
        {worst && clarity.trapped > 0.02
          ? `; ${pct(clarity.trapped)} of it grew fast enough to trap inclusions, most of that in the zone laid down from day ${worst.age.toFixed(0)} at S ${worst.saturation.toFixed(2)}`
          : '; it all grew slowly enough to stay clean'}
      </Row>
      <Row label="Colour" grade={colour.grade}>
        saturation {pct(colour.saturation)}, tone {pct(colour.tone)}, through the table
      </Row>
      {CUT_DESIGNS[cut].style === 'cabochon' ? (
        <Row label="Star" grade={grade.star > 0.7 ? 'Strong' : grade.star > 0.3 ? 'Weak' : grade.star > 0 ? 'Faint' : 'None'}>
          {def.look.inclusions.kind !== 'silk'
            ? `${def.name.toLowerCase()} has no silk to make one`
            : grade.star > 0
              ? 'silk along three directions of the basal plane'
              : 'the c-axis has to stand up through the dome'}
        </Row>
      ) : (
        <Row label="Cut" grade={quality?.grade ?? '…'}>
          {quality ? `${pct(quality.ratio)} of what the standard proportions return` : 'tracing the light'}
        </Row>
      )}
      {quality?.light && (
        <div className="kv-grid cut-light">
          <span>Brightness</span>
          <b>{pct(quality.light.brightness)}</b>
          <span>Fire</span>
          <b>{quality.light.fire.toFixed(2)}°</b>
          <span>Leaks out below</span>
          <b>{pct(quality.light.leakage)}</b>
        </div>
      )}

      <button type="button" className="btn cut-wide" onClick={save} title="The finished stone, true size, with standard glTF glass optics">
        ⭳ Export GLB
      </button>
      {error && <div className="stat-label">Export failed: {error}</div>}
      <p className="muted small">Grades use a laboratory's words but this simulator's own thresholds.</p>
    </div>
  )
}
