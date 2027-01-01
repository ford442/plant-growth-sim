import * as THREE from 'three'
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'
import { MSAA_SAMPLES } from '../createRenderer'
import type { PostSettings } from './settings'
import { AO_BLUR_FRAGMENT, AO_FRAGMENT, BLOOM_DOWN_FRAGMENT, BLOOM_SOURCE_FRAGMENT, BLOOM_UP_FRAGMENT, COMPOSITE_FRAGMENT, FULLSCREEN_VERTEX } from './shaders'

/** Bloom fainter than this share of its strength is not drawn. */
const FAINT = 0.01
/** Halvings of the bloom: the widest level is 1/64 of the frame. */
const BLOOM_LEVELS = 6
/** Turns of the AO spiral. Prime to the tiers' sample counts (7 and 13), so no two samples share a direction. */
const AO_TURNS = 5

const pass = (name: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, string | number> = {}) =>
  new THREE.ShaderMaterial({ name, vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false })

const slot = (): THREE.IUniform => ({ value: null })

const target = (type: THREE.TextureDataType, format: THREE.PixelFormat, filter: THREE.MagnificationTextureFilter) =>
  new THREE.WebGLRenderTarget(1, 1, { type, format, magFilter: filter, minFilter: filter, depthBuffer: false })

/**
 * Ambient occlusion and bloom for the classic renderer.
 *
 * Not three's own chain (`outputBufferType` + effects): that tone-maps the finished frame, so
 * every `toneMapped={false}` layer (the sky, the soil overlays, the backlight) would change
 * colour, and its depth texture is fixed point, which throws away what a reversed buffer is for.
 * Here the scene is drawn once, into a target three treats like the canvas: each material tone-maps
 * and encodes itself, so an untouched pixel ends up exactly as it would have without the pass.
 */
export class ClassicPost {
  private readonly scene: THREE.WebGLRenderTarget
  private readonly aoTargets: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget]
  private readonly bloomTargets: THREE.WebGLRenderTarget[]
  private readonly quad = new FullScreenQuad()
  private readonly size = new THREE.Vector2()

  // shared by every pass that reads the depth buffer
  private readonly depth = { uDepth: slot(), uDepthA: { value: 0 }, uDepthB: { value: 0 } }
  private readonly radius = { value: 1 }
  private readonly ao: THREE.ShaderMaterial
  private readonly blur: THREE.ShaderMaterial
  private readonly source: THREE.ShaderMaterial
  private readonly down: THREE.ShaderMaterial
  private readonly up: THREE.ShaderMaterial
  private readonly composite: THREE.ShaderMaterial

  constructor(
    gl: THREE.WebGLRenderer,
    private readonly settings: PostSettings,
  ) {
    const context = gl.getContext()
    this.scene = new THREE.WebGLRenderTarget(1, 1, {
      samples: Math.min(MSAA_SAMPLES, gl.capabilities.maxSamples),
      colorSpace: THREE.SRGBColorSpace,
      // plain bytes: the materials write encoded colour, and the GPU must not encode it again
      internalFormat: 'RGBA8',
      depthTexture: settings.ao ? new THREE.DepthTexture(1, 1, THREE.FloatType) : null,
      resolveDepthBuffer: settings.ao !== null,
    })
    // three tone-maps and encodes per material only for the canvas and for a target marked like this one
    ;(this.scene as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true

    const type = context.getExtension('EXT_color_buffer_float') || context.getExtension('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType
    this.aoTargets = [target(type, THREE.RGBAFormat, THREE.NearestFilter), target(type, THREE.RGBAFormat, THREE.NearestFilter)]
    this.bloomTargets = Array.from({ length: BLOOM_LEVELS }, () => target(type, THREE.RGBAFormat, THREE.LinearFilter))

    const log: Record<string, number> = gl.capabilities.logarithmicDepthBuffer ? { LOG_DEPTH: 1 } : {}
    this.ao = pass('post-ao', AO_FRAGMENT, { ...this.depth, uFocal: { value: new THREE.Vector2() }, uRadius: this.radius, uStrength: { value: settings.ao?.strength ?? 0 } }, {
      ...log,
      AO_SAMPLES: settings.ao?.samples ?? 1,
      AO_TURNS: AO_TURNS.toFixed(1),
    })
    this.blur = pass('post-ao-blur', AO_BLUR_FRAGMENT, { uAo: slot(), uStep: { value: new THREE.Vector2() }, uRadius: this.radius })
    this.source = pass('post-bloom-source', BLOOM_SOURCE_FRAGMENT, { uColor: slot(), uThreshold: { value: settings.bloom?.threshold ?? 1 } })
    this.down = pass('post-bloom-down', BLOOM_DOWN_FRAGMENT, { uSource: slot() })
    this.up = pass('post-bloom-up', BLOOM_UP_FRAGMENT, { uSource: slot() })
    this.up.blending = THREE.CustomBlending // added to the level below
    this.up.blendSrc = this.up.blendDst = THREE.OneFactor
    this.composite = pass(
      'post-composite',
      COMPOSITE_FRAGMENT,
      { ...this.depth, uColor: slot(), uAo: slot(), uRadius: this.radius, uFog: { value: new THREE.Vector2() }, uBloom: slot(), uBloomStrength: { value: 0 } },
      { ...log, ...(settings.ao ? { USE_AO: 1 } : {}), ...(settings.bloom ? { USE_BLOOM: 1 } : {}) },
    )
    this.radius.value = settings.ao?.radius ?? 1
  }

  /** Draw one frame to the canvas. */
  render(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const { autoReset } = gl.info
    const { autoClear } = gl
    // one count for the whole frame, as without the pass
    gl.info.autoReset = false
    gl.info.reset()
    this.resize(gl.getDrawingBufferSize(this.size))

    gl.setRenderTarget(this.scene)
    gl.render(scene, camera)
    gl.autoClear = false // every pass below writes the whole of its target, or adds to it
    if (this.settings.ao) this.occlude(gl, scene, camera)
    const { bloom } = this.settings
    if (bloom) {
      const level = bloom.level?.() ?? 1
      this.composite.uniforms['uBloomStrength']!.value = level > FAINT ? (bloom.strength * level) / BLOOM_LEVELS : 0
      if (level > FAINT) this.glow(gl)
    }
    this.composite.uniforms['uColor']!.value = this.scene.texture
    this.draw(gl, this.composite, null)

    gl.autoClear = autoClear
    gl.info.autoReset = autoReset
  }

  dispose(): void {
    this.scene.depthTexture?.dispose()
    for (const t of [this.scene, ...this.aoTargets, ...this.bloomTargets]) t.dispose()
    for (const m of [this.ao, this.blur, this.source, this.down, this.up, this.composite]) m.dispose()
  }

  private draw(gl: THREE.WebGLRenderer, material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    gl.setRenderTarget(to)
    this.quad.material = material
    this.quad.render(gl)
  }

  private occlude(gl: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): void {
    const p = camera.projectionMatrix.elements // already reversed when the buffer is: the scene has been drawn with it
    this.depth.uDepth.value = this.scene.depthTexture
    this.depth.uDepthA.value = gl.capabilities.logarithmicDepthBuffer ? Math.log2((camera as THREE.PerspectiveCamera).far + 1) : p[10]!
    this.depth.uDepthB.value = p[14]!
    ;(this.ao.uniforms['uFocal']!.value as THREE.Vector2).set(p[0]!, p[5]!)
    const fog = scene.fog instanceof THREE.Fog ? scene.fog : null
    ;(this.composite.uniforms['uFog']!.value as THREE.Vector2).set(fog?.near ?? 1e8, fog?.far ?? 2e8)

    const [a, b] = this.aoTargets
    this.draw(gl, this.ao, a)
    for (const [from, to, x, y] of [[a, b, 1, 0], [b, a, 0, 1]] as const) {
      this.blur.uniforms['uAo']!.value = from.texture
      ;(this.blur.uniforms['uStep']!.value as THREE.Vector2).set(x, y)
      this.draw(gl, this.blur, to)
    }
    this.composite.uniforms['uAo']!.value = a.texture
  }

  private glow(gl: THREE.WebGLRenderer): void {
    const levels = this.bloomTargets
    this.source.uniforms['uColor']!.value = this.scene.texture
    this.draw(gl, this.source, levels[0]!)
    for (let i = 1; i < levels.length; i++) {
      this.down.uniforms['uSource']!.value = levels[i - 1]!.texture
      this.draw(gl, this.down, levels[i]!)
    }
    for (let i = levels.length - 1; i > 0; i--) {
      this.up.uniforms['uSource']!.value = levels[i]!.texture
      this.draw(gl, this.up, levels[i - 1]!)
    }
    this.composite.uniforms['uBloom']!.value = levels[0]!.texture
  }

  private resize({ x, y }: THREE.Vector2): void {
    if (this.scene.width === x && this.scene.height === y) return
    this.scene.setSize(x, y)
    const half = (n: number, times: number) => Math.max(1, Math.ceil(n / 2 ** times))
    if (this.settings.ao) for (const t of this.aoTargets) t.setSize(half(x, 1), half(y, 1))
    if (this.settings.bloom) this.bloomTargets.forEach((t, i) => t.setSize(half(x, i + 1), half(y, i + 1)))
  }
}
