/**
 * Gem mode's per-mode components. The one dynamic-import target of `./index.ts`, so everything
 * only the gem mode needs (the crystal and lattice viewers, the geology and info panels) lives
 * in its chunk, not in the plant-only first load.
 */
import { CrystalViewer } from '../../components/CrystalViewer'
import { GemInfoPanel } from '../../components/GemInfoPanel'
import { GeologyPanel } from '../../components/GeologyPanel'
import { RendererPanel } from '../../components/RendererPanel'
import { GEMSTONE_PRESETS } from '../../simulation/GemstonePresets'
import type { GemViewScale } from '../../simulation/scales'
import { useGemStore } from '../../stores/gemStore'
import { useGemViewStore } from '../../stores/gemViewStore'
import { useTimeStore } from '../../stores/timeStore'
import { KeyLights } from '../shared/KeyLights'
import type { ScaleProps } from '../types'
import { GemControls } from './GemControls'

export { GemstoneSelector as Selector } from '../../components/GemstoneSelector'

export function Scene({ scale }: ScaleProps<GemViewScale>) {
  const options = useGemViewStore((s) => s.options)
  return (
    <>
      {/* no ground to shadow, and the gem meshes were never set up for shadow casting */}
      <KeyLights castShadow={false} hemisphere={['#b8c8ff', '#2a2433', 0.4]} />
      <CrystalViewer scale={scale} options={options} />
    </>
  )
}

export function Sidebar({ scale }: ScaleProps<GemViewScale>) {
  const options = useGemViewStore((s) => s.options)
  const setOptions = useGemViewStore((s) => s.setOptions)
  return (
    <>
      <GemControls />
      <GeologyPanel />
      <GemInfoPanel scale={scale} options={options} onOptions={setOptions} />
      <RendererPanel />
    </>
  )
}

const STATUS_HUD: Record<string, string> = {
  growing: 'GROWING',
  mature: 'MATURE',
  equilibrium: 'SATURATED',
  unstable: 'UNSTABLE',
  dissolving: 'DISSOLVING',
  resorbing: 'RESORBING',
}

export function ViewportOverlay({ scale }: ScaleProps<GemViewScale>) {
  const gemstone = useGemStore((s) => s.gemstone)
  const crystalStatus = useGemStore((s) => s.crystal.status)
  const isPlaying = useTimeStore((s) => s.isPlaying)
  return (
    <div className="hud">
      <div className="hud-item">
        <span className="label">Gemstone</span>
        <span className="value">{GEMSTONE_PRESETS[gemstone].name}</span>
      </div>
      <div className="hud-item">
        <span className="label">View</span>
        <span className="value">{scale}</span>
      </div>
      <div className="hud-item">
        <span className="label">Sim</span>
        <span className={`value ${isPlaying ? 'playing' : ''}`}>{!isPlaying ? 'PAUSED' : STATUS_HUD[crystalStatus]}</span>
      </div>
    </div>
  )
}
