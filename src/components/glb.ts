import * as THREE from 'three'
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js'

/** Writing GLB files: what the plant export (`plantExport.ts`) and the cut stone's (`gem/cut/cutExport.ts`) share. */

/** Serialise a scene to a binary glTF, with `animations` (none by default: a static file). */
export async function exportSceneGLB(root: THREE.Object3D, animations: THREE.AnimationClip[] = []): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter()
  return (await exporter.parseAsync(root, { binary: true, onlyVisible: true, animations })) as ArrayBuffer
}

/** Release the materials of an export scene. Geometry stays: it may be shared with the views. */
export function disposeExportScene(root: THREE.Object3D): void {
  root.traverse((o) => {
    const material = (o as THREE.Mesh).material
    if (Array.isArray(material)) material.forEach((m) => m.dispose())
    else material?.dispose()
  })
}

/** Hand a file to the browser as a download. */
export function downloadBuffer(buf: ArrayBuffer, filename: string) {
  const url = URL.createObjectURL(new Blob([buf], { type: 'model/gltf-binary' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
