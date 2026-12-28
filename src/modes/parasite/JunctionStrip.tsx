import { MJ_PHASE_DEFS } from '../../simulation/parasite/invasion'
import type { ParasiteWorld } from '../../simulation/parasite/world'
import { PARASITE_GLOSSARY } from '../../content/glossary.parasite'
import { Term } from '../../components/learn/Term'

/** Whichever view is up: the steps of the moving junction, while a parasite is invading. */
export function JunctionStrip({ world }: { world: ParasiteWorld }) {
  const invading = world.agents.find((a) => a.mj)
  if (!invading?.mj) return null
  return (
    <>
      <div className="status-label">
        <Term term={PARASITE_GLOSSARY.movingJunction} />
      </div>
      <div className="mj-steps">
        {Object.values(MJ_PHASE_DEFS)
          .filter((p) => p.duration > 0)
          .map((p) => (
            <div
              key={p.id}
              className={`mj-step ${invading.mj!.phase === p.id ? 'active' : ''}`}
              title={p.note}
            >
              {p.name}
            </div>
          ))}
      </div>
      {invading.mj.failure && <div className="gem-note tone-bad">{invading.mj.failure}</div>}
    </>
  )
}
