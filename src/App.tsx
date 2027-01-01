import { Suspense, lazy, useCallback, useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, Stats } from '@react-three/drei'
import { ScaleTabs } from './components/ScaleTabs'
import { ModeSwitch } from './components/ModeSwitch'
import { useReducedMotion } from './a11y/useReducedMotion'
import { CanvasLabel } from './components/a11y/CanvasLabel'
import { Shortcuts } from './components/a11y/Shortcuts'
import { References } from './components/learn/References'
import { m } from './i18n'
import { SimClock } from './components/SimClock'
import { DebugStats } from './components/DebugStats'
import { ReplayOverlay } from './components/ReplayOverlay'
import { Toasts } from './components/Toasts'
import { RendererLifecycle, backendForMode, configureOutput, rendererFactory, useGraphicsCapability } from './rendering'
import { CanvasProbe } from './rendering/CanvasProbe'
import { DepthRange } from './rendering/DepthRange'
import { PostPass } from './rendering/post/PostPass'
import { QualityMonitor } from './rendering/QualityMonitor'
import { QUALITY, canvasDpr } from './rendering/quality'
import { wake } from './rendering/renderDemand'
import { useFrameloop } from './rendering/useFrameloop'
import { ModeEnvironment } from './modes/ModeEnvironment'
import { MODES } from './modes/registry'
import { useLessonStore } from './stores/lessonStore'
import { useModeStore } from './stores/modeStore'
import { useQualityStore } from './stores/qualityStore'
import { useRendererStore } from './stores/rendererStore'
import './App.css'
// after App.css: it overrides it at each breakpoint
import './layout.css'

/** `?debug=1`: frame statistics over the viewport (and, in parasite mode, its tuning panel). */
const DEBUG = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')

/** The lesson overlay is only fetched once a lesson starts. */
const LessonRunner = lazy(() => import('./components/learn/LessonRunner').then((module) => ({ default: module.LessonRunner })))

/** Mounted as a Suspense fallback: what was waited for gets frames to appear in, even while paused. */
function WakeOnResolve() {
  useEffect(() => wake, [])
  return null
}

/**
 * The shell: header, one 3D canvas, the viewport overlay, the sidebar and the footer. It knows no
 * mode. Everything that differs between plants, gems and parasites is read from the active
 * `ModeDefinition` (`src/modes/`); a mode's views are lazy chunks, so the Suspense boundaries
 * below are what a not-yet-loaded mode waits behind.
 *
 * `<SimClock />` sits outside every boundary and the Canvas, and `App` never remounts on a mode
 * switch, so the one shared clock is never stopped or forked by one.
 */
function App() {
  const mode = useModeStore((s) => s.mode)
  const def = MODES[mode]
  const reducedMotion = useReducedMotion()
  const inLesson = useLessonStore((s) => s.lesson !== null)
  const scale = useModeStore((s) => s.scales[mode]) ?? def.defaultScale
  const setModeScale = useModeStore((s) => s.setScale)
  const setScale = useCallback((next: string) => setModeScale(mode, next), [mode, setModeScale])

  // a paused, untouched scene stops rendering; quality steps down on a device that cannot keep up
  const frameloop = useFrameloop()
  const maxDpr = useQualityStore((s) => QUALITY[s.quality].maxDpr)

  const capability = useGraphicsCapability()
  // WebGL unless the user opted in *and* this mode is node/TSL-ready (see rendererPreference.ts)
  const rendererPreference = useRendererStore((s) => s.preference)
  const setActiveRenderer = useRendererStore((s) => s.setActive)
  const classicRenderer = useRendererStore((s) => s.active) === 'webgl'
  const backend = backendForMode(mode, rendererPreference)
  // bumping the key remounts the Canvas with a fresh renderer after device loss
  const [canvasKey, setCanvasKey] = useState(0)
  const remountCanvas = useCallback(() => setCanvasKey((k) => k + 1), [])

  const camera = def.cameraFor(scale)
  const env = def.environment
  const Extras = env?.Extras && (classicRenderer || !env.extrasClassicOnly) ? env.Extras : null

  return (
    <div className={`app mode-${mode}`}>
      <a className="skip-link" href="#controls">
        {m.shell.skipToControls}
      </a>
      <a className="skip-link" href="#lessons">
        {m.shell.skipToLessons}
      </a>
      {/* Top bar */}
      <header className="header">
        <div className="logo">
          <span className="logo-icon">{def.icon}</span>
          <div>
            <h1>{def.title}</h1>
            <p className="subtitle">{def.subtitle}</p>
          </div>
        </div>
        <ModeSwitch />
        <Suspense fallback={null}>
          <def.Selector />
        </Suspense>
        <ScaleTabs tabs={def.tabs} scale={scale} onChange={setScale} />
      </header>

      {/* one clock for every mode, outside the Canvas so a remount never forks or stops it */}
      <SimClock />

      <main className="main">
        {/* 3D Viewport */}
        {/* any hand on the viewport wakes a sleeping scene (views pick and hover in their frame callbacks) */}
        <div className="viewport" onPointerMove={wake} onPointerDown={wake} onWheel={wake}>
          {capability && (
          <Canvas
            // the `gl` factory only runs when the Canvas is created, so a backend change remounts it
            key={`${canvasKey}:${backend}`}
            camera={{ position: [0, 4, 8], fov: 45 }}
            // MSAA plus a 2x framebuffer is costly for dense plant geometry: the tier caps it. The one
            // frame a paused scene goes to sleep on is drawn at the screen's own ratio
            dpr={[1, canvasDpr(maxDpr, frameloop === 'demand', window.devicePixelRatio, window.innerWidth * window.innerHeight)]}
            frameloop={frameloop}
            gl={rendererFactory({ backend, capability })}
            // creates the shadow map; only lights that set `castShadow` use it (plant mode's key light).
            // 'percentage' = PCFShadowMap: R3F's bare `shadows` asks for PCFSoft, removed in three r186
            shadows="percentage"
            // after R3F's own defaults, so the tone mapping / colour space named in createRenderer.ts win
            onCreated={({ gl }) => configureOutput(gl)}
          >
            <RendererLifecycle onDeviceLost={remountCanvas} onActive={setActiveRenderer} />
            <color attach="background" args={[def.background]} />
            {def.fog && <fog attach="fog" args={[def.background, def.fog.near, def.fog.far]} />}

            <Suspense fallback={<WakeOnResolve />}>
              <def.Scene scale={scale} />
            </Suspense>

            <OrbitControls
              makeDefault
              target={camera.target}
              minDistance={camera.minDistance}
              maxDistance={camera.maxDistance}
              maxPolarAngle={camera.maxPolarAngle}
              enableDamping={!reducedMotion}
              dampingFactor={0.08}
              onChange={wake}
            />
            {env && <ModeEnvironment file={env.file} Extras={Extras} />}
            <DepthRange />
            <PostPass spec={def.postFor(scale)} />
            <CanvasLabel label={def.tabs.find((t) => t.id === scale)?.description ?? def.title} />
            <CanvasProbe />
            {frameloop === 'always' && <QualityMonitor />}
            {import.meta.env.DEV && <Stats />}
          </Canvas>
          )}

          <Suspense fallback={null}>
            <def.ViewportOverlay scale={scale} />
          </Suspense>
          {/* session (mode-agnostic): a share link re-growing, save / load messages */}
          {inLesson && (
            <Suspense fallback={null}>
              <LessonRunner />
            </Suspense>
          )}
          <ReplayOverlay />
          <Toasts />
          {DEBUG && <DebugStats />}
        </div>

        {/* Side panels */}
        <aside className="sidebar" id="controls" tabIndex={-1} aria-label={m.shell.controls}>
          {/* the panels' headings are h3: this keeps the outline in order under the page's h1 */}
          <h2 className="sr-only">{m.shell.controls}</h2>
          <Suspense fallback={<div className="panel muted small">{m.chrome.loading(def.title)}</div>}>
            <def.Sidebar scale={scale} />
          </Suspense>
        </aside>
      </main>

      <footer className="footer">
        <span>ford442 / plant-growth-sim</span>
        <span>{def.footer}</span>
        <span className="footer-tools">
          <Shortcuts tabs={def.tabs} keys={def.keys} onScale={setScale} />
          <References />
        </span>
      </footer>
    </div>
  )
}

export default App
