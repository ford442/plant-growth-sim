/**
 * The campaign: the objectives, modifiers and comparative species in an order,
 * with a briefing for each.
 *
 * It is **data, not a code path**. Every stage names an objective that already
 * exists and a configuration the player could have dialled by hand; clearing one
 * unlocks the next and whatever it carries. Nothing in `stepWorld`, in the
 * objectives or in the views branches on the campaign — the store reads a stage,
 * applies it exactly as it applies a hand-picked objective, and records what has
 * been cleared.
 *
 * That is deliberate: a progression that is a table can be reordered, tested and
 * read, and a run started from the menu behaves identically to the same run
 * started from the campaign.
 */

import type { Modifiers, ParasiteSpeciesId } from './modifiers'
import type { ObjectiveId } from './objectives'

export interface CampaignStage {
  objective: ObjectiveId
  /** What the stage is about, in the mode's voice: mechanism first. */
  briefing: string
  /** Modifiers the stage forces on, over the objective's own. */
  modifiers?: Partial<Modifiers>
  /** The strain the stage is played as. */
  species?: ParasiteSpeciesId
  /** Cleared, these become available in the sidebar. */
  unlocks?: {
    modifiers?: (keyof Modifiers)[]
    species?: ParasiteSpeciesId[]
  }
}

/**
 * Ordered. The arc is: learn the switch, learn the niche, learn that the niche
 * is *for* something, then run the whole cycle, then the knockouts that take a
 * piece of the machine away.
 */
export const CAMPAIGN: readonly CampaignStage[] = [
  {
    objective: 'latentPassage',
    briefing:
      'Replication is easy and it kills. Let the host mount a response, use its own nitric oxide as the ' +
      'stress that opens BFD1 translation, and bank cysts before IRG strips the vacuoles.',
  },
  {
    objective: 'amygdalaGarden',
    briefing:
      'Cysts are not spread evenly. Vyas and colleagues counted about twice the density in amygdalar tissue ' +
      'as elsewhere in the brain. Steer the bradyzoite program there and see what a niche costs.',
    unlocks: { modifiers: ['lockedLatency'] },
  },
  {
    objective: 'fatalAttraction',
    briefing:
      'Now the point of that niche. A rodent with a chronic CNS burden loses its innate aversion to cat ' +
      'odour, and some animals cross into preference. You cannot move the rodent and you cannot call the ' +
      'cat; you can only decide where the cysts go and when to stop replicating. Get carried to a cat.',
    unlocks: { modifiers: ['deltaMic2'] },
  },
  {
    objective: 'completeCycle',
    briefing:
      'The felid gut is the only place meiosis happens. Bradyzoites become merozoites, endopolygeny makes ' +
      'about thirty daughters, gametes fuse, and an oocyst leaves in the faeces — unsporulated, and useless ' +
      'until it has had oxygen and a day.',
    unlocks: { species: ['hhammondi'] },
  },
  {
    objective: 'fullCircle',
    briefing:
      'Close it properly: oocysts from a cat you reached, lying in soil, swallowed by a rodent that was ' +
      'never yours. That is the generation the whole apparatus exists to produce.',
    unlocks: { species: ['ncaninum', 'bbesnoiti'] },
  },
  {
    objective: 'oocystWinter',
    briefing:
      'No host, no metabolism, no choices — a wall and a shelf life. Cool and moist soil is what buys the ' +
      'eighteen months the literature reports.',
    unlocks: { modifiers: ['deltaPlp1'] },
  },
  {
    objective: 'runaway',
    briefing:
      'Last, the machine with a piece removed. Without BFD1 there is no latch, no cyst and nowhere to hide: ' +
      'only the lytic cycle, until the host gives out. Losing is the published phenotype.',
    modifiers: { deltaBfd1: true },
  },
]

export interface CampaignProgress {
  /** Index into `CAMPAIGN` of the stage being played. */
  stage: number
  /** Objectives won, in the order they were won. */
  cleared: ObjectiveId[]
}

export const DEFAULT_CAMPAIGN: CampaignProgress = { stage: 0, cleared: [] }

/** The stage being played, clamped — a saved index past the end reads as the last one. */
export const campaignStage = (p: CampaignProgress): CampaignStage =>
  CAMPAIGN[Math.max(0, Math.min(CAMPAIGN.length - 1, p.stage))]

/** Has this objective been won at some point in this campaign? */
export const isCleared = (p: CampaignProgress, id: ObjectiveId): boolean => p.cleared.includes(id)

/** Stages whose briefing the player has reached, so the screen can list them. */
export const reachedStages = (p: CampaignProgress): CampaignStage[] =>
  CAMPAIGN.filter((s, i) => i <= p.stage || isCleared(p, s.objective))

/**
 * Everything cleared stages have unlocked. The first stage's own objective and
 * *T. gondii* itself are always available; nothing else is until it is earned.
 */
export function unlocked(p: CampaignProgress): { modifiers: Set<keyof Modifiers>; species: Set<ParasiteSpeciesId> } {
  const modifiers = new Set<keyof Modifiers>()
  const species = new Set<ParasiteSpeciesId>(['tgondii'])
  for (const stage of CAMPAIGN) {
    if (!isCleared(p, stage.objective)) continue
    for (const m of stage.unlocks?.modifiers ?? []) modifiers.add(m)
    for (const s of stage.unlocks?.species ?? []) species.add(s)
  }
  return { modifiers, species }
}

/** Objectives the player may start: every cleared one, plus the stage they are on. */
export function availableObjectives(p: CampaignProgress): ObjectiveId[] {
  const out: ObjectiveId[] = []
  for (let i = 0; i < CAMPAIGN.length; i++) {
    const stage = CAMPAIGN[i]
    if (i <= p.stage || isCleared(p, stage.objective)) out.push(stage.objective)
  }
  return out
}

/**
 * Record a win. The stage advances only when the objective the player just won
 * is the one they were on, so replaying an earlier stage for a better run does
 * not skip the campaign forward.
 */
export function clearObjective(p: CampaignProgress, id: ObjectiveId): CampaignProgress {
  const cleared = isCleared(p, id) ? p.cleared : [...p.cleared, id]
  const onThisStage = campaignStage(p).objective === id
  return {
    stage: onThisStage ? Math.min(CAMPAIGN.length - 1, p.stage + 1) : p.stage,
    cleared,
  }
}

/** Is the whole campaign behind the player? */
export const campaignComplete = (p: CampaignProgress): boolean =>
  CAMPAIGN.every((s) => isCleared(p, s.objective))
