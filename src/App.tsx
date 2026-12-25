import { Suspense, useCallback, useEffect, useState } from 'react'
import { Canvas } from '@react-three/fiber'
import { OrbitControls, Environment, Stats } from '@react-three/drei'
import { ScaleTabs } from './components/ScaleTabs'
import { ModeSwitch } from './components/ModeSwitch'
import { SimClock } from './components/SimClock'
import { DebugStats } from './components/DebugStats'
import { ReplayOverlay } from './components/ReplayOverlay'
import { Toasts } from './components/Toasts'
import { RendererLifecycle, backendForMode, configureOutput, rendererFactory, useGraphicsCapability } from './rendering'
import { CanvasProbe } from './rendering/CanvasProbe'
import { QualityMonitor } from './rendering/QualityMonitor'
import { QUALITY } from './rendering/quality'
import { wake } from './rendering/renderDemand'
import { useFrameloop } from './rendering/useFrameloop'
import { envUrl } from './modes/environment'
import { MODES } from './modes/registry'
import type { SimMode } from './stores/modeStore'
import { useModeStore } from './stores/modeStore'
import { useQualityStore } from './stores/qualityStore'
import { useRendererStore } from './stores/rendererStore'
import './App.css'

/** `?debug=1`: frame statistics over the viewport (and, in parasite mode, its tuning panel). */
const DEBUG = typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('debug')

/** Mounted as a Suspense fallback: what was waited for gets frames to appear in, even while paused. */
function WakeOnResolve() {
  useEffect(() => wake, [])
  return null
}

/** Each mode remembers its own view scale while another mode is showing. */
const initialScales = () =>
  Object.fromEntries(Object.values(MODES).map((m) => [m.id, m.defaultScale])) as Record<SimMode, string>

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
  const [scales, setScales] = useState(initialScales)
  const scale = scales[mode]
  const setScale = (next: string) => {
    setScales((all) => ({ ...all, [mode]: next }))
    wake()
  }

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

      <div className="main">
        {/* 3D Viewport */}
        {/* any hand on the viewport wakes a sleeping scene (views pick and hover in their frame callbacks) */}
        <div className="viewport" onPointerMove={wake} onPointerDown={wake} onWheel={wake}>
          {capability && (
          <Canvas
            // the `gl` factory only runs when the Canvas is created, so a backend change remounts it
            key={`${canvasKey}:${backend}`}
            camera={{ position: [0, 4, 8], fov: 45 }}
            // MSAA plus a 2x framebuffer is costly for dense plant geometry.
            dpr={[1, maxDpr]}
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
              enableDamping
              dampingFactor={0.08}
              onChange={wake}
            />
            {env && <Environment files={envUrl(env.file)}>{Extras && <Extras />}</Environment>}
            <CanvasProbe />
            {frameloop === 'always' && <QualityMonitor />}
            {import.meta.env.DEV && <Stats />}
          </Canvas>
          )}

          <Suspense fallback={null}>
            <def.ViewportOverlay scale={scale} />
          </Suspense>
          {/* session (mode-agnostic): a share link re-growing, save / load messages */}
          <ReplayOverlay />
          <Toasts />
          {DEBUG && <DebugStats />}
        </div>

        {/* Side panels */}
        <aside className="sidebar">
          <Suspense fallback={<div className="panel muted small">Loading {def.title}…</div>}>
            <def.Sidebar scale={scale} />
          </Suspense>
        </aside>
      </div>

      <footer className="footer">
        <span>ford442 / plant-growth-sim</span>
        <span>{def.footer}</span>
      </footer>
    </div>
  )
}

export default App
