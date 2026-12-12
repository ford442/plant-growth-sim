import { lazy, type ComponentType } from 'react'
import type { ModeDefinition, ScaleProps } from './types'

/** What a mode's entry module (`GemMode.tsx`, `ParasiteMode.tsx`) exports: the four per-mode components. */
export interface ModeViews<S extends string> {
  Selector: ComponentType
  Scene: ComponentType<ScaleProps<S>>
  Sidebar: ComponentType<ScaleProps<S>>
  ViewportOverlay: ComponentType<ScaleProps<S>>
}

/**
 * The lazy half of a {@link ModeDefinition}, from one dynamic import of the mode's entry module.
 * All four components share that one `import()`, so the mode is one chunk (plus whatever Vite
 * shares with another chunk), fetched once, whichever of them renders first. `preload` starts the
 * fetch early without rendering anything.
 */
export function lazyViews<S extends string>(
  load: () => Promise<ModeViews<S>>,
): Pick<ModeDefinition<S>, 'Selector' | 'Scene' | 'Sidebar' | 'ViewportOverlay' | 'preload'> {
  return {
    Selector: lazy(() => load().then((m) => ({ default: m.Selector }))),
    Scene: lazy(() => load().then((m) => ({ default: m.Scene }))),
    Sidebar: lazy(() => load().then((m) => ({ default: m.Sidebar }))),
    ViewportOverlay: lazy(() => load().then((m) => ({ default: m.ViewportOverlay }))),
    preload: () => {
      void load()
    },
  }
}
