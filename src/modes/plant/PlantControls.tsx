import { useMemo, useState } from 'react'
import { SimControls } from '../../components/SimControls'
import { downloadPlantGLB } from '../../components/plantExport'
import { useSimStore } from '../../stores/simStore'
import { SPECIES_LSYSTEMS, architectureStats } from '../../simulation/LSystem'
import { MAX_ITERATIONS } from '../../simulation/LSystemMorph'
import { HistoryScrubber } from './HistoryScrubber'
import { SPECIES_PHYSIOLOGY, growthFactors, type LimitingFactor } from '../../simulation/physiology'

/** What the GLB is, said next to the button: it is the focused plant's current pose, not the animated view. */
const EXPORT_NOTE = "GLB: the focused plant's current pose. Static; wind sway is a viewer effect and is not in the file."

/** Plant mode's simulation panel: Reset replants the bed, Export GLB, and the focused plant's readout. */
export function PlantControls() {
  const reset = useSimStore((s) => s.reset)
  const age = useSimStore((s) => s.age)
  const height = useSimStore((s) => s.height)
  const biomass = useSimStore((s) => s.biomass)
  const growthRate = useSimStore((s) => s.growthRate)
  const species = useSimStore((s) => s.species)
  const stage = useSimStore((s) => s.lsystemIterations)
  const architecture = useMemo(
    () => architectureStats(SPECIES_LSYSTEMS[species], stage, MAX_ITERATIONS),
    [species, stage],
  )
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  const exportGLB = async () => {
    setExporting(true)
    setExportError(null)
    try {
      await downloadPlantGLB(`plant-${species}-day${Math.floor(age)}.glb`)
    } catch (e) {
      setExportError(e instanceof Error ? e.message : String(e))
    } finally {
      setExporting(false)
    }
  }

  return (
    <SimControls
      onReset={reset}
      actions={
        <button className="btn" onClick={exportGLB} disabled={exporting} title={EXPORT_NOTE}>
          ⭳ Export GLB
        </button>
      }
      notes={
        <>
          <div className="muted small export-note">{EXPORT_NOTE}</div>
          {exportError && <div className="stat-label">Export failed: {exportError}</div>}
        </>
      }
    >
      <div className="stats-grid">
        <div className="stat">
          <span className="stat-label">Age</span>
          <span className="stat-value">{age.toFixed(1)} d</span>
        </div>
        <div className="stat">
          <span className="stat-label">Height</span>
          <span className="stat-value">{height.toFixed(2)} m</span>
        </div>
        <div className="stat">
          <span className="stat-label">Biomass</span>
          <span className="stat-value">{biomass.toFixed(2)}</span>
        </div>
        <div className="stat">
          <span className="stat-label">Growth</span>
          <span className="stat-value">{growthRate.toFixed(3)}</span>
        </div>
        <PlantLimits />
        {architecture.simplified && (
          <div className="stat-label" title={`Drawn at iteration ${architecture.iterations} (${architecture.segments} segments) to stay interactive`}>
            Architecture simplified
          </div>
        )}
      </div>
      <HistoryScrubber />
    </SimControls>
  )
}

const LIMIT_LABEL: Record<LimitingFactor, string> = {
  cold: 'cold',
  heat: 'heat',
  dark: 'dark',
  drought: 'drought',
  wind: 'wind',
  nutrient: 'nutrients',
  none: 'none',
}

/** The species' optimum and ceiling, and whatever is holding growth back right now (live from the weather sliders). */
function PlantLimits() {
  const species = useSimStore((s) => s.species)
  const weather = useSimStore((s) => s.weather)
  const water = useSimStore((s) => s.waterStatus)
  const nutrient = useSimStore((s) => s.nutrientStatus)
  const p = SPECIES_PHYSIOLOGY[species]
  const f = growthFactors(species, weather, water, nutrient)
  return (
    <>
      <div className="stat">
        <span className="stat-label">Optimum</span>
        <span className="stat-value">
          {p.tOpt} °C · max {p.heightMax} m
        </span>
      </div>
      <div className="stat" title="The weakest of temperature, light, water, wind and nutrition; 'none' when all are above 90 %">
        <span className="stat-label">Limiting</span>
        <span className="stat-value">
          {LIMIT_LABEL[f.limiting]} · {(f.rate * 100).toFixed(0)} %
        </span>
      </div>
    </>
  )
}
