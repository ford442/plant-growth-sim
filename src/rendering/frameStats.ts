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

export function recordFrame(info: RenderInfo, dtSeconds: number): void {
  frameStats.frames++
  frameStats.frameMs = dtSeconds * 1000
  frameStats.drawCalls = info.drawCalls ?? info.calls
  frameStats.triangles = info.triangles
}
