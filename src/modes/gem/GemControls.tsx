import { useMemo } from 'react'
import { WhyChip } from '../../components/learn/WhyChip'
import { explainGemNow } from '../../explain/gemNow'
import { SimControls } from '../../components/SimControls'
import { useGemStore } from '../../stores/gemStore'
import { GEMSTONE_PRESETS } from '../../simulation/GemstonePresets'
import { specimenMetrics } from '../../simulation/CrystalGrowth'
import { gm } from '../../i18n/gem'

/** Gem mode's simulation panel: Reset replays the stone from its nucleus; the readout is the crystal's. */
export function GemControls() {
  const reset = useGemStore((s) => s.reset)
  return (
    <SimControls onReset={reset}>
      <CrystalStats />
      <WhyChip explain={explainGemNow} />
    </SimControls>
  )
}

function CrystalStats() {
  const gemstone = useGemStore((s) => s.gemstone)
  const crystal = useGemStore((s) => s.crystal)
  const def = GEMSTONE_PRESETS[gemstone]
  const m = useMemo(() => specimenMetrics(def, crystal.h), [def, crystal.h])
  const rate = crystal.radialRate
  return (
    <div className="stats-grid">
      <div className="stat">
        <span className="stat-label">{gm.stats.age}</span>
        <span className="stat-value">{crystal.age.toFixed(1)} d</span>
      </div>
      <div className="stat">
        <span className="stat-label">{gm.stats.size}</span>
        <span className="stat-value">
          {m.length.toFixed(1)} × {m.width.toFixed(1)} mm
        </span>
      </div>
      <div className="stat">
        <span className="stat-label">{gm.stats.mass}</span>
        <span className="stat-value">{m.carats < 10 ? m.carats.toFixed(2) : m.carats.toFixed(1)} ct</span>
      </div>
      <div className="stat">
        <span className="stat-label">{gm.stats.growth}</span>
        <span className="stat-value">
          {rate >= 0 ? '+' : ''}
          {(rate * 1000).toFixed(0)} µm/d
        </span>
      </div>
      <div className="stat">
        <span className="stat-label">{gm.stats.crystals}</span>
        <span className="stat-value">{crystal.nuclei.length}</span>
      </div>
      <div className="stat">
        <span className="stat-label">{gm.stats.zones}</span>
        <span className="stat-value">{crystal.zones.length}</span>
      </div>
    </div>
  )
}
