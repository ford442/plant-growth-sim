import { useEffect, useMemo, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { canvasMsaa, describeRenderer } from '../createRenderer'
import { useQualityStore } from '../../stores/qualityStore'
import { ClassicPost } from './classicPost'
import { DirectFrame } from './directFrame'
import { renderFrame, setFrameRenderer, type RenderFrame } from './frameRenderer'
import { POST_DISABLED } from './pinned'
import { postSettings, type PostSettings, type PostSpec } from './settings'

/** The page was opened with `?msaa=canvas`: a frame without effects is then drawn on the canvas itself. */
const CANVAS_MSAA = typeof window !== 'undefined' && canvasMsaa(window.location.search)

/**
 * Mount inside `<Canvas>`: ambient occlusion and bloom for the view on screen, as much as the
 * quality tier allows. On the classic renderer it draws every frame, effects or not, because the
 * multisampled buffer is the app's and not the canvas's (`directFrame.ts`, `classicPost.ts`).
 */
export function PostPass({ spec }: { spec: PostSpec | null }) {
  const tier = useQualityStore((s) => s.quality)
  const classic = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  const settings = useMemo(() => (POST_DISABLED ? null : postSettings(spec, tier)), [spec, tier])
  if (!settings) return classic && !CANVAS_MSAA ? <Direct /> : null
  return classic ? <Classic settings={settings} /> : <Node settings={settings} />
}

/** While this is mounted R3F leaves drawing to it: a frame callback with a priority takes over the render. */
function useFrameRenderer(render: RenderFrame | null): void {
  useEffect(() => (render ? setFrameRenderer(render) : undefined), [render])
  useFrame(({ gl, scene, camera }) => renderFrame(gl, scene, camera), 1)
}

function Direct() {
  const gl = useThree((s) => s.gl)
  const direct = useMemo(() => new DirectFrame(gl), [gl])
  useEffect(() => () => direct.dispose(), [direct])
  useFrameRenderer(useMemo<RenderFrame>(() => (_, scene, camera) => direct.render(scene, camera), [direct]))
  return null
}

function Classic({ settings }: { settings: PostSettings }) {
  const gl = useThree((s) => s.gl)
  const post = useMemo(() => new ClassicPost(gl, settings), [gl, settings])
  useEffect(() => () => post.dispose(), [post])
  useFrameRenderer(useMemo<RenderFrame>(() => (...frame) => post.render(...frame), [post]))
  return null
}

/** The node renderer's pass, behind its own `import()`; the plain picture until it has loaded. */
function Node({ settings }: { settings: PostSettings }) {
  const gl = useThree((s) => s.gl)
  const [render, setRender] = useState<RenderFrame | null>(null)
  useEffect(() => {
    let alive = true
    let dispose = () => {}
    import('./tsl/nodePost')
      .then((m) => {
        if (!alive) return
        const post = m.createNodePost(gl, settings)
        dispose = post.dispose
        setRender(() => post.render)
      })
      .catch((err) => console.warn('[Post] node post pass unavailable — drawing without it', err))
    return () => {
      alive = false
      setRender(null)
      dispose()
    }
  }, [gl, settings])
  useFrameRenderer(render)
  return null
}
