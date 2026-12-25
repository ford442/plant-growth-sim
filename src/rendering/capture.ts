/**
 * A PNG of the 3D view. The canvas keeps no drawing buffer (`preserveDrawingBuffer` stays
 * false), so the frame is rendered again and read in the same task; `<CanvasProbe />`
 * registers how. HTML over the canvas (labels, HUD) is not in the picture.
 */
type Capture = () => Promise<Blob | null>

let capture: Capture | null = null

/**
 * Register how to take the picture; returns the unregister. A replaced canvas is torn down
 * after its successor has mounted, so unregistering only removes what it registered.
 */
export function setCapture(next: Capture): () => void {
  capture = next
  return () => {
    if (capture === next) capture = null
  }
}

export async function capturePng(): Promise<Blob> {
  const blob = await capture?.()
  if (!blob) throw new Error('The 3D view is not ready')
  return blob
}
