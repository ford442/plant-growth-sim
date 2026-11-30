import { resetClockBaseline } from '../stores/clockDriver'
import { useTimeStore } from '../stores/timeStore'
import { attachGpuLossHandlers, type GpuLossCallbacks } from './gpuLossRecovery'

/** Suspend the shared clock for an in-place WebGL context restoration. */
export function attachSimulationRecovery(renderer: unknown, callbacks: GpuLossCallbacks): () => void {
  let contextLost = false
  const restore = () => {
    if (!contextLost) return
    contextLost = false
    resetClockBaseline()
    useTimeStore.getState().restoreContext()
  }
  const detach = attachGpuLossHandlers(renderer, {
    onLost: (kind, detail) => {
      if (kind === 'context-lost' && !contextLost) {
        contextLost = true
        resetClockBaseline()
        useTimeStore.getState().loseContext()
      }
      callbacks.onLost(kind, detail)
    },
    onRestored: (kind) => {
      if (kind === 'context-lost') restore()
      callbacks.onRestored(kind)
    },
  })
  return () => {
    detach()
    restore()
  }
}
