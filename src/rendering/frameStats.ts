/**
 * What the canvas last drew, written by `<CanvasProbe />` and polled by the `?debug=1` panel
 * and the test hook. A plain object, not a store: reading it must never cause a frame.
 */
export const frameStats = {
  /** Frames rendered since the page loaded. */
  frames: 0,
  /** Wall time between the last two frames, ms. */
  frameMs: 0,
  drawCalls: 0,
  triangles: 0,
}

/** `renderer.info.render` of either renderer: the node one counts draws as `drawCalls`, the classic one as `calls`. */
export interface RenderInfo {
  calls: number
  drawCalls?: number
  triangles: number
}

/** What can be asked of the canvas between its frames. */
export interface CanvasState {
  /** The loop is on demand and owes no frame. */
  idle: () => boolean
  /** Name of the environment map that lights the scene: `sky` when it is the simulated one (`skyEnvironment.ts`). */
  environment: () => string | null
}

let canvas: CanvasState | null = null

/** `<CanvasProbe />` says how to read its canvas; returns the unregister (as `setCapture`). */
export function setCanvasState(next: CanvasState): () => void {
  canvas = next
  return () => {
    if (canvas === next) canvas = null
  }
}

/** False before there is a canvas. */
export const renderIdle = (): boolean => canvas?.idle() ?? false
export const environmentName = (): string | null => canvas?.environment() ?? null

export function recordFrame(info: RenderInfo, dtSeconds: number): void {
  frameStats.frames++
  frameStats.frameMs = dtSeconds * 1000
  frameStats.drawCalls = info.drawCalls ?? info.calls
  frameStats.triangles = info.triangles
}
