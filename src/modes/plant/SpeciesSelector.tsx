import { useSimStore, type SpeciesId } from '../../stores/simStore'
import { m } from '../../i18n'

const SPECIES: { id: SpeciesId; label: string; emoji: string }[] = [
  { id: 'sunflower', label: m.species.sunflower, emoji: '🌻' },
  { id: 'oak', label: m.species.oak, emoji: '🌳' },
  { id: 'rose', label: m.species.rose, emoji: '🌹' },
  { id: 'fern', label: m.species.fern, emoji: '🪴' },
  { id: 'bamboo', label: m.species.bamboo, emoji: '🎍' },
  { id: 'ivy', label: m.species.ivy, emoji: '🌿' },
]

export function SpeciesSelector() {
  const species = useSimStore((s) => s.species)
  // replants the focused slot only; the rest of the bed keeps growing
  const replantFocus = useSimStore((s) => s.replantFocus)

  return (
    <div className="species-selector">
      {SPECIES.map((sp) => (
        <button
          key={sp.id}
          className={`species-btn ${species === sp.id ? 'active' : ''}`}
          onClick={() => {
            replantFocus(sp.id)
          }}
          title={sp.label}
        >
          <span className="emoji">{sp.emoji}</span>
          <span className="label">{sp.label}</span>
        </button>
      ))}
    </div>
  )
}
