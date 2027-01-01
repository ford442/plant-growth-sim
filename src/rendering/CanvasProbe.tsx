import { useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { setCapture } from './capture'
import { renderFrame } from './post/frameRenderer'
import { recordFrame, setCanvasState, type RenderInfo } from './frameStats'

/** Mount inside a `<Canvas>`: counts its frames, says when its loop sleeps (`frameStats.ts`) and offers it for a PNG (`capture.ts`). */
export function CanvasProbe() {
  const get = useThree((s) => s.get)

  useEffect(
    () =>
      setCapture(() => {
        const { gl, scene, camera } = get()
        // render and read in one task: the buffer is gone once the page composites it
        renderFrame(gl, scene, camera)
        return new Promise((resolve) => gl.domElement.toBlob(resolve, 'image/png'))
      }),
    [get],
  )

  // what the loop is really doing, not what `renderDemand` asked of it: a slow machine can take
  // longer over a frame than any quiet window, while the canvas is still 'always'
  useEffect(
    () =>
      setCanvasState({
        idle: () => {
          const { frameloop, internal } = get()
          return frameloop === 'demand' && internal.frames === 0
        },
        environment: () => get().scene.environment?.name ?? null,
      }),
    [get],
  )

  // `info` still holds the frame before this one: it is reset when the next render starts
  useFrame(({ gl }, dt) => recordFrame(gl.info.render as RenderInfo, dt))
  return null
}
