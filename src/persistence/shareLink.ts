/**
 * Share links: `?s=<payload>` reproduces the session someone else saw.
 *
 * The payload is deflated (the browser's own `CompressionStream('deflate-raw')`, no
 * dependency) and written in base64url. It comes in two kinds, told apart by a prefix:
 *
 *   f.<…>  the full snapshot (`snapshot.ts`), when it fits in {@link SHARE_PARAM_LIMIT}
 *   r.<…>  a **recipe**: the plant's input journal (origin + every input, stamped with
 *          its step) and the step count. The receiver re-simulates the bed to that
 *          step ({@link replayRecipe}). The plant clock is a constant step and the
 *          model is deterministic, so the replay is the sender's bed bit for bit — the
 *          same seeds, the same leaves, the same stage.
 *
 * A full session carries six soil slices of `Float64Array`s (a few hundred kB) and
 * never fits in a URL, so in practice links are recipes. A recipe carries the plant
 * only: the gem and parasite stay as the receiver has them.
 */
import { base64UrlToBytes, bytesToBase64Url } from './codec'
import { int, literal, obj, SnapshotError } from './guard'
import { readSnapshot, serializeSnapshot, toSnapshot, MAX_SNAPSHOT_BYTES, type WorldSnapshot } from './snapshot'
import { journal as journalGuard } from './schemas'
import { useSimStore, type PlantRun } from '../stores/simStore'
import type { SimClient } from '../worker/simClient'
import { replayPlantSteps, STEPS_PER_DAY, type PlantJournal, type ReplayProgress } from '../simulation/plantSession'

/** Longest `s` parameter we write (URLs past ~8 kB start failing in servers and chat apps). */
export const SHARE_PARAM_LIMIT = 8000

/** Longest run a recipe may ask the receiver to re-simulate: ten simulated years. */
export const MAX_REPLAY_STEPS = 3650 * STEPS_PER_DAY

export const RECIPE_FORMAT = 'plantlab-recipe'
export const RECIPE_VERSION = 1

export interface ShareRecipe {
  format: typeof RECIPE_FORMAT
  version: typeof RECIPE_VERSION
  journal: PlantJournal
  /** Fixed plant steps since the journal's origin. */
  steps: number
}

const recipeGuard = obj<ShareRecipe>({
  format: literal(RECIPE_FORMAT),
  version: literal(RECIPE_VERSION),
  journal: journalGuard,
  steps: int(0, MAX_REPLAY_STEPS),
})

// ---------------------------------------------------------------------------
// deflate-raw through the native streams
// ---------------------------------------------------------------------------

async function pump(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > maxBytes) {
      await reader.cancel()
      throw new SnapshotError('the link expands to more than a save can hold')
    }
    parts.push(value)
  }
  const out = new Uint8Array(total)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

export async function deflate(text: string): Promise<Uint8Array> {
  const input = new Blob([new TextEncoder().encode(text)]).stream()
  return pump(input.pipeThrough(new CompressionStream('deflate-raw')), Number.MAX_SAFE_INTEGER)
}

/** Inflate at most `maxBytes` (a hostile link cannot make us allocate a decompression bomb). */
export async function inflate(bytes: Uint8Array, maxBytes = MAX_SNAPSHOT_BYTES): Promise<string> {
  const input = new Blob([bytes as BlobPart]).stream()
  let out: Uint8Array
  try {
    out = await pump(input.pipeThrough(new DecompressionStream('deflate-raw')), maxBytes)
  } catch (e) {
    if (e instanceof SnapshotError) throw e
    throw new SnapshotError('the link is damaged (it does not decompress)')
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(out)
  } catch {
    throw new SnapshotError('the link is damaged (not text)')
  }
}

// ---------------------------------------------------------------------------
// Build / read
// ---------------------------------------------------------------------------

/** The recipe for the plant session as it is now. */
export function currentRecipe(): ShareRecipe {
  const s = useSimStore.getState()
  return { format: RECIPE_FORMAT, version: RECIPE_VERSION, journal: s.journal, steps: s.steps }
}

export type ShareKind = 'full' | 'recipe'

/** The `s` parameter for the session now: the full snapshot if it fits, else the plant recipe. */
export async function buildShareParam(
  snapshot: WorldSnapshot = toSnapshot(),
  recipe: ShareRecipe = currentRecipe(),
  limit = SHARE_PARAM_LIMIT,
): Promise<{ param: string; kind: ShareKind }> {
  const full = 'f.' + bytesToBase64Url(await deflate(serializeSnapshot(snapshot)))
  if (full.length <= limit) return { param: full, kind: 'full' }
  return { param: 'r.' + bytesToBase64Url(await deflate(JSON.stringify(recipe))), kind: 'recipe' }
}

/** A link to `param` on this page (other query parameters dropped). */
export function shareUrl(param: string, location: Pick<Location, 'origin' | 'pathname'> = window.location): string {
  return `${location.origin}${location.pathname}?s=${param}`
}

export type SharePayload = { kind: 'full'; snapshot: WorldSnapshot } | { kind: 'recipe'; recipe: ShareRecipe }

/** Decode an `s` parameter. Throws {@link SnapshotError} on anything that is not one of ours. */
export async function readShareParam(param: string): Promise<SharePayload> {
  const kind = param.slice(0, 2)
  if (kind !== 'f.' && kind !== 'r.') throw new SnapshotError('this is not a Plant Lab link')
  const text = await inflate(base64UrlToBytes(param.slice(2)))
  if (kind === 'f.') return { kind: 'full', snapshot: readSnapshot(text) }
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new SnapshotError('the link is damaged (not JSON)')
  }
  const recipe = recipeGuard(json, 'link')
  const last = recipe.journal.events[recipe.journal.events.length - 1]
  if (last && last.step > recipe.steps) throw new SnapshotError('link: an input is stamped after the last step')
  return { kind: 'recipe', recipe }
}

// ---------------------------------------------------------------------------
// Replay
// ---------------------------------------------------------------------------

export interface ReplayOptions {
  onProgress?: (p: ReplayProgress) => void
  /** Let the page breathe between chunks (default: a macrotask). */
  yieldToHost?: () => Promise<void>
  signal?: AbortSignal
  /** Re-simulate in the sim worker (`worker/simClient.ts`) instead of here. */
  worker?: Pick<SimClient, 'replay'> | null
}

/** Re-simulate a recipe's bed and put it in the plant store, once, at the end: an abort leaves it untouched. */
export async function replayRecipe(recipe: ShareRecipe, opts: ReplayOptions = {}): Promise<void> {
  useSimStore.getState().load(await regrow(recipe.journal, recipe.steps, opts))
}

/**
 * Grow the bed of `journal` for `steps` steps, touching no store. Runs in chunks of a few
 * simulated days, yielding between them so a progress bar can draw.
 */
export async function regrow(journal: PlantJournal, steps: number, opts: ReplayOptions = {}): Promise<PlantRun> {
  opts.onProgress?.({ done: 0, total: steps })
  if (opts.worker) return opts.worker.replay(journal, steps, opts.onProgress, opts.signal)
  const yieldToHost = opts.yieldToHost ?? (() => new Promise<void>((r) => setTimeout(r, 0)))
  // (a day of an ecosystem takes the page's js soil kernel about as long as five days without one)
  const it = replayPlantSteps(journal, steps, journal.origin.ecosystem ? STEPS_PER_DAY : undefined)
  for (;;) {
    const r = it.next()
    if (r.done) {
      opts.onProgress?.({ done: steps, total: steps })
      return { ...r.value, journal, clockAccumulator: 0 }
    }
    if (opts.signal?.aborted) throw new SnapshotError('replay cancelled')
    opts.onProgress?.(r.value)
    await yieldToHost()
  }
}
