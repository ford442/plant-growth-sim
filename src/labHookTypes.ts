/** What `?e2e=1` puts on `window.__lab` (`labHook.ts`). Types only: the browser tests import this. */
export interface LabHook {
  /** The renderer the canvas really got (`describeRenderer`), null before it exists. */
  renderer: () => string | null
  /** The depth buffer it got (`describeDepth`), null before it exists. */
  depth: () => string | null
  /** Frames rendered since the page loaded. */
  frames: () => number
  /** The render loop is asleep: on demand, with no frame queued. */
  idle: () => boolean
  /** Name of the environment map lighting the scene, `sky` for the one baked from the simulated sky. */
  environment: () => string | null
  /** Advance every simulation by this many seconds at 1× (1 day/s), in identical steps, then pause. */
  run: (seconds: number) => void
  /** Fixed plant steps taken. */
  steps: () => number
  /** A PNG of the 3D view, as a data URL. */
  capture: () => Promise<string>
}

declare global {
  interface Window {
    __lab?: LabHook
  }
}
