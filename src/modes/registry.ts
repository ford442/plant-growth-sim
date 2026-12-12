import type { SimMode } from '../stores/modeStore'
import { gemMode } from './gem'
import { parasiteMode } from './parasite'
import { plantMode } from './plant'
import type { ModeDefinition } from './types'

/**
 * Every simulation mode, by id. Typed on {@link SimMode}, so a mode id without an entry here is a
 * compile error. This is the whole surface the shell reads: add a mode by adding
 * `src/modes/<name>/` and one line below (see "Adding a mode" in AGENTS.md).
 */
export const MODES = {
  plant: plantMode,
  gem: gemMode,
  parasite: parasiteMode,
} satisfies Record<SimMode, ModeDefinition>

/** In mode-switch order. */
export const MODE_LIST: readonly ModeDefinition[] = Object.values(MODES)
