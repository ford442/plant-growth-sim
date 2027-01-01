/**
 * The post pass on the node renderer (WebGPU, or its WebGL2 backend): three's own SSAO and bloom
 * nodes behind a `RenderPipeline`. Same settings as the classic pass, near enough the same picture;
 * unlike there, tone mapping falls on the finished frame, which is what this renderer does without
 * a pass too. Reach it through `import()` only: it pulls in `three/webgpu` and `three/tsl`.
 */
import type * as THREE from 'three'
import { RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu'
import { float, getNormalFromDepth, mix, pass, sample, smoothstep, uniform, vec4 } from 'three/tsl'
import { bloom } from 'three/examples/jsm/tsl/display/BloomNode.js'
import { ssao } from 'three/examples/jsm/tsl/display/SSAONode.js'
import type { RenderFrame } from '../frameRenderer'
import type { PostSettings } from '../settings'

export interface NodePost {
  render: RenderFrame
  dispose: () => void
}

/** Levels the classic pass sums; three's node weighs its own, so this only matches their strength by eye. */
const BLOOM_MATCH = 0.35

export function createNodePost(gl: THREE.WebGLRenderer, settings: PostSettings): NodePost {
  const renderer = gl as unknown as WebGPURenderer
  let pipeline: RenderPipeline | null = null
  let built: { scene: THREE.Scene; camera: THREE.Camera } | null = null
  let release = () => {}
  let follow = () => {}

  const build = (scene: THREE.Scene, camera: THREE.Camera) => {
    release()
    const frame = pass(scene, camera)
    const parts: { dispose: () => void }[] = [frame]
    const color = frame.getTextureNode('output')
    let out = color.rgb
    // the depth-to-normal helper reads the buffer as it is, which log depth is not
    if (settings.ao && !(renderer as { logarithmicDepthBuffer?: boolean }).logarithmicDepthBuffer) {
      const depth = frame.getTextureNode('depth')
      const texture = depth.value as unknown as Node // typed as a node, read as a texture
      const inverse = uniform(camera.projectionMatrixInverse)
      const occlusion = ssao(depth, sample((uv) => getNormalFromDepth(uv, texture, inverse)), camera)
      occlusion.radius.value = settings.ao.radius
      occlusion.intensity.value = settings.ao.strength * 3 // three normalises its samples differently
      occlusion.samples.value = settings.ao.samples
      parts.push(occlusion)
      const open = occlusion.getTextureNode().r
      const fog = scene.fog as THREE.Fog | null
      // what fades into the fog takes its shading with it
      out = out.mul(fog ? mix(open, float(1), smoothstep(fog.near, fog.far, frame.getViewZNode().negate())) : open)
    }
    if (settings.bloom) {
      const { strength, threshold, level } = settings.bloom
      // a highlight is not a glow, as in the classic pass
      const stain = color.rgb.sub(color.r.min(color.g).min(color.b).mul(0.8))
      const glow = bloom(vec4(stain, 1), strength * BLOOM_MATCH, 0.6, threshold)
      if (level) follow = () => void (glow.strength.value = strength * BLOOM_MATCH * level())
      parts.push(glow)
      out = out.add(glow.rgb)
    }
    pipeline = new RenderPipeline(renderer, vec4(out, 1))
    release = () => {
      pipeline?.dispose()
      for (const part of parts) part.dispose()
      pipeline = null
    }
    built = { scene, camera }
  }

  /**
   * The frames drawn before this took over went through a multisampled target of three's own, which
   * it would keep for good: with the pass there is to be one, the pass's. (It makes it again if it
   * ever needs it.)
   */
  const dropOwnTarget = () => {
    const own = renderer as unknown as { _canvasTarget?: object; _frameBufferTargets?: Map<object, { dispose: () => void }> }
    if (own._canvasTarget) own._frameBufferTargets?.get(own._canvasTarget)?.dispose()
  }

  return {
    render: (_, scene, camera) => {
      if (built?.scene !== scene || built.camera !== camera) {
        dropOwnTarget()
        build(scene, camera)
      }
      follow()
      pipeline!.render()
    },
    dispose: () => {
      release()
      built = null
    },
  }
}
