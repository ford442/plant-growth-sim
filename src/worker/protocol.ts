/**
 * The messages between the page (`simClient.ts`) and the sim worker (`simHost.ts`).
 *
 * The page sends real time; the worker owns the state and runs the fixed steps. At most one `tick`
 * is out at a time, so a slow worker gets fewer, longer ticks (clamped as ever) and never a queue.
 *
 * Every `load` starts a new `epoch`: whatever the worker still had to say about the run before it
 * is recognised and dropped. Inputs are numbered; `ack` is the last one a message already contains.
 */
import type { PlantEvent, PlantJournal, ReplayProgress } from '../simulation/plantSession'
import type { SoilBackendId } from '../simulation/ecosystem/soilKernel'
import type { UndoTop } from '../simulation/undoStack'
import type { PlantRun } from '../stores/simStore'
import type { Side, Wants } from './frame'
import type { SoilChoice } from './soilBackend'

export type ToWorker =
  | {
      type: 'init'
      soil: SoilChoice
      /** May `auto` pick a GPU? */
      gpu: boolean
      /** Shared frame slots, or null: every frame is then transferred. */
      shared: SharedFrames | null
    }
  | { type: 'load'; epoch: number; run: PlantRun }
  /** `stroke` names the action of a tool it is part of (`simulation/undoStack.ts`). */
  | { type: 'input'; epoch: number; seq: number; event: PlantEvent; stroke: number }
  /** Take back the last action of a garden tool. Numbered with the inputs. */
  | { type: 'undo'; epoch: number; seq: number }
  | {
      type: 'tick'
      epoch: number
      /** Real seconds since the last tick. */
      dt: number
      speed: number
      playing: boolean
      wants: Wants
      /** Frame buffers the page has finished with. */
      spent: ArrayBuffer[]
    }
  /** Ask for the whole state (a save, a share link, an export). */
  | { type: 'pull'; id: number }
  /** Ask for the plant section of a save, as text (the autosave). */
  | { type: 'save'; id: number }
  /** Re-grow a share link's bed. Does not touch the session. */
  | { type: 'replay'; id: number; journal: PlantJournal; steps: number }
  | { type: 'cancel'; id: number }

export type FromWorker =
  | { type: 'ready'; soil: SoilBackendId }
  | FrameMessage
  | { type: 'state'; id: number; epoch: number; ack: number; run: PlantRun }
  | { type: 'saved'; id: number; epoch: number; text: string }
  | { type: 'progress'; id: number; progress: ReplayProgress }
  | { type: 'replayed'; id: number; run: PlantRun }
  /** A request (`pull`, `save`, `replay`) could not be answered. */
  | { type: 'refused'; id: number; message: string }
  /** The soil went to another backend (a lost GPU). */
  | { type: 'soil'; soil: SoilBackendId }
  /** The simulation cannot go on here. */
  | { type: 'failed'; message: string }

export interface FrameMessage {
  type: 'frame'
  epoch: number
  ack: number
  /** Is this the answer to a `tick`? */
  tick: boolean
  /** The numbers: a transferred buffer, a slot of the shared ones (answers to ticks only), or null (nothing moved). */
  data: ArrayBuffer | 0 | 1 | null
  side: Side | null
  /** What an `undo` would take back. */
  undo: UndoTop | null
}

/** Post with a transfer list; `Worker` and the worker's own scope both do this. */
export type Post<T> = (message: T, transfer?: Transferable[]) => void

// ---------------------------------------------------------------------------
// Shared frames
// ---------------------------------------------------------------------------

/**
 * A double buffer in shared memory for the frames that answer ticks. The worker writes the slot
 * it did not write last and names it in the message. One tick is out at a time and the page sends
 * the next one only after it has read the last answer, so the slot being written is never one that
 * is being read, or still to be.
 */
export type SharedFrames = [SharedArrayBuffer, SharedArrayBuffer]

export const createSharedFrames = (length: number): SharedFrames => [new SharedArrayBuffer(length * 8), new SharedArrayBuffer(length * 8)]
