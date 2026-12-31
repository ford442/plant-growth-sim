import { SPECIES_IDS } from '../../simulation/species'
import { useSimStore } from '../../stores/simStore'
import { SPECIES_EMOJI } from './speciesEmoji'
import { m } from '../../i18n'

export function SpeciesSelector() {
  const species = useSimStore((s) => s.species)
  // replants the focused slot only; the rest of the bed keeps growing
  const replantFocus = useSimStore((s) => s.replantFocus)

  return (
    <div className="species-selector">
      {SPECIES_IDS.map((id) => (
        <button
          key={id}
          className={`species-btn ${species === id ? 'active' : ''}`}
          onClick={() => {
            replantFocus(id)
          }}
          title={m.species[id]}
        >
          <span className="emoji">{SPECIES_EMOJI[id]}</span>
          <span className="label">{m.species[id]}</span>
        </button>
      ))}
    </div>
  )
}
