import type { ComponentType } from 'react'
import type { PostSpec } from '../rendering/post/settings'
import type { SimMode } from '../stores/modeStore'

/** One scale tab: what the header shows and the id the mode's `Scene` receives. */
export interface TabDef<T extends string> {
  id: T
  label: string
  icon: string
  /** What the 3D view shows on this tab: the canvas's accessible name. */
  description: string
}

/** What the shell hands every per-mode component: the view scale the tabs have selected. */
export interface ScaleProps<S extends string> {
  scale: S
}

/** What the shell feeds `<OrbitControls>` for the active view. */
export interface CameraLimits {
  target: [number, number, number]
  minDistance: number
  maxDistance: number
  /** Radians from straight up; π lets the camera go under the subject. */
  maxPolarAngle: number
}

export interface FogSpec {
  near: number
  far: number
}

/** Image-based lighting: a self-hosted map from `public/env/`, plus optional extras baked into it. */
export interface EnvironmentSpec {
  /** File name inside `public/env/` (resolved by `envUrl`). Never a drei preset: those load from a CDN. */
  file: string
  /** drei `<Lightformer>`s etc., rendered into the environment map only (not the scene). */
  Extras?: ComponentType
  /**
   * Skip `Extras` on the node (WebGPU) renderer: drei's Environment children go through a cube
   * camera that its WebGL2 backend rejects (GL_INVALID_OPERATION).
   */
  extrasClassicOnly?: boolean
}

/**
 * Everything the shell (`App.tsx`) knows about a simulation mode. The shell renders the active
 * definition and never asks which mode it is: chrome, tabs, lights + viewer, camera limits,
 * background, fog, environment, sidebar and viewport overlay all come from here.
 *
 * `S` is the mode's own scale union (`ViewScale`, `GemViewScale`, …). A definition is authored
 * against it and goes through {@link defineMode}, so the registry can hold all of them.
 *
 * Only plant mode's `Selector` / `Scene` / `Sidebar` / `ViewportOverlay` are imported statically
 * (first paint). The other modes' are `React.lazy` wrappers over one dynamic `import()` each, so
 * Vite emits a chunk per mode and a plant-only session never downloads it — keep it that way:
 * `modes.test.ts` fails if `App.tsx` can statically reach a lazy mode's code.
 */
export interface ModeDefinition<S extends string = string> {
  id: SimMode
  /** Mode switch button. */
  switchLabel: string
  /** Header and mode switch glyph. */
  icon: string
  title: string
  subtitle: string
  /** Footer line (the model's one-line summary). */
  footer: string

  tabs: readonly TabDef<S>[]
  defaultScale: S

  /** Header picker: species, gemstone, parasite species. Renders nothing outside its mode. */
  Selector: ComponentType
  /** Inside `<Canvas>`: lights + viewer + camera rig. Everything the 3D view needs but the controls and environment. */
  Scene: ComponentType<ScaleProps<S>>
  /** The right-hand column: `SimControls` first, then the mode's panels. */
  Sidebar: ComponentType<ScaleProps<S>>
  /** HTML over the viewport: the HUD strip, game layer, scale bars. */
  ViewportOverlay: ComponentType<ScaleProps<S>>

  /** Keys of its own, for the cheat sheet: what to press, and what it does. The mode binds them itself. */
  keys?: readonly (readonly [key: string, what: string])[]

  cameraFor: (scale: S) => CameraLimits
  /** Canvas clear colour; the fog fades to it. */
  background: string
  fog: FogSpec | null
  environment: EnvironmentSpec | null
  /** Ambient occlusion and bloom that suit a view; null for a flat or a data view. The same object every time for the same scale. */
  postFor: (scale: S) => PostSpec | null

  /** Start fetching this mode's chunk (mode switch hover / focus). A no-op for an eager mode. */
  preload: () => void
}

/**
 * Register a definition. The one cast in the registry: `ModeDefinition<ViewScale>` is not
 * assignable to `ModeDefinition<string>` (its components take the narrower prop), but the shell
 * only ever passes a mode a scale taken from that mode's own `tabs`, so it is sound.
 */
export function defineMode<S extends string>(def: ModeDefinition<S>): ModeDefinition {
  return def as unknown as ModeDefinition
}
