/**
 * How each species is grown: from its form (`form.ts`) or, until it has one, from its L-system. The
 * only place that knows there are two ways; both end in the same `LSystemMorph`.
 */
import { SPECIES_LSYSTEMS, architectureCap, type LSystemDef } from '../LSystem'
import { MAX_ITERATIONS, createMorphBuilder, type MorphBuilder } from '../LSystemMorph'
import type { SpeciesId } from '../species'
import { SPECIES_FORMS, type SpeciesForm } from './form'
import { createFormMorphBuilder } from './formMorph'

export type SpeciesPlan = LSystemDef | SpeciesForm

export const SPECIES_PLANS: Record<SpeciesId, SpeciesPlan> = { ...SPECIES_LSYSTEMS, ...SPECIES_FORMS }

export const isForm = (plan: SpeciesPlan): plan is SpeciesForm => 'stem' in plan

/** The last stage the plan is drawn at. A form is written to fit its budget, so it has no cap of its own. */
export const stageCap = (plan: SpeciesPlan): number => (isForm(plan) ? MAX_ITERATIONS : architectureCap(plan, MAX_ITERATIONS))

/** The morphs of the plant grown from `seed`. */
export const createPlantMorphs = (plan: SpeciesPlan, seed: number): MorphBuilder =>
  isForm(plan) ? createFormMorphBuilder(plan, seed) : createMorphBuilder(plan, seed)
