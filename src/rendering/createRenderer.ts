/**
 * Renderer bootstrap (trimmed port of ford442/watershed
 * `src/rendering/createRenderer.ts`), shaped as an R3F `gl` factory.
 *
 * - `webgl`: classic `WebGLRenderer` (GLSL materials). The default for every
 *   mode, so nothing changes unless a node-ready mode opts in.
 * - `webgpu`: `WebGPURenderer` from `three/webgpu` when the probe found an
 *   adapter, otherwise the same renderer on its WebGL2 backend (TSL node
 *   materials compile to GLSL there). If the module cannot be loaded or the
 *   renderer cannot initialise, it falls back to the classic `WebGLRenderer`.
 *   Only modes whose materials are node/TSL-compatible may ask for it — see
 *   `NODE_READY_MODES` in `rendererPreference.ts`.
 *
 * What actually came up is reported by `describeRenderer()`; materials that
 * only exist as node materials must check it rather than assume the request
 * was honoured (docs/design/webgpu-tsl.md).
 */
import * as THREE from 'three'
import type { GLProps } from '@react-three/fiber'
import { depthFlags, pickDepthMode } from './depthBuffer'
import type { GraphicsCapability } from './probeGraphicsCapability'

export type RendererBackend = 'webgl' | 'webgpu'

/**
 * What is really rendering, which can differ from what was asked for:
 * - `webgl`: classic `WebGLRenderer` (no node materials)
 * - `webgpu`: `WebGPURenderer` on a real WebGPU device
 * - `webgl2-nodes`: `WebGPURenderer` on its WebGL2 backend — node/TSL
 *   materials work, WebGPU-only features (compute, storage buffers) do not
 */
export type ActiveRenderer = 'webgl' | 'webgpu' | 'webgl2-nodes'

export interface RendererOptions {
  backend: RendererBackend
  capability: GraphicsCapability
}

/**
 * Every flag the app relies on when the GL context is created. They cannot be
 * changed afterwards (a canvas keeps the attributes of its first context), so
 * this is the one place to read them. The probe uses its own stricter and
 * relaxed envelopes to identify degraded devices.
 *
 * The one flag missing is the kind of depth buffer, which depends on the device: `depthBuffer.ts`.
 */
export const CONTEXT_FLAGS = {
  /**
   * No MSAA on the canvas: every frame is drawn into the app's own multisampled buffer
   * ({@link MSAA_SAMPLES}) and resolved from there (`post/`), so there is one such buffer whether
   * or not a post pass runs. `?msaa=canvas` puts it back on the canvas ({@link canvasMsaa}).
   */
  antialias: false,
  /** Opaque canvas. Each mode paints its own `<color attach="background">`, and no mode composites over the page. */
  alpha: false,
  powerPreference: 'high-performance',
  failIfMajorPerformanceCaveat: false,
  /** Depth buffer on: every scene needs it. */
  depth: true,
  /** Off until something needs a stencil (e.g. a clip plane or section cap); saves memory and a clear. */
  stencil: false,
} as const

/** Samples per pixel the scene is drawn with, on either renderer: branches and leaf edges alias badly without. */
export const MSAA_SAMPLES = 4

/**
 * `?msaa=canvas`: a multisampled canvas, as it was before (and a second such buffer in the post
 * pass). The frame bench's "before"; only the classic renderer has it.
 */
export const canvasMsaa = (search: string): boolean => new URLSearchParams(search).get('msaa') === 'canvas'

/**
 * Output pipeline, chosen rather than inherited (R3F would pick ACES filmic).
 *
 * Khronos Neutral, because colour carries information here: a leaf's colour is its season and
 * its water, a stone's is its dopant. Over the authored leaf and gem colours, from half to four
 * times their brightness, it moves the hue by 2.2° on average (ACES 6.5°, AgX 3.8°) and keeps
 * 91 % of the saturation (ACES 85 %, AgX 62 %). The exposure is the one at which the lit views
 * have the mid-tones they had under ACES, whose curve carries a 1/0.6 of its own.
 * Pictures and method: `docs/design/rendering-pipeline.md`.
 */
export const OUTPUT = {
  toneMapping: THREE.NeutralToneMapping,
  toneMappingExposure: 1.3,
  outputColorSpace: THREE.SRGBColorSpace,
} as const

/**
 * Shadow map used by the plant mode's key light. `<Canvas shadows>` turns the
 * map machinery on; a light only costs anything if it sets `castShadow`, so
 * modes with nothing to cast on (gem, parasite) leave it off.
 * The frustum's sides are fitted to the plants every frame (`fitShadowRect` in
 * `keyLight.ts`); `extent` is what they start from.
 */
export const KEY_LIGHT_SHADOW = {
  mapSize: [1024, 1024] as [number, number],
  /** Half-width of the orthographic shadow frustum before it is fitted, world units. `normalBias` is right at this size and is scaled with it. */
  extent: 8,
  near: 1,
  far: 40,
  /** Thin instanced cylinders self-shadow ("acne") without a small bias. */
  bias: -0.0005,
  normalBias: 0.02,
} as const

/**
 * Apply {@link OUTPUT} to a renderer. Pass it as (or call it from) `<Canvas onCreated>`,
 * which runs after R3F has applied its own defaults. Idempotent.
 */
export function configureOutput(renderer: unknown): void {
  const r = renderer as {
    toneMapping: THREE.ToneMapping
    toneMappingExposure: number
    outputColorSpace: string
  }
  r.toneMapping = OUTPUT.toneMapping
  r.toneMappingExposure = OUTPUT.toneMappingExposure
  r.outputColorSpace = OUTPUT.outputColorSpace
}

/** Returns an R3F-compatible `gl` prop: `gl={rendererFactory(opts)}`. */
export function rendererFactory({ backend, capability }: RendererOptions): GLProps {
  const { powerPreference } = capability.envelope
  const search = typeof window === 'undefined' ? '' : window.location.search

  return async (props: { canvas: unknown }): Promise<THREE.WebGLRenderer> => {
    const canvas = props.canvas as HTMLCanvasElement

    if (backend === 'webgpu') {
      try {
        // dynamic import keeps the WebGPU build out of the default bundle path
        const { WebGPURenderer } = await import('three/webgpu')
        const renderer = new WebGPURenderer({
          canvas,
          // its canvas is never multisampled: this is the buffer it draws the scene into
          samples: MSAA_SAMPLES,
          alpha: CONTEXT_FLAGS.alpha,
          depth: CONTEXT_FLAGS.depth,
          stencil: CONTEXT_FLAGS.stencil,
          // its WebGL2 backend needs the extension as much as the classic renderer does
          ...depthFlags(pickDepthMode(capability.webgpu || capability.clipControl, search)),
          powerPreference: powerPreference === 'default' ? undefined : powerPreference,
          forceWebGL: !capability.webgpu,
        })
        await renderer.init()
        // R3F types its root renderer as WebGLRenderer; WebGPURenderer is accepted at runtime
        return renderer as unknown as THREE.WebGLRenderer
      } catch (err) {
        // A failed chunk load or adapter/device request leaves the canvas untouched,
        // so the classic renderer can still take it. (If init() had already claimed a
        // 'webgpu' context the canvas could not be reused and this would throw too.)
        console.warn('[Renderer] WebGPURenderer unavailable — using WebGLRenderer', err)
      }
    }

    return new THREE.WebGLRenderer({
      canvas,
      ...CONTEXT_FLAGS,
      antialias: canvasMsaa(search),
      // the canvas only ever receives a finished picture: the depth buffer is the app's too
      depth: canvasMsaa(search),
      ...depthFlags(pickDepthMode(capability.clipControl, search)),
    })
  }
}

/** Which renderer a Canvas ended up with (see {@link ActiveRenderer}). */
export function describeRenderer(renderer: unknown): ActiveRenderer {
  const r = renderer as { isWebGPURenderer?: boolean; backend?: { isWebGPUBackend?: boolean } } | null
  if (!r?.isWebGPURenderer) return 'webgl'
  return r.backend?.isWebGPUBackend ? 'webgpu' : 'webgl2-nodes'
}
