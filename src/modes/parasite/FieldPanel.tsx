/**
 * The Field view's sidebar: what is drawn, what it means, and the content note.
 *
 * The note is not decoration. The rodent phenotype this view shows is well
 * replicated and the human claims made about it are not, and the mode's framing
 * (`docs/design/parasite-mode.md` §1) is mechanism-first and honest about
 * evidence. Saying so in one short paragraph, where the mechanic is, is cheaper
 * than any amount of hedging elsewhere.
 */

import { ARENA_SIZE } from '../../simulation/parasite/behaviour/arena'
import { AMYGDALA_WEIGHT, BEHAVIOUR_MIN_BRADYZOITES } from '../../simulation/parasite/behaviour/manipulation'
import { ARENA_CATS, ARENA_RODENTS } from '../../simulation/parasite/behaviour/state'
import { useFieldViewStore } from '../../stores/fieldViewStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { DRAW_SCALE, FIELD_PALETTE } from './field/palette'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'
import { pm } from '../../i18n/parasite'

const KEY: { color: string; label: string }[] = [
  { color: FIELD_PALETTE.alert, label: pm.field.key.alert },
  { color: FIELD_PALETTE.manipulated, label: pm.field.key.manipulated },
  { color: FIELD_PALETTE.attracted, label: pm.field.key.attracted },
  { color: FIELD_PALETTE.sheltering, label: pm.field.key.sheltering },
  { color: FIELD_PALETTE.felid, label: pm.field.key.felid },
  { color: FIELD_PALETTE.hunting, label: pm.field.key.hunting },
  { color: FIELD_PALETTE.focal, label: pm.field.key.focal },
]

export function FieldPanel() {
  const showOdour = useFieldViewStore((s) => s.showOdour)
  const showVectors = useFieldViewStore((s) => s.showVectors)
  const setShowOdour = useFieldViewStore((s) => s.setShowOdour)
  const setShowVectors = useFieldViewStore((s) => s.setShowVectors)
  const stats = useFieldViewStore((s) => s.stats)
  const on = useParasiteStore((s) => s.config.behaviour)
  const setBehaviour = useParasiteStore((s) => s.setBehaviour)

  return (
    <section className="panel field-panel">
      <h2>{pm.field.heading}</h2>

      <label className="toggle">
        <input type="checkbox" checked={on} onChange={(e) => setBehaviour(e.target.checked)} />
        <span>{pm.field.layer}</span>
      </label>
      <p className="objective-how">{pm.field.offNote}</p>

      {on && (
        <>
          <label className="toggle">
            <input type="checkbox" checked={showOdour} onChange={(e) => setShowOdour(e.target.checked)} />
            <span>{pm.field.odour}</span>
          </label>
          <label className="toggle">
            <input type="checkbox" checked={showVectors} onChange={(e) => setShowVectors(e.target.checked)} />
            <span>{pm.field.vectors}</span>
          </label>

          <div className="kv-grid">
            <span>{pm.field.rodents}</span>
            <b>
              {pm.field.rodentsValue(stats.rodents, stats.infected)}
            </b>
            <span>{pm.field.cats}</span>
            <b>{stats.cats}</b>
            <span>{pm.field.taken}</span>
            <b>{stats.predations}</b>
          </div>

          <div className="tissue-legend">
            {KEY.map((k) => (
              <div className="tissue-legend-row" key={k.label}>
                <span className="swatch round" style={{ background: k.color }} />
                <span>{k.label}</span>
              </div>
            ))}
          </div>

          <p className="objective-how">
            The ground is to scale — {ARENA_SIZE} m across, with a {ARENA_RODENTS}-rodent population and {ARENA_CATS}{' '}
            cats by default. The animals are not: they are drawn {DRAW_SCALE}× life size, because a 20 cm rodent on a{' '}
            {ARENA_SIZE} m field is two thousandths of the view.
          </p>

          <h3>How it works</h3>
          <p className="objective-how">
            A rodent senses only two things: the odour field, and a cat close enough to see. Both terms are multiplied
            by one number — its aversion — so the same steering that runs it <em>away</em> carries it <em>toward</em> the
            cat once that number goes negative. The cysts do not make the cat faster. They take away the reason to run.
          </p>
          <p className="objective-how">
            Aversion falls with CNS cysts that have passed {BEHAVIOUR_MIN_BRADYZOITES} bradyzoites — a chronic burden,
            not a fresh conversion — and an amygdala cyst counts {AMYGDALA_WEIGHT}× one elsewhere in the brain. It never
            rises again, even if the cysts are cleared.
          </p>

          <h3>On the evidence</h3>
          <p className="term-line">
            <Term term={PARASITE_GLOSSARY.catAttraction} />
          </p>
          <p className="objective-how">
            Infected rodents losing their aversion to cat odour is well replicated (Berdoy et al. 2000; Vyas et al.
            2007), and the amygdala really does carry about twice the cyst density of other brain regions. The
            mechanism is not settled — it may be a cat-specific effect or a general loss of caution from
            neuroinflammation — and the dose–response curve here is an invention, marked as such in the code. Claims
            about <em>human</em> behaviour are contested and this mode makes none: there are no people in this arena.
            See <code>docs/research/toxoplasma-gondii-parameters.md</code> §11A.
          </p>
        </>
      )}
    </section>
  )
}
