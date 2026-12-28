import { bfdPhase } from '../../simulation/parasite/bfdSwitch'
import { EGRESS_PHASE_LABEL } from '../../simulation/parasite/egress'
import { NICHE_DEFS } from '../../simulation/parasite/hostImmunity'
import type { ParasiteWorld } from '../../simulation/parasite/world'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'
import { pct } from './pct'

/** The cell view: the busiest vacuole in numbers. */
export function CellReadout({ world }: { world: ParasiteWorld }) {
  const infected = world.cells.filter((c) => c.pv)
  const focus = infected.reduce<(typeof infected)[number] | null>(
    (best, c) => (!best || (c.pv?.parasites ?? 0) > (best.pv?.parasites ?? 0) ? c : best),
    null,
  )
  if (!focus?.pv) return null
  return (
    <>
      <div className="status-label">{pm.info.thisVacuole}</div>
      <div className="kv-grid">
        <span>{pm.info.niche}</span>
        <b>{NICHE_DEFS[focus.niche].name}</b>
        <span>{pm.info.parasites}</span>
        <b>
          {focus.pv.parasites} <span className="muted">{pm.info.generation(focus.pv.generations)}</span>
        </b>
        <span>{pm.info.bfdSwitch}</span>
        <b>
          {bfdPhase(focus.pv.bfd)} <span className="muted">{pct(focus.pv.bfd.bfd1)}</span>
        </b>
        <span>{pm.info.vacuolarPh}</span>
        <b>{focus.pv.egress.ph.toFixed(2)}</b>
        <span>{pm.info.egress}</span>
        <b>{EGRESS_PHASE_LABEL[focus.pv.egress.phase]}</b>
        <span>
          <Term term={PARASITE_GLOSSARY.plp1} /> {pm.info.pores}
        </span>
        <b>{Math.floor(focus.pv.egress.pores)}</b>
      </div>
    </>
  )
}
