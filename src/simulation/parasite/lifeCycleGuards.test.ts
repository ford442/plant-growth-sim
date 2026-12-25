import { describe, expect, it } from 'vitest'
import { COMMIT_THRESHOLD, createBfdState, REACTIVATION_IMMUNITY, type BfdState } from './bfdSwitch'
import {
  INFECTIOUS_CYST_HOURS,
  LIFE_CYCLE,
  nextStage,
  nextTransition,
  replicates,
  TRANSITIONS_FROM,
  type TransitionContext,
  type TransitionId,
} from './lifeCycleGraph'
import { DEFAULT_MODIFIERS } from './modifiers'
import { SPORULATION_MIN_HOURS, type Compartment, type LifeStage } from './stages'

/**
 * Every transition in the life-cycle graph (research §12.1), guard by guard.
 *
 * For each transition: one context where it must fire, then a list of single
 * changes that must each stop it. Flipping one condition at a time is what
 * proves that *every* clause of a guard matters, rather than that some
 * combination happens to be false. The table is keyed by `TransitionId`, so
 * adding a transition without covering it is a compile error here, and the
 * "covers the whole graph" test below catches it at run time too.
 */

type Patch = Partial<TransitionContext>
interface Case {
  from: LifeStage
  /** `null` for a terminal transition — the lineage ends and there is no next stage. */
  to: LifeStage | null
  /** A context in which the transition is allowed. */
  allowed: TransitionContext
  /**
   * Each patch, applied to `allowed`, must block it. A third element names the
   * transition that legitimately fires *instead*: `tissueCyst` is the one stage
   * with two transitions out of it, and which of them wins is itself part of the
   * graph (being eaten beats dying, because being eaten transmits).
   */
  blockedBy: Array<[label: string, patch: Patch, instead?: TransitionId]>
  /** Each patch, applied to `allowed`, must leave it allowed (boundaries, optional inputs). */
  stillAllowedBy?: Array<[label: string, patch: Patch]>
  /** Compartments in which it must never fire, whatever else is true. */
  forbiddenIn: Compartment[]
}

const base = {
  bfd: createBfdState(),
  immunity: 1,
  modifiers: DEFAULT_MODIFIERS,
  hoursInStage: 0,
}
const ctx = (over: Partial<TransitionContext> & Pick<TransitionContext, 'stage' | 'compartment'>): TransitionContext => ({
  ...base,
  ...over,
})

/** BFD state past the commitment threshold, and one with the loop latched. */
const committed: BfdState = { ...createBfdState(), bfd1: COMMIT_THRESHOLD }
const latched: BfdState = { ...createBfdState(), bfd1: 0.9, bfd2: 0.9, locked: true, everLocked: true }

const CASES: Record<TransitionId, Case> = {
  sporulation: {
    from: 'unsporulatedOocyst',
    to: 'sporulatedOocyst',
    allowed: ctx({
      stage: 'unsporulatedOocyst',
      compartment: 'environment',
      hoursInStage: SPORULATION_MIN_HOURS,
      oxygen: 1,
      temperature: 22,
    }),
    blockedBy: [
      ['one hour short of the 1-day minimum', { hoursInStage: SPORULATION_MIN_HOURS - 0.01 }],
      ['no oxygen', { oxygen: 0 }],
      ['oxygen exactly at the 0.2 floor (guard is strict)', { oxygen: 0.2 }],
      ['freezing', { temperature: 4 }],
      ['too hot', { temperature: 45 }],
    ],
    stillAllowedBy: [
      ['just above the oxygen floor', { oxygen: 0.21 }],
      ['just above freezing', { temperature: 4.1 }],
      ['just below the heat limit', { temperature: 44.9 }],
      ['oxygen and temperature unreported (defaults: aerated, 22 °C)', { oxygen: undefined, temperature: undefined }],
    ],
    forbiddenIn: ['intermediateTissue', 'felidGut'],
  },

  excystation: {
    from: 'sporulatedOocyst',
    to: 'sporozoite',
    allowed: ctx({ stage: 'sporulatedOocyst', compartment: 'felidGut', bile: 0.8 }),
    blockedBy: [
      ['no bile salts', { bile: 0 }],
      ['bile exactly at the 0.35 threshold (guard is strict)', { bile: 0.35 }],
      ['bile unreported', { bile: undefined }],
    ],
    stillAllowedBy: [
      ['just above the bile threshold', { bile: 0.36 }],
      ['in an intermediate host gut', { compartment: 'intermediateTissue' }],
    ],
    forbiddenIn: ['environment'],
  },

  sporozoiteToTachyzoite: {
    from: 'sporozoite',
    to: 'tachyzoite',
    allowed: ctx({ stage: 'sporozoite', compartment: 'intermediateTissue', hoursInStage: 6, inVacuole: true }),
    blockedBy: [
      ['not yet in a vacuole', { inVacuole: false }],
      ['vacuole state unknown', { inVacuole: undefined }],
      ['only just invaded (under 6 h)', { hoursInStage: 5.99 }],
    ],
    stillAllowedBy: [['in the felid gut instead', { compartment: 'felidGut' }]],
    forbiddenIn: ['environment'],
  },

  tachyzoiteToBradyzoite: {
    from: 'tachyzoite',
    to: 'bradyzoite',
    allowed: ctx({ stage: 'tachyzoite', compartment: 'intermediateTissue', hoursInStage: 20, bfd: committed }),
    blockedBy: [
      ['BFD1 below the commitment threshold', { bfd: { ...committed, bfd1: COMMIT_THRESHOLD - 0.01 } }],
      ['switch never turned on', { bfd: createBfdState() }],
      ['ΔBFD1 knockout, even with a committed-looking state', { modifiers: { ...DEFAULT_MODIFIERS, deltaBfd1: true } }],
    ],
    stillAllowedBy: [['latched loop, stress since withdrawn', { bfd: latched }]],
    // encystment is gated to the intermediate host (design doc §5.1)
    forbiddenIn: ['felidGut', 'environment'],
  },

  bradyzoiteReactivation: {
    from: 'bradyzoite',
    to: 'tachyzoite',
    allowed: ctx({
      stage: 'bradyzoite',
      compartment: 'intermediateTissue',
      immunity: REACTIVATION_IMMUNITY,
      bfd: latched,
      cystRuptured: true,
    }),
    blockedBy: [
      ['immunity just above the collapse threshold', { immunity: REACTIVATION_IMMUNITY + 0.01 }],
      ['a healthy host', { immunity: 1 }],
      ['terminal latency (Hammondia): the cyst is a dead end', { modifiers: { ...DEFAULT_MODIFIERS, lockedLatency: true } }],
      ['latch held and the wall intact, even with no immunity at all', { immunity: 0, cystRuptured: false }],
      ['latch held and wall state unknown', { immunity: 0, cystRuptured: undefined }],
    ],
    stillAllowedBy: [
      ['latch already unwound, wall not ruptured', { bfd: createBfdState(), cystRuptured: undefined }],
      ['no immunity at all', { immunity: 0 }],
    ],
    forbiddenIn: ['felidGut', 'environment'],
  },

  bradyzoiteToMerozoite: {
    from: 'bradyzoite',
    to: 'merozoite',
    allowed: ctx({ stage: 'bradyzoite', compartment: 'felidGut', hoursInStage: 4 }),
    blockedBy: [['not yet through the first 4 h', { hoursInStage: 3.99 }]],
    stillAllowedBy: [['whatever the host immunity', { immunity: 0 }]],
    forbiddenIn: ['intermediateTissue', 'environment'],
  },

  gametogony: {
    from: 'merozoite',
    to: 'unsporulatedOocyst',
    allowed: ctx({ stage: 'merozoite', compartment: 'felidGut', hoursInStage: 36 }),
    blockedBy: [['schizogony still running (under 36 h)', { hoursInStage: 35.99 }]],
    forbiddenIn: ['intermediateTissue', 'environment'],
  },

  // `hostAlive` is deliberately not stated here: being eaten is a death too, and
  // stating it would let `rodentDeath` answer instead of this guard.
  predation: {
    from: 'tissueCyst',
    to: 'bradyzoite',
    allowed: ctx({
      stage: 'tissueCyst',
      compartment: 'intermediateTissue',
      hoursInStage: INFECTIOUS_CYST_HOURS,
      predated: true,
      cystIntact: true,
    }),
    blockedBy: [
      ['nothing ate the carrier', { predated: false }],
      ['nothing ate the carrier (not stated at all)', { predated: undefined }],
      ['no intact cyst left to be eaten', { cystIntact: false }],
      ['whether there is a cyst is not stated', { cystIntact: undefined }],
      ['the cyst is an hour short of being infectious', { hoursInStage: INFECTIOUS_CYST_HOURS - 0.01 }],
    ],
    stillAllowedBy: [
      ['a cyst that has been latent for months', { hoursInStage: 5000 }],
      ['whatever the host immunity was doing', { immunity: 0 }],
      ['a strain that can never reactivate (Hammondia): carnivory is not reactivation', { modifiers: { ...DEFAULT_MODIFIERS, lockedLatency: true } }],
    ],
    forbiddenIn: ['environment', 'felidGut'],
  },

  rodentDeath: {
    from: 'tissueCyst',
    to: null,
    allowed: ctx({
      stage: 'tissueCyst',
      compartment: 'intermediateTissue',
      hoursInStage: 5000,
      hostAlive: false,
      cystIntact: true,
    }),
    blockedBy: [
      ['the carrier is still alive', { hostAlive: true }],
      ['the carrier’s state is not stated', { hostAlive: undefined }],
      [
        'it was eaten, so carnivory transmits instead of ending the lineage',
        { predated: true, hoursInStage: INFECTIOUS_CYST_HOURS },
        'predation',
      ],
    ],
    stillAllowedBy: [
      ['a carrier that died with no infectious cyst in it', { cystIntact: false }],
      ['a carrier eaten so soon after conversion that nothing could be transmitted', { predated: false, hoursInStage: 1 }],
    ],
    forbiddenIn: ['environment', 'felidGut'],
  },
}

const COMPARTMENT_LIST: Compartment[] = ['environment', 'intermediateTissue', 'felidGut']
const byId = (id: TransitionId) => {
  const t = LIFE_CYCLE.find((x) => x.id === id)
  if (!t) throw new Error(`no transition ${id}`)
  return t
}

describe('life-cycle guards', () => {
  it('has a case for every transition in the graph, and no stray ones', () => {
    expect(Object.keys(CASES).sort()).toEqual(LIFE_CYCLE.map((t) => t.id).sort())
  })

  for (const id of Object.keys(CASES) as TransitionId[]) {
    const c = CASES[id]

    describe(id, () => {
      it(`goes ${c.from} → ${c.to}`, () => {
        const t = byId(id)
        expect(t.from).toBe(c.from)
        expect(t.to).toBe(c.to)
      })

      it('fires when every condition holds', () => {
        expect(byId(id).test(c.allowed)).toBe(true)
        expect(nextTransition(c.allowed)?.id).toBe(id)
        expect(nextStage(c.allowed)).toBe(c.to)
      })

      for (const [label, patch, instead] of c.blockedBy) {
        it(`is blocked by: ${label}`, () => {
          const blocked = { ...c.allowed, ...patch }
          expect(byId(id).test(blocked)).toBe(false)
          if (instead === undefined) {
            // and the graph as a whole agrees: it stays in the same stage
            expect(nextTransition(blocked)).toBeNull()
            expect(nextStage(blocked)).toBe(c.from)
          } else {
            // another transition out of the same stage takes priority
            expect(nextTransition(blocked)?.id).toBe(instead)
          }
        })
      }

      for (const [label, patch] of c.stillAllowedBy ?? []) {
        it(`still fires with: ${label}`, () => {
          expect(nextTransition({ ...c.allowed, ...patch })?.id).toBe(id)
        })
      }

      for (const compartment of c.forbiddenIn) {
        it(`never fires in ${compartment}, however ready the parasite is`, () => {
          const elsewhere = { ...c.allowed, compartment }
          expect(nextTransition(elsewhere)).toBeNull()
          expect(nextStage(elsewhere)).toBe(c.from)
        })
      }

      it('declares exactly the compartments it is allowed in', () => {
        const t = byId(id)
        const open = COMPARTMENT_LIST.filter((k) => !c.forbiddenIn.includes(k))
        expect([...t.compartments].sort()).toEqual([...open].sort())
      })
    })
  }
})

describe('life-cycle graph structure', () => {
  it('lets no two guards compete for the same stage in the same compartment', () => {
    // `nextTransition` takes the first allowed transition, so if two could be
    // open at once the order of LIFE_CYCLE would silently decide the biology.
    // Two transitions may share a compartment only if their guards are exact
    // complements — `predation` and `rodentDeath` are, by construction.
    const choices: Patch[] = []
    for (const predated of [true, false, undefined]) {
      for (const cystIntact of [true, false, undefined]) {
        for (const hostAlive of [true, false, undefined]) {
          for (const hoursInStage of [0, INFECTIOUS_CYST_HOURS - 0.01, INFECTIOUS_CYST_HOURS, 5000]) {
            for (const immunity of [0, 1]) {
              for (const cystRuptured of [true, false, undefined]) {
                choices.push({ predated, cystIntact, hostAlive, hoursInStage, immunity, cystRuptured })
              }
            }
          }
        }
      }
    }

    for (const [stage, outgoing] of Object.entries(TRANSITIONS_FROM)) {
      for (let i = 0; i < outgoing.length; i++) {
        for (let j = i + 1; j < outgoing.length; j++) {
          const shared = outgoing[i].compartments.filter((k) => outgoing[j].compartments.includes(k))
          for (const compartment of shared) {
            for (const patch of choices) {
              const c = ctx({ stage: stage as LifeStage, compartment, bile: 1, oxygen: 1, inVacuole: true, ...patch })
              const both = outgoing[i].test(c) && outgoing[j].test(c)
              expect(both, `${stage} in ${compartment}: ${outgoing[i].id} and ${outgoing[j].id} both open at ${JSON.stringify(patch)}`).toBe(false)
            }
          }
        }
      }
    }
  })

  it('indexes every transition by its source stage', () => {
    const indexed = Object.values(TRANSITIONS_FROM).flat()
    expect(indexed.map((t) => t.id).sort()).toEqual(LIFE_CYCLE.map((t) => t.id).sort())
    for (const [stage, list] of Object.entries(TRANSITIONS_FROM)) {
      expect(list.every((t) => t.from === stage)).toBe(true)
    }
  })

  it('closes the heteroxenous loop: a sporozoite can reach every stage and come back', () => {
    const reach = (start: LifeStage) => {
      const seen = new Set<LifeStage>()
      const queue: LifeStage[] = [start]
      while (queue.length) {
        const s = queue.shift()!
        for (const t of TRANSITIONS_FROM[s] ?? []) {
          // a terminal transition leads nowhere, so it adds nothing to the reach set
          if (t.to !== null && !seen.has(t.to)) {
            seen.add(t.to)
            queue.push(t.to)
          }
        }
      }
      return seen
    }
    const fromSporozoite = reach('sporozoite')
    expect([...fromSporozoite].sort()).toEqual(
      ['bradyzoite', 'merozoite', 'sporozoite', 'sporulatedOocyst', 'tachyzoite', 'unsporulatedOocyst'].sort(),
    )
    // sporozoite is in its own reach set, i.e. the cycle really is a cycle
    expect(fromSporozoite.has('sporozoite')).toBe(true)
  })

  it('lets a tissue cyst out only by what happens to the animal around it', () => {
    // It is a structure, not a cell: nothing it does by itself gets it out. The
    // two ways out are both events in the host's life — being eaten, or dying —
    // which is the whole reason the behavioural layer exists (research §11A).
    expect(TRANSITIONS_FROM.tissueCyst?.map((t) => t.id)).toEqual(['predation', 'rodentDeath'])
    for (const compartment of COMPARTMENT_LIST) {
      // every environmental cue turned up to maximum, and the carrier untouched
      expect(
        nextTransition(ctx({ stage: 'tissueCyst', compartment, hoursInStage: 1e6, bile: 1, oxygen: 1, immunity: 0 })),
      ).toBeNull()
    }
  })

  it('prefers carnivory to death: a carrier that is eaten transmits rather than ending the lineage', () => {
    const eaten = ctx({
      stage: 'tissueCyst',
      compartment: 'intermediateTissue',
      hoursInStage: INFECTIOUS_CYST_HOURS,
      predated: true,
      cystIntact: true,
      hostAlive: false,
    })
    expect(nextTransition(eaten)?.id).toBe('predation')
    expect(nextStage(eaten)).toBe('bradyzoite')
    // the same death with nothing infectious in it is terminal
    const empty = { ...eaten, cystIntact: false }
    expect(nextTransition(empty)?.id).toBe('rodentDeath')
    expect(nextStage(empty)).toBeNull()
  })

  it('walks the full cycle when each guard is satisfied in turn', () => {
    // sporulated oocyst → sporozoite → tachyzoite → bradyzoite → merozoite → oocyst
    const steps: TransitionId[] = [
      'excystation',
      'sporozoiteToTachyzoite',
      'tachyzoiteToBradyzoite',
      'bradyzoiteToMerozoite',
      'gametogony',
      'sporulation',
    ]
    let stage: LifeStage = 'sporulatedOocyst'
    for (const id of steps) {
      const c = CASES[id]
      expect(stage).toBe(c.from)
      const next = nextStage(c.allowed)
      expect(next).toBe(c.to)
      if (next === null) throw new Error(`${id} is terminal and cannot be part of the loop`)
      stage = next
    }
    expect(stage).toBe('sporulatedOocyst')
  })
})

describe('which stages replicate', () => {
  it('replicates a tachyzoite only inside a vacuole', () => {
    expect(replicates('tachyzoite', true)).toBe(true)
    expect(replicates('tachyzoite', false)).toBe(false)
  })

  it('replicates bradyzoites and merozoites regardless of vacuole', () => {
    for (const inVacuole of [true, false]) {
      expect(replicates('bradyzoite', inVacuole)).toBe(true)
      expect(replicates('merozoite', inVacuole)).toBe(true)
    }
  })

  it('never replicates sessile or non-dividing stages', () => {
    for (const stage of ['sporozoite', 'tissueCyst', 'unsporulatedOocyst', 'sporulatedOocyst'] as const) {
      expect(replicates(stage, true)).toBe(false)
      expect(replicates(stage, false)).toBe(false)
    }
  })
})
