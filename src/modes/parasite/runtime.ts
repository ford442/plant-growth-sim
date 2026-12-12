import { registerModeTicker } from '../../stores/clockDriver'
import { useLyticStore } from '../../stores/lyticStore'
import { useParasiteStore } from '../../stores/parasiteStore'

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
