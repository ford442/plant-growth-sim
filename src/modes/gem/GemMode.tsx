/**
 * Gem mode's per-mode components. The one dynamic-import target of `./index.ts`, so everything
 * only the gem mode needs (the crystal and lattice viewers, the geology and info panels) lives
 * in its chunk, not in the plant-only first load.
 */
import { LessonsPanel } from '../../components/learn/LessonsPanel'
import { StatusAnnouncer } from '../../components/learn/StatusAnnouncer'
import { announceGem } from '../../explain/gemNow'
import { CrystalViewer } from '../../components/CrystalViewer'
import { CutPanel } from '../../components/gem/cut/CutPanel'
import { GemInfoPanel } from '../../components/GemInfoPanel'
import { GeologyPanel } from '../../components/GeologyPanel'
import { RendererPanel } from '../../components/RendererPanel'
import { GEMSTONE_PRESETS } from '../../simulation/GemstonePresets'
import type { GemViewScale } from '../../simulation/scales'
import { useGemStore } from '../../stores/gemStore'
import { useLapidaryStore } from '../../stores/lapidaryStore'
import { useGemViewStore } from '../../stores/gemViewStore'
import { useTimeStore } from '../../stores/timeStore'
import { KeyLights } from '../shared/KeyLights'
import type { ScaleProps } from '../types'
import { GemControls } from './GemControls'
import { GEM_LESSON_LIST } from './lessons'
import './runtime'
import { m } from '../../i18n'
import { gm } from '../../i18n/gem'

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
      <LessonsPanel lessons={GEM_LESSON_LIST} />
      {scale === 'cut' && <CutPanel />}
      <GeologyPanel />
      <GemInfoPanel scale={scale} options={options} onOptions={setOptions} />
      <RendererPanel />
    </>
  )
}

const STATUS_HUD: Record<string, string> = gm.hud.status

/** The grades in short, over the view, so they can be watched while a slider further down moves. */
function StoneHud() {
  const stone = useLapidaryStore((s) => s.stone)
  const cutGrade = useLapidaryStore((s) => s.quality?.grade)
  if (!stone) return null
  const { grade, fit } = stone
  return (
    <>
      <div className="hud-item">
        <span className="label">{gm.hud.yield}</span>
        <span className="value">{(fit.yield * 100).toFixed(1)}%</span>
      </div>
      <div className="hud-item">
        <span className="label">{gm.hud.grades}</span>
        <span className="value">
          {grade.clarity.grade} · {grade.colour.grade} · {cutGrade === undefined ? '…' : (cutGrade ?? gm.hud.domed)}
        </span>
      </div>
    </>
  )
}

export function ViewportOverlay({ scale }: ScaleProps<GemViewScale>) {
  const gemstone = useGemStore((s) => s.gemstone)
  const crystalStatus = useGemStore((s) => s.crystal.status)
  const isPlaying = useTimeStore((s) => s.isPlaying)
  return (
    <>
      <StatusAnnouncer read={announceGem} />
      <div className="hud">
        <div className="hud-item">
          <span className="label">{gm.hud.gemstone}</span>
          <span className="value">{GEMSTONE_PRESETS[gemstone].name}</span>
        </div>
        <div className="hud-item hud-view">
          <span className="label">{gm.hud.view}</span>
          <span className="value">{m.views.gem[scale].label.toLowerCase()}</span>
        </div>
        {scale === 'cut' && <StoneHud />}
        <div className="hud-item">
          <span className="label">{gm.hud.sim}</span>
          <span className={`value ${isPlaying ? 'playing' : ''}`}>{!isPlaying ? gm.hud.paused : STATUS_HUD[crystalStatus]}</span>
        </div>
      </div>
    </>
  )
}
