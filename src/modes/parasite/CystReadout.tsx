import { NICHES, NICHE_DEFS } from '../../simulation/parasite/hostImmunity'
import { MATURE_CYST_BRADYZOITES, type ParasiteWorld } from '../../simulation/parasite/world'
import { pm } from '../../i18n/parasite'

/** The tissue views: cysts by niche. */
export function CystReadout({ world }: { world: ParasiteWorld }) {
  return (
    <>
      <div className="status-label">{pm.info.cystsByNiche}</div>
      <div className="habit-list">
        {NICHES.map((id) => (
          <div key={id} className="habit-row">
            <span className="swatch" style={{ background: NICHE_DEFS[id].color }} />
            <span className="habit-name">{NICHE_DEFS[id].name}</span>
            <span className="habit-pct">{world.tally.cystsByNiche[id]}</span>
          </div>
        ))}
      </div>
      <div className="gem-note">{pm.info.matureAt(MATURE_CYST_BRADYZOITES)}</div>
    </>
  )
}
