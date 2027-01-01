import * as THREE from 'three'
import { MSAA_SAMPLES } from '../createRenderer'
import { ClassicPost } from './classicPost'

/** Formats tried for the buffer: a resolve needs the canvas's own, and browsers differ in what an opaque canvas is. */
const FORMATS = ['RGBA8', 'RGB8'] as const

interface Buffers {
  target: THREE.WebGLRenderTarget
  framebuffer: WebGLFramebuffer
  renderbuffers: WebGLRenderbuffer[]
}

/**
 * A frame without a post pass on the classic renderer: the scene is drawn into a multisampled
 * buffer and resolved straight onto the canvas. That is what a browser does for a canvas with
 * `antialias: true`, so it is one draw target and one resolve, as before, and no extra pass.
 *
 * The buffer is a plain WebGL one that three draws into the way it draws into a headset's
 * (`setRenderTargetFramebuffer`), because three's own multisampled target resolves into a texture,
 * which would then need a full-screen copy.
 */
export class DirectFrame {
  private readonly gl: WebGL2RenderingContext
  private buffers: Buffers | null = null
  /** Undefined until tried; null: the browser resolves none of them onto its canvas. */
  private format: (typeof FORMATS)[number] | null | undefined
  /** For such a browser: through a texture after all. The canvas has no depth buffer, so there is no drawing on it directly. */
  private copy: ClassicPost | null = null
  private readonly size = new THREE.Vector2()

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext
    renderer.domElement.addEventListener('webglcontextrestored', this.forget)
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    const { renderer, gl } = this
    const { x, y } = renderer.getDrawingBufferSize(this.size)
    if (this.format !== null && (this.buffers?.target.width !== x || this.buffers.target.height !== y)) this.allocate(x, y)
    if (!this.buffers) {
      this.copy ??= new ClassicPost(renderer, { ao: null, bloom: null })
      this.copy.render(renderer, scene, camera)
      return
    }
    renderer.setRenderTarget(this.buffers.target)
    renderer.render(scene, camera)
    this.resolve(this.buffers.framebuffer, x, y)
    // neither is read again: a tiled GPU need not write them out to memory
    gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT])
    renderer.setRenderTarget(null)
  }

  dispose(): void {
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.forget)
    this.copy?.dispose()
    this.free()
  }

  /** Copy the averaged samples to the canvas; leaves `from` bound for reading. */
  private resolve(from: WebGLFramebuffer, width: number, height: number): void {
    const { gl, renderer } = this
    renderer.state.bindFramebuffer(gl.READ_FRAMEBUFFER, from)
    renderer.state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null)
    renderer.state.setScissorTest(false) // (a blit obeys it)
    gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST)
  }

  private allocate(width: number, height: number): void {
    this.free()
    for (const format of this.format ? [this.format] : FORMATS) {
      this.buffers = this.create(format, width, height)
      if (this.format) return
      // once per context: does this format resolve onto this canvas? (the frame then drawn covers what the test left)
      const { gl } = this
      for (let i = 0; i < 8 && gl.getError() !== gl.NO_ERROR; i++) continue // what somebody else left
      this.resolve(this.buffers.framebuffer, width, height)
      if (gl.getError() === gl.NO_ERROR) {
        this.format = format
        return
      }
      this.free()
    }
    this.format = null
  }

  private create(format: (typeof FORMATS)[number], width: number, height: number): Buffers {
    const { gl, renderer } = this
    const samples = Math.min(MSAA_SAMPLES, renderer.capabilities.maxSamples)
    const framebuffer = gl.createFramebuffer()
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, framebuffer)
    const attach = (point: number, kind: number) => {
      const buffer = gl.createRenderbuffer()
      gl.bindRenderbuffer(gl.RENDERBUFFER, buffer)
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, kind, width, height)
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, point, gl.RENDERBUFFER, buffer)
      return buffer
    }
    const renderbuffers = [attach(gl.COLOR_ATTACHMENT0, gl[format]), attach(gl.DEPTH_ATTACHMENT, gl.DEPTH_COMPONENT24)]
    gl.bindRenderbuffer(gl.RENDERBUFFER, null)
    renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null)

    const target = new THREE.WebGLRenderTarget(width, height, { colorSpace: THREE.SRGBColorSpace })
    // each material tone-maps and encodes itself, as on the canvas (see `ClassicPost`)
    ;(target as unknown as { isXRRenderTarget: boolean }).isXRRenderTarget = true
    ;(renderer as unknown as { setRenderTargetFramebuffer: (t: THREE.WebGLRenderTarget, f: WebGLFramebuffer) => void }).setRenderTargetFramebuffer(target, framebuffer)
    return { target, framebuffer, renderbuffers }
  }

  private free(): void {
    if (!this.buffers) return
    const { framebuffer, renderbuffers } = this.buffers
    this.renderer.state.bindFramebuffer(this.gl.FRAMEBUFFER, null) // three remembers what is bound
    this.gl.deleteFramebuffer(framebuffer)
    for (const b of renderbuffers) this.gl.deleteRenderbuffer(b)
    this.buffers = null
  }

  /** The context came back: everything made in the old one is gone with it. */
  private readonly forget = (): void => {
    this.buffers = null
    this.format = undefined
  }
}
