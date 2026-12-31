import { m } from '../../../i18n'
import { toolsText as t } from '../../../i18n/tools'
import { SPECIES_IDS, type SpeciesId } from '../../../simulation/species'
import { newStroke, useSimStore } from '../../../stores/simStore'
import { useToolStore } from '../../../stores/toolStore'
import { fell, sowAt, sownSpecies, water } from './act'
import { roomBeside } from './spots'

const focused = () => {
  const { plot, focusId } = useSimStore.getState()
  return plot.find((p) => p.id === focusId)
}

function sowBeside() {
  const at = focused()
  const spot = at && roomBeside(useSimStore.getState().plot, at)
  if (spot) sowAt(spot)
  else useToolStore.getState().say(t.noRoom)
}

function waterIt() {
  const at = focused()
  if (!at) return
  water(at, newStroke())
  useToolStore.getState().say(t.watered)
}

/** The garden tools without a pointer: each does its work at the plant picked in the bed list. */
export function BedActions() {
  const shared = useSimStore((s) => s.ecosystem !== null)
  const setEcosystem = useSimStore((s) => s.setEcosystem)
  const species = useSimStore((s) => s.species)
  const focusId = useSimStore((s) => s.focusId)
  const alone = useSimStore((s) => s.plot.length < 2)
  const picked = useToolStore((s) => s.species)
  const setSpecies = useToolStore((s) => s.setSpecies)

  if (!shared) {
    return (
      <div className="bed-actions">
        <p className="bed-hint">{t.apart}</p>
        <button type="button" className="btn" onClick={() => setEcosystem(true)}>
          {t.share}
        </button>
      </div>
    )
  }
  return (
    <div className="bed-actions" role="group" aria-label={t.bed.label(m.explain.plant.name[species])}>
      <div className="btn-row">
        <button type="button" className="btn" onClick={waterIt}>
          💧 {t.bed.water}
        </button>
        <button type="button" className="btn" disabled={alone} title={alone ? t.lastOne : t.bed.fellTitle} onClick={() => fell(focusId)}>
          🪓 {t.bed.fell}
        </button>
      </div>
      <div className="btn-row">
        <button type="button" className="btn" onClick={sowBeside}>
          🌱 {t.bed.sow}
        </button>
        <select aria-label={t.sows} value={sownSpecies(picked, species)} onChange={(e) => setSpecies(e.target.value as SpeciesId)}>
          {SPECIES_IDS.map((id) => (
            <option key={id} value={id}>
              {m.species[id]}
            </option>
          ))}
        </select>
      </div>
    </div>
  )
}
