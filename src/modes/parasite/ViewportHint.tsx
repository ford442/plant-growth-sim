import { useParasiteStore } from '../../stores/parasiteStore'
import { useSliceViewStore } from '../../stores/sliceViewStore'
import type { ParasiteViewScale } from '../../simulation/scales'
import { pm } from '../../i18n/parasite'

/**
 * In-viewport hint for views that are legitimately empty — the soil before any
 * oocyst has been shed, tissue views during the environmental phase, the
 * cell view before a vacuole exists. Without it an empty scene reads as a bug.
 */
export function ParasiteViewportHint({ scale }: { scale: ParasiteViewScale }) {
  const compartment = useParasiteStore((s) => s.world.compartment)
  const oocysts = useParasiteStore((s) => s.world.oocysts.length)
  const infected = useParasiteStore((s) => s.world.cells.filter((c) => c.pv).length)
  const free = useParasiteStore((s) => s.world.agents.length)
  const cysts = useParasiteStore((s) => s.world.tally.cysts)
  // a stress-test garden is drawn without any cysts in the sim
  const stress = useSliceViewStore((s) => s.stress)

  let hint: string | null = null
  if (scale === 'environment' && oocysts === 0) {
    hint = compartment === 'environment' ? pm.hint.oocystsGone : pm.hint.noOocysts
  } else if ((scale === 'tissue' || scale === 'slice' || scale === 'cell') && compartment === 'environment') {
    hint = pm.hint.noHost
  } else if (scale === 'slice' && cysts === 0 && stress === 0) {
    hint = pm.hint.noCysts
  } else if (scale === 'cell' && infected === 0) {
    hint = free > 0 ? pm.hint.noVacuole : pm.hint.nothing
  }

  if (!hint) return null
  return (
    <div className="viewport-hint">
      <p>{hint}</p>
    </div>
  )
}
