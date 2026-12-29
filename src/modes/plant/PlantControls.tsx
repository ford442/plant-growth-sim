import { useMemo, useState } from 'react'
import { SimControls } from '../../components/SimControls'
import { downloadPlantGLB } from './plantExport'
import { STAGE_LABEL } from './phenologyText'
import { readoutGrowth } from '../../stores/dayWeather'
import { useSimStore } from '../../stores/simStore'
import { architectureStats } from '../../simulation/LSystem'
import { SPECIES_PLANS, isForm } from '../../simulation/architecture/species'
import { MAX_ITERATIONS } from '../../simulation/LSystemMorph'
import { WhyChip } from '../../components/learn/WhyChip'
import { Term } from '../../components/learn/Term'
import { GLOSSARY } from '../../content/glossary'
import { explainPlantNow, plantFactors } from '../../explain/plantNow'
import { HistoryScrubber } from './HistoryScrubber'
import { GrowthExport } from './growth/GrowthExport'
import { SPECIES_PHYSIOLOGY } from '../../simulation/physiology'
import { m } from '../../i18n'

/** Plant mode's simulation panel: Reset replants the bed, Export GLB, and the focused plant's readout. */
export function PlantControls() {
  const reset = useSimStore((s) => s.reset)
  const age = useSimStore((s) => s.age)
  const height = useSimStore((s) => s.height)
  const biomass = useSimStore((s) => s.biomass)
  const growthRate = useSimStore(readoutGrowth)
  const species = useSimStore((s) => s.species)
  const stage = useSimStore((s) => s.lsystemIterations)
  const plan = SPECIES_PLANS[species]
  // a form is written to fit its budget: only an L-system is ever cut short
  const architecture = useMemo(() => (isForm(plan) ? null : architectureStats(plan, stage, MAX_ITERATIONS)), [plan, stage])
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
      data={<GrowthExport />}
      actions={
        <button className="btn" onClick={exportGLB} disabled={exporting} title={m.plantPanel.exportNote}>
          {m.plantPanel.exportGlb}
        </button>
      }
      notes={
        <>
          <div className="muted small export-note">{m.plantPanel.exportNote}</div>
          {exportError && <div className="stat-label">{m.plantPanel.exportFailed(exportError)}</div>}
        </>
      }
    >
      <div className="stats-grid">
        <div className="stat">
          <span className="stat-label">{m.plantPanel.age}</span>
          <span className="stat-value">{m.plantPanel.days(age.toFixed(1))}</span>
        </div>
        <div className="stat">
          <span className="stat-label">{m.plantPanel.height}</span>
          <span className="stat-value">{height.toFixed(2)} m</span>
        </div>
        <div className="stat">
          <span className="stat-label">{m.plantPanel.biomass}</span>
          <span className="stat-value">{biomass.toFixed(2)}</span>
        </div>
        <div className="stat" title={m.plantPanel.growthTitle}>
          <span className="stat-label">{m.plantPanel.growth}</span>
          <span className="stat-value">{m.plantPanel.perDay(growthRate.toFixed(3))}</span>
        </div>
        <PlantLimits />
        {architecture?.simplified && (
          <div className="stat-label" title={m.plantPanel.simplifiedTitle(architecture.iterations, architecture.segments)}>
            {m.plantPanel.simplified}
          </div>
        )}
      </div>
      <WhyChip explain={explainPlantNow} />
      <p className="term-line">
        {m.plantPanel.shape} <Term term={isForm(plan) ? GLOSSARY.metamer : GLOSSARY.lSystem} /> {isForm(plan) ? m.plantPanel.byMetamer : m.plantPanel.rules} · <Term term={GLOSSARY.pipeModel} /> {m.plantPanel.widths}
      </p>
      <HistoryScrubber />
    </SimControls>
  )
}

/**
 * The species' optimum and ceiling, and whatever is holding growth back: live from the sliders
 * under manual weather, judged at the day's noon in a climate (every night is "dark").
 */
function PlantLimits() {
  const species = useSimStore((s) => s.species)
  const phenology = useSimStore((s) => s.phenology)
  const seasons = useSimStore((s) => !s.climate.manual)
  const limiting = useSimStore((s) => plantFactors(s).limiting)
  const rate = useSimStore((s) => Math.round(plantFactors(s).rate * 100))
  const p = SPECIES_PHYSIOLOGY[species]
  return (
    <>
      <div className="stat">
        <span className="stat-label">
          <Term term={GLOSSARY.cardinalTemperatures}>{m.plantPanel.optimum}</Term>
        </span>
        <span className="stat-value">
          {m.plantPanel.optimumValue(p.tOpt, p.heightMax)}
        </span>
      </div>
      <div className="stat" data-lesson="limiting" title={m.plantPanel.limitingTitle}>
        <span className="stat-label">
          <Term term={GLOSSARY.limitingFactor}>{m.plantPanel.limiting}</Term>
        </span>
        <span className="stat-value">
          {m.plantPanel.limit[limiting]} · {rate} %
        </span>
      </div>
      {seasons && (
        <div className="stat" title={m.plantPanel.stageTitle}>
          <span className="stat-label">{m.plantPanel.stage}</span>
          <span className="stat-value">{STAGE_LABEL[phenology.stage]}</span>
        </div>
      )}
    </>
  )
}
