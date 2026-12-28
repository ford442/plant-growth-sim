/**
 * The half of the frame bench that runs *inside* the app's own page (`frames.ts` imports it there,
 * so these are the app's stores and its renderer, not copies).
 */
import type * as THREE from 'three'
import { _roots } from '@react-three/fiber'
import { renderFrame } from '../src/rendering/post/frameRenderer'
import type { QualityTier } from '../src/rendering/quality'
import { useGemStore } from '../src/stores/gemStore'
import { useModeStore, type SimMode } from '../src/stores/modeStore'
import { useQualityStore } from '../src/stores/qualityStore'
import { useSimStore } from '../src/stores/simStore'

export interface FrameCost {
  /** GPU time of a frame, ms: a timer query. Null where the browser has none. */
  gpu: number | null
  /** From the first call to the GPU's last pixel, ms: JS, driver and GPU together. */
  total: number
  calls: number
  triangles: number
}

const root = () => {
  const store = _roots.get(document.querySelector<HTMLCanvasElement>('.viewport canvas')!)!.store
  return store.getState()
}

const context = () => root().gl.getContext() as WebGL2RenderingContext

export function machine(): { gpu: string; size: string; timer: boolean } {
  const gl = context()
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    gpu: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
    size: `${root().size.width} × ${root().size.height}`,
    timer: gl.getExtension('EXT_disjoint_timer_query_webgl2') !== null,
  }
}

export const buffer = () => `${context().drawingBufferWidth} × ${context().drawingBufferHeight}`

export function show(mode: SimMode, scale: string, tier: QualityTier): void {
  useQualityStore.setState({ quality: tier, auto: false })
  useModeStore.getState().setMode(mode)
  useModeStore.getState().setScale(mode, scale)
}

/** A full bed: the six plants as they have grown, copied over it with seeds of their own. */
export function fillGarden(plants: number): void {
  const { plot } = useSimStore.getState()
  const side = Math.ceil(Math.sqrt(plants))
  const extra = Array.from({ length: plants - plot.length }, (_, i) => {
    const from = plot[i % plot.length]!
    const at = i + plot.length
    const place = (n: number) => ((n + 0.5) / side - 0.5) * 11
    return { ...from, id: `bench${i}`, seed: from.seed + 7919 * (i + 1), x: place(at % side), z: place(Math.floor(at / side)) }
  })
  useSimStore.setState({ plot: [...plot, ...extra] })
}

export const setGem = (id: Parameters<ReturnType<typeof useGemStore.getState>['setGemstone']>[0]) => useGemStore.getState().setGemstone(id)

/** The slice view's store is in the parasite chunk: only once that mode is open. */
export const stressCysts = async (stress: number) => (await import('../src/stores/sliceViewStore')).useSliceViewStore.setState({ stress })

const median = (values: number[]) => values.sort((a, b) => a - b)[values.length >> 1]!
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve))

/** Draw the view as it stands, over and over for `budget` ms, and take the medians. */
export async function measure(budget: number): Promise<FrameCost> {
  const { gl, scene, camera } = root()
  const c = context()
  const timer = c.getExtension('EXT_disjoint_timer_query_webgl2') as { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null
  const pixel = new Uint8Array(4)
  const draw = () => renderFrame(gl as THREE.WebGLRenderer, scene, camera)
  const finish = () => c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, pixel)

  for (let i = 0; i < 3; i++) draw() // programs compiled, buffers uploaded, clocks up
  finish()

  const totals: number[] = []
  const queries: WebGLQuery[] = []
  const start = performance.now()
  while (totals.length < 5 || performance.now() - start < budget) {
    // the two are taken from different frames: a query does not like being waited on
    const t = performance.now()
    draw()
    finish()
    totals.push(performance.now() - t)
    if (timer) {
      const query = c.createQuery()!
      c.beginQuery(timer.TIME_ELAPSED_EXT, query)
      draw()
      c.endQuery(timer.TIME_ELAPSED_EXT)
      queries.push(query)
    }
    if (totals.length % 8 === 0) await nextFrame()
  }
  const { calls, triangles } = gl.info.render

  const times: number[] = []
  for (const query of queries) {
    for (let wait = 0; wait < 120 && !c.getQueryParameter(query, c.QUERY_RESULT_AVAILABLE); wait++) await nextFrame()
    if (c.getQueryParameter(query, c.QUERY_RESULT_AVAILABLE)) times.push(Number(c.getQueryParameter(query, c.QUERY_RESULT)) / 1e6)
    c.deleteQuery(query)
  }
  const usable = timer && times.length > 0 && !c.getParameter(timer.GPU_DISJOINT_EXT)
  return { gpu: usable ? median(times) : null, total: median(totals), calls, triangles }
}
