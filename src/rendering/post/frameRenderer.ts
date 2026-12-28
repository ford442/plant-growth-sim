/**
 * Who draws a frame. Normally the renderer itself; while a post pass is mounted, that pass. The
 * PNG capture goes through here too, so a saved picture is the one on the screen.
 */
import type * as THREE from 'three'

export type RenderFrame = (gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) => void

const direct: RenderFrame = (gl, scene, camera) => gl.render(scene, camera)

let current: RenderFrame = direct

/** Returns the unregister, which only removes what it registered (a replaced canvas is torn down after its successor has mounted). */
export function setFrameRenderer(next: RenderFrame): () => void {
  current = next
  return () => {
    if (current === next) current = direct
  }
}

export const renderFrame: RenderFrame = (gl, scene, camera) => current(gl, scene, camera)
