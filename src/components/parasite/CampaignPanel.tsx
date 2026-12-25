/**
 * The campaign screen: the briefing for the stage the player is on, the stages
 * behind them, and what those unlocked.
 *
 * It renders `parasite/campaign.ts` and nothing else. Starting a stage goes
 * through `startCampaignStage`, which applies it exactly the way the objective
 * picker applies a hand-chosen objective — so a run started here and the same run
 * started from the menu are the same run.
 */

import {
  CAMPAIGN,
  campaignComplete,
  campaignStage,
  isCleared,
  unlocked,
} from '../../simulation/parasite/campaign'
import { MODIFIER_DEFS, PARASITE_SPECIES } from '../../simulation/parasite/modifiers'
import { OBJECTIVES } from '../../simulation/parasite/objectives'
import { useParasiteStore } from '../../stores/parasiteStore'

export function CampaignPanel() {
  const campaign = useParasiteStore((s) => s.campaign)
  const objective = useParasiteStore((s) => s.objective)
  const start = useParasiteStore((s) => s.startCampaignStage)

  const behaviourOn = useParasiteStore((s) => s.config.behaviour)
  const stage = campaignStage(campaign)
  const def = OBJECTIVES[stage.objective]
  // "Running" means the stage's whole set-up is in place, not just that its
  // objective is selected: a player who switched the arena off mid-stage needs
  // to be able to put it back, and Reset keeps the current config.
  const running = objective === stage.objective && (def.behaviour !== true || behaviourOn)
  const won = unlocked(campaign)
  const done = campaignComplete(campaign)

  return (
    <section className="panel campaign-panel">
      <h2>Campaign</h2>

      <ol className="objective-chips">
        {CAMPAIGN.map((s, i) => {
          const cleared = isCleared(campaign, s.objective)
          const current = s.objective === stage.objective
          const reached = i <= campaign.stage || cleared
          return (
            <li
              key={s.objective}
              className={`chip ${cleared ? 'cleared' : ''} ${current ? 'current' : ''} ${reached ? '' : 'locked'}`}
              title={reached ? OBJECTIVES[s.objective].brief : 'Clear the stages before this one to unlock it.'}
            >
              {cleared ? '✓ ' : reached ? '' : '🔒 '}
              {OBJECTIVES[s.objective].name}
            </li>
          )
        })}
      </ol>

      <article className="briefing">
        <h3>
          {done ? 'Campaign complete' : `Stage ${campaign.stage + 1} of ${CAMPAIGN.length}`} — {def.name}
        </h3>
        <p className="gem-blurb">{stage.briefing}</p>
        <p className="objective-how">{def.how}</p>
        {stage.species && stage.species !== 'tgondii' && (
          <p className="objective-how">Played as {PARASITE_SPECIES[stage.species].name}.</p>
        )}
        <button
          className="btn primary"
          type="button"
          onClick={start}
          disabled={running}
          title={
            running
              ? 'This stage is already running — use Reset in the simulation panel to start it again.'
              : 'Start this stage with its modifiers, strain and the layers it needs.'
          }
        >
          {running ? 'Running' : 'Start this stage'}
        </button>
      </article>

      <h3>Unlocked</h3>
      {won.modifiers.size === 0 && won.species.size <= 1 ? (
        <p className="objective-how">Nothing yet. Each stage you clear opens a knockout or a comparative species.</p>
      ) : (
        <div className="tissue-legend">
          {MODIFIER_DEFS.filter((m) => won.modifiers.has(m.id)).map((m) => (
            <div className="tissue-legend-row" key={m.id} title={m.effect}>
              <b>{m.name}</b>
              <span>{m.gene}</span>
            </div>
          ))}
          {[...won.species]
            .filter((id) => id !== 'tgondii')
            .map((id) => (
              <div className="tissue-legend-row" key={id} title={PARASITE_SPECIES[id].mechanic}>
                <b>{PARASITE_SPECIES[id].short}</b>
                <span>{PARASITE_SPECIES[id].definitiveHost}</span>
              </div>
            ))}
        </div>
      )}

      <p className="objective-how">
        Stage 3 turns on the behavioural layer, which is the one part of this mode that models an effect on a host's
        behaviour rather than its cells. The rodent phenotype it draws is well replicated; its mechanism is not settled,
        and claims about human behaviour are contested — the mode makes none. The Field panel and research §11A give the
        citations and say which numbers are measured and which are invented.
      </p>
    </section>
  )
}
