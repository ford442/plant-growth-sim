/** Inside `<Canvas>`: give the canvas element a name, so a screen reader can say what it shows. */
import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'

export function CanvasLabel({ label }: { label: string }) {
  const gl = useThree((s) => s.gl)
  useEffect(() => {
    gl.domElement.setAttribute('role', 'img')
    gl.domElement.setAttribute('aria-label', label)
  }, [gl, label])
  return null
}
