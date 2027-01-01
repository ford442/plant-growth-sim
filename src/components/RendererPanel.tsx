import type { ActiveRenderer, RendererBackend } from '../rendering'
import { useModeStore } from '../stores/modeStore'
import { useQualityStore } from '../stores/qualityStore'
import { useRendererStore } from '../stores/rendererStore'
import { useSimStatusStore, type SimStatus } from '../stores/simStatusStore'
import { m } from '../i18n'

/** What is drawing — the renderer only; whether the leaf shader chunk loaded is a separate matter. */
function statusLine(active: ActiveRenderer | null, preference: RendererBackend): string {
  if (active === null) return m.renderer.starting
  if (active === 'webgpu') return m.renderer.device
  if (active === 'webgl2-nodes') return m.renderer.nodes
  return preference === 'webgpu' ? m.renderer.fellBack : m.renderer.classic
}

/** Where the plants are simulated, and what steps their soil. */
function simLine({ where, soil, shared, note }: SimStatus): string {
  if (where === 'starting') return m.renderer.simStarting
  if (where === 'worker') return m.renderer.simWorker(shared, soil)
  return m.renderer.simPage(soil, note)
}

/**
 * Opt-in switch for the experimental WebGPU/TSL renderer (plant and gem modes —
 * parasite is not node-ready yet, see `NODE_READY_MODES`). Switching
 * remounts the Canvas; simulation state lives in the stores and is untouched.
 */
export function RendererPanel() {
  const preference = useRendererStore((s) => s.preference)
  const active = useRendererStore((s) => s.active)
  const setPreference = useRendererStore((s) => s.setPreference)
  const mode = useModeStore((s) => s.mode)
  const sim = useSimStatusStore()
  const ultra = useQualityStore((s) => s.ultra)
  const setUltra = useQualityStore((s) => s.setUltra)

  return (
    <div className="panel renderer-panel">
      <h3>
        {m.renderer.heading} <span className="muted">{m.renderer.experimental}</span>
      </h3>
      <div className="btn-row" role="group" aria-label={m.renderer.heading}>
        <button
          type="button"
          className={`btn ${preference === 'webgl' ? 'primary' : ''}`}
          aria-pressed={preference === 'webgl'}
          onClick={() => setPreference('webgl')}
        >
          {m.renderer.webgl}
        </button>
        <button
          type="button"
          className={`btn ${preference === 'webgpu' ? 'primary' : ''}`}
          aria-pressed={preference === 'webgpu'}
          onClick={() => setPreference('webgpu')}
        >
          {m.renderer.webgpu}
        </button>
      </div>
      <p className="small muted" data-testid="renderer-status" data-active={active ?? ''}>
        {statusLine(active, preference)}
      </p>
      <label className="soil-toggle">
        <input type="checkbox" checked={ultra} onChange={(e) => setUltra(e.target.checked)} />
        {m.renderer.ultra}
      </label>
      <p className="small muted" data-testid="sim-status" data-where={sim.where} data-soil={sim.soil}>
        {simLine(sim)}
      </p>
      <p className="small muted">
        {mode === 'gem' ? m.renderer.gemNote : m.renderer.leafNote}
      </p>
    </div>
  )
}
