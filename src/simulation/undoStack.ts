/**
 * Going back by one action of a garden tool (pure data, no store).
 *
 * The session is a function of its inputs, but re-growing years to take back one click would take
 * minutes, so the session as it stood just before the action is kept instead. It is all there: the
 * step count and the journal too, so what was done since is gone from both, and a share link made
 * afterwards replays to what is on the screen.
 *
 * Whoever owns the session owns the stack (the sim worker, or the store without one). It is not
 * part of the session: a save, a share link and a new run start without one.
 */
import type { EcosystemState } from './ecosystem/ecosystem'
import type { PlantEvent, PlantSession } from './plantSession'

/** The inputs a garden tool makes. */
export type ToolEvent = Extract<PlantEvent, { kind: 'sow' | 'water' | 'remove' }>

export const isToolEvent = (ev: PlantEvent): ev is ToolEvent => ev.kind === 'sow' || ev.kind === 'water' || ev.kind === 'remove'

/** What undo would take back now. */
export interface UndoTop {
  kind: ToolEvent['kind']
  /** The step it goes back to. */
  step: number
}

/** Actions remembered. Each holds a copy of the soil, 1.5 MB. */
export const MAX_UNDO = 12

/** `s` with a soil of its own: the engine that steps a session's soil does it in place. */
export function detached<S extends { ecosystem: EcosystemState | null }>(s: S): S {
  const eco = s.ecosystem
  if (!eco) return s
  // (a view of a wasm heap would also clone the whole heap when it is posted)
  const { water, solute, uptake } = eco.fields
  return { ...s, ecosystem: { ...eco, fields: { water: water.slice(), solute: solute.slice(), uptake: uptake.slice() } } }
}

export class UndoStack<S extends PlantSession> {
  private entries: { stroke: number; top: UndoTop; before: S }[] = []

  /** `ev` is about to change `before`. Events of one `stroke` (a can held down) are one action. */
  push(before: S, ev: ToolEvent, stroke: number): void {
    if (this.entries.at(-1)?.stroke === stroke) return
    if (this.entries.length >= MAX_UNDO) this.entries.shift()
    this.entries.push({ stroke, top: { kind: ev.kind, step: before.steps }, before: detached(before) })
  }

  /** The session before the last action, to go on from. Null when there is none. */
  pop(): S | null {
    return this.entries.pop()?.before ?? null
  }

  get top(): UndoTop | null {
    return this.entries.at(-1)?.top ?? null
  }

  clear(): void {
    this.entries = []
  }
}
