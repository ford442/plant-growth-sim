/**
 * Cyst load → cat-odour aversion. The one place the sim makes a claim about
 * behaviour, and the place to read before changing any of it.
 *
 * Research: `docs/research/toxoplasma-gondii-parameters.md` §11A, which carries
 * the citations and a confidence tag for every number repeated here. In short:
 *
 *  - Infected rodents lose their innate aversion to cat odour, and some show a
 *    positive preference (Berdoy, Webster & Macdonald 2000) — **measured**.
 *  - Amygdalar tissue carries ~0.16 cysts·mm⁻³ against ~0.10 brain-wide, i.e.
 *    about 2× enrichment, with **no** significant medial/basolateral difference
 *    (Vyas et al. 2007) — **measured**. The sim therefore treats the amygdala as
 *    one weighted niche and never claims a medial predilection.
 *  - Cysts are present in every region examined, so the phenotype is not
 *    amygdala-only: CNS cysts anywhere contribute — **measured**.
 *  - The loss can outlast clearance of the parasite (Ingram et al. 2013) —
 *    **contested**, and the reason the response below is a one-way ratchet.
 *
 * What is **not** in the literature is a dose–response curve: no paper reports
 * "n amygdala cysts → m % aversion". The *shape* here — a Hill curve that
 * saturates early, because the phenotype appears at chronic low densities rather
 * than at high acute load — is a reading of those four facts, and every one of
 * its constants is `// TUNING` (§11A.4).
 *
 * Human behaviour is deliberately absent. §11A.6 records why: the human evidence
 * is contested, and a sim-game is the wrong place to overstate it.
 */

import type { NicheId } from '../hostImmunity'
import type { Cyst } from '../model'

/**
 * Weight of an amygdala cyst against a cyst elsewhere in the CNS.
 * DERIVED from Vyas 2007: 0.16 / 0.10 ≈ 1.6 (§11A.3).
 */
export const AMYGDALA_WEIGHT = 1.6

/** Niches that are CNS, and so count toward the phenotype at all. */
export const CNS_NICHES: NicheId[] = ['cnsCortex', 'cnsAmygdala']

/**
 * Bradyzoites a cyst needs before it counts toward the phenotype. TUNING.
 *
 * It is not 2 — the count a cyst starts at — because the reported phenotype is a
 * **chronic** one (§11A.4): it appears at low densities of established cysts,
 * not the moment a vacuole converts. 32 bradyzoites is a cyst of about 20 µm
 * through `cystDiameter`, days old rather than hours. Keeping the threshold here
 * rather than in the arena is what stops a rodent losing its fear before it is
 * carrying anything a predator could use.
 */
export const BEHAVIOUR_MIN_BRADYZOITES = 32

/**
 * Weighted CNS cysts at which aversion is half gone. TUNING — the phenotype is
 * reported at chronic, *low* burdens, so the curve has to bend early; two
 * well-formed CNS cysts is the smallest load that reads as "chronic" in this sim.
 */
export const FEAR_HALF_MAX = 2

/**
 * Hill coefficient. TUNING — above 1 so the curve has a shoulder (a single cyst
 * does little) without being a step.
 */
export const FEAR_HILL = 1.6

/**
 * How far past zero aversion can go: −0.35 is a mild *attraction*, the "fatal
 * attraction" Berdoy 2000 describes in some animals. TUNING — the literature
 * says the sign can invert, not by how much.
 */
export const ATTRACTION_FLOOR = 0.35

/** Cyst load as the behaviour model sees it: CNS only, amygdala separated. */
export interface CystLoad {
  /** Intact, wall-formed cysts in the amygdala niche. */
  amygdala: number
  /** The same, in CNS tissue that is not amygdala. */
  otherCns: number
}

export const EMPTY_LOAD: CystLoad = { amygdala: 0, otherCns: 0 }

/** The load of a set of simulated cysts — what the *focal* rodent carries. */
export function cystLoadOf(cysts: readonly Cyst[]): CystLoad {
  let amygdala = 0
  let otherCns = 0
  for (const c of cysts) {
    if (!c.intact || c.bradyzoites < BEHAVIOUR_MIN_BRADYZOITES) continue
    if (c.niche === 'cnsAmygdala') amygdala++
    else if (c.niche === 'cnsCortex') otherCns++
  }
  return { amygdala, otherCns }
}

/** One number from a load: amygdala cysts weighted against the rest (§11A.3). */
export const weightedCnsLoad = (load: CystLoad): number =>
  Math.max(0, load.amygdala) * AMYGDALA_WEIGHT + Math.max(0, load.otherCns)

/**
 * Aversion multiplier for cat odour, from a cyst load.
 *
 *   1  — an uninfected rodent's intact, stereotyped avoidance
 *   0  — aversion gone: the rodent treats cat odour as it treats nothing at all
 *  <0  — attraction: it steers *up* the odour gradient
 *
 * Monotonically non-increasing in both components of the load, which
 * `manipulation.test.ts` asserts as a property: more amygdala cysts can never
 * produce more aversion.
 */
export function fearResponse(load: CystLoad): number {
  const w = weightedCnsLoad(load)
  if (w <= 0) return 1
  const span = 1 + ATTRACTION_FLOOR
  const wh = w ** FEAR_HILL
  return 1 - (span * wh) / (FEAR_HALF_MAX ** FEAR_HILL + wh)
}

/**
 * The phenotype as the arena stores it: aversion only ever falls.
 *
 * Ingram et al. 2013 found the loss outlasting extensive clearance of the
 * parasite [contested, §11A.2], so a rodent whose cysts are stripped does not
 * get its fear back. Keeping that as a ratchet — rather than recomputing
 * aversion from the live cyst count every step — is also what stops the field
 * view flickering between flee and approach while a cyst matures.
 */
export const ratchetFear = (current: number, load: CystLoad): number => Math.min(current, fearResponse(load))

/** Plain-language reading of an aversion multiplier, for the HUD and the log. */
export function fearLabel(aversion: number): string {
  if (aversion > 0.85) return 'intact aversion'
  if (aversion > 0.5) return 'blunted'
  if (aversion > 0.15) return 'indifferent'
  if (aversion > -0.05) return 'aversion lost'
  return 'attracted'
}
