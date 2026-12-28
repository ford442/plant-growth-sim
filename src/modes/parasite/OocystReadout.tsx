import type { ParasiteWorld } from '../../simulation/parasite/world'
import { pm } from '../../i18n/parasite'

/** The soil view: what is lying in it. */
export function OocystReadout({ world }: { world: ParasiteWorld }) {
  return (
    <div className="kv-grid">
      <span>{pm.info.oocystsTracked}</span>
      <b>{world.oocysts.length}</b>
      <span>{pm.info.sporulated}</span>
      <b>{world.tally.sporulatedOocysts}</b>
      <span>{pm.info.oldestShelf}</span>
      <b>
        {(
          Math.max(0, ...world.oocysts.filter((o) => o.sporulated).map((o) => o.shelfHours)) / 24
        ).toFixed(0)}{' '}
        d
      </b>
      <span>{pm.info.shed}</span>
      <b>{world.tally.oocystsShed.toLocaleString()}</b>
    </div>
  )
}
