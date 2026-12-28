import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import { type GpuLossKind } from './gpuLossRecovery'
import { attachSimulationRecovery, resumeAfterCanvasReplacement } from './simulationRecovery'
import { describeRenderer, type ActiveRenderer } from './createRenderer'
import { describeDepth, type DepthMode } from './depthBuffer'

interface Props {
  onDeviceLost?: (kind: GpuLossKind) => void
  /** Called with the renderer and depth buffer this Canvas really got, and with nulls when it goes away. */
  onActive?: (active: ActiveRenderer | null, depth: DepthMode | null) => void
}

/**
 * Mount inside a `<Canvas>`: wires GPU-loss handlers to the renderer and
 * reports which renderer is live.
 *
 * It deliberately does NOT dispose the renderer. R3F owns any renderer built by
 * a `gl` factory and disposes it (WebGPU device included) when the Canvas
 * unmounts. Disposing it here as well is actively harmful: React StrictMode
 * runs this cleanup on a *live* renderer in dev, and `WebGPURenderer.dispose()`
 * on its WebGL2 backend calls `loseContext()` — the canvas goes blank.
 */
export function RendererLifecycle({ onDeviceLost, onActive }: Props) {
  const gl = useThree((s) => s.gl)

  useEffect(() => {
    const active = describeRenderer(gl)
    const depth = describeDepth(gl)
    console.info(`[Renderer] active: ${active}, depth: ${depth ?? 'plain'}`)
    onActive?.(active, depth)
    return () => onActive?.(null, null)
  }, [gl, onActive])

  useEffect(() => {
    resumeAfterCanvasReplacement()
    const nodeWebGL = describeRenderer(gl) === 'webgl2-nodes'
    const detach = attachSimulationRecovery(gl, {
      onLost: (kind, detail) => {
        console.warn(`[Renderer] GPU ${kind}`, detail ?? '')
        if (kind === 'context-lost' && nodeWebGL) onDeviceLost?.(kind)
      },
      onRestored: (kind) => {
        // WebGL restores in place; a lost WebGPU device needs a fresh Canvas
        if (kind === 'device-lost') onDeviceLost?.(kind)
      },
    }, !nodeWebGL)
    return detach
  }, [gl, onDeviceLost])
  return null
}
