import { wakeOnChange } from '../../rendering/renderDemand'
import { registerModeTicker } from '../../stores/clockDriver'
import { useLyticStore } from '../../stores/lyticStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { useFieldViewStore } from '../../stores/fieldViewStore'
import { useSliceViewStore } from '../../stores/sliceViewStore'
// the parasite part of a session save registers with the chunk (and applies a save read before it loaded)
import './persist'

/**
 * Parasite mode's seat on the shared clock. `clockDriver` cannot import the parasite stores (that
 * would put the whole parasite world back in the first load), so this module, loaded with the
 * mode's chunk (`ParasiteMode.tsx` imports it), hands it a ticker.
 *
 * The parasite stores run their own fixed step (`parasite/fixedStep.ts`) from the clamped frame.
 * While the single-cell lytic sandbox is showing it ticks *instead of* the parasite world (an
 * objective resolving off-screen would otherwise pause the shared clock under it).
 */
export function tickParasiteMode(clampedDt: number): void {
  if (useLyticStore.getState().active) useLyticStore.getState().tick(clampedDt)
  else useParasiteStore.getState().tick(clampedDt)
}

registerModeTicker('parasite', tickParasiteMode)
// a paused parasite scene renders again when one of these changes (the chunk stays loaded)
wakeOnChange(useParasiteStore, useLyticStore, useSliceViewStore, useFieldViewStore)
