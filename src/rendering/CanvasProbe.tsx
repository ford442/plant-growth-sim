import { useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { setCapture } from './capture'
import { recordFrame, type RenderInfo } from './frameStats'

/** Mount inside a `<Canvas>`: counts its frames (`frameStats.ts`) and offers it for a PNG (`capture.ts`). */
export function CanvasProbe() {
  const get = useThree((s) => s.get)

  useEffect(
    () =>
      setCapture(() => {
        const { gl, scene, camera } = get()
        // render and read in one task: the buffer is gone once the page composites it
        gl.render(scene, camera)
        return new Promise((resolve) => gl.domElement.toBlob(resolve, 'image/png'))
      }),
    [get],
  )

  // `info` still holds the frame before this one: it is reset when the next render starts
  useFrame(({ gl }, dt) => recordFrame(gl.info.render as RenderInfo, dt))
  return null
}
