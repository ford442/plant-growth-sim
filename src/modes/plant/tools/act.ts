/** What the tools do, whichever way they are used: by pointer in the view, or from the bed list. */
import { m } from '../../../i18n'
import { toolsText as t } from '../../../i18n/tools'
import { sowProblem } from '../../../simulation/ecosystem/gardening'
import { STEPS_PER_DAY } from '../../../simulation/plantSession'
import type { SpeciesId } from '../../../simulation/species'
import { useSimStore } from '../../../stores/simStore'
import { useToolStore, type ToolId } from '../../../stores/toolStore'
import type { Spot } from './spots'

const say = (text: string) => useToolStore.getState().say(text)
const nameOf = (id: string): string | null => {
  const p = useSimStore.getState().plot.find((q) => q.id === id)
  return p ? m.explain.plant.name[p.species] : null
}

/** The species the Plant tool sows: the one picked for it, or else the one being followed. */
export const sownSpecies = (picked: SpeciesId | null, followed: SpeciesId): SpeciesId => picked ?? followed

export function follow(id: string): void {
  const name = nameOf(id)
  if (!name) return
  useSimStore.getState().setFocus(id)
  say(t.following(name))
}

export function sowAt({ x, z }: Spot): void {
  const { plot, species, sowPlant } = useSimStore.getState()
  const problem = sowProblem(plot, x, z)
  if (problem) return say(t.problem[problem])
  const seed = sownSpecies(useToolStore.getState().species, species)
  sowPlant(seed, x, z)
  say(t.sowed(m.explain.plant.name[seed]))
}

export function fell(id: string): void {
  const { plot, removePlant } = useSimStore.getState()
  const name = nameOf(id)
  if (!name) return
  if (plot.length < 2) return say(t.lastOne)
  removePlant(id)
  say(t.felled(name))
}

/** One or more pours of a can that is held down through the whole `stroke`. */
export function water({ x, z }: Spot, stroke: number, pours = 1): void {
  useSimStore.getState().waterPatch(x, z, stroke, pours)
}

export function undoLast(): void {
  const { undoable, undo } = useSimStore.getState()
  if (!undoable) return
  undo()
  say(t.undone(dayOf(undoable.step)))
}

/** The whole simulated day a step falls in, as the readouts count them. */
export const dayOf = (step: number): number => Math.floor(step / STEPS_PER_DAY)

const KEYS: Readonly<Record<string, ToolId>> = { l: 'look', p: 'plant', w: 'water', f: 'fell', escape: 'look' }

/** What a key does here: take up a tool, undo, or nothing. The digits, Space and the rest are the shell's (`a11y/shortcuts.ts`). */
export function toolKey(key: string): ToolId | 'undo' | null {
  const k = key.toLowerCase()
  return k === 'u' ? 'undo' : Object.hasOwn(KEYS, k) ? KEYS[k] : null
}
