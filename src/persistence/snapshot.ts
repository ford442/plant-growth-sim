/**
 * One versioned snapshot of the whole session: the plant bed, the gem, the parasite
 * run, the shared clock's speed / play state and the mode on show.
 *
 *   { format: "plantlab", version, savedAt, mode, time: { speed, playing },
 *     sections: { plant, gem, parasite? } }
 *
 * It is plain JSON (typed arrays and odd numbers tagged by `codec.ts`), so it can go
 * to localStorage, a `.plantlab.json` download, a share link or — later — across a
 * worker boundary. It holds the stores' **inputs and state**, never derived geometry.
 *
 * Each store contributes a {@link SnapshotSection}. Plant and gem are part of the
 * first load and registered here. Parasite mode is a lazy chunk, so its section
 * registers itself when that chunk loads (`modes/parasite/persist.ts`), the way its
 * ticker does; until then a saved parasite section is held as it was read
 * ({@link pendingSection}) and written back out unchanged, so an autosave never loses
 * a parasite run the user has not opened this session.
 *
 * Loading is all or nothing: every section is validated and *prepared* first, and
 * only if all of them pass is anything written to a store. A corrupt, truncated or
 * hostile file leaves the running sim exactly as it was.
 */
import { decode, type Json } from './codec'
import { bool, obj, oneOf, range, SnapshotError } from './guard'
import { migrate, SNAPSHOT_VERSION, type SnapshotJson, type VersionPolicy, DEFAULT_POLICY } from './migrations'
import type { SnapshotSection } from './section'
import { gemSection } from './sections/gem'
import { plantSection } from './sections/plant'
import { useModeStore, type SimMode } from '../stores/modeStore'
import { useTimeStore } from '../stores/timeStore'
import { toastError } from '../stores/toastStore'
import { m } from '../i18n'

export { SnapshotError } from './guard'
export type { SnapshotSection } from './section'

export const SNAPSHOT_FORMAT = 'plantlab'
export { SNAPSHOT_VERSION }

export interface WorldSnapshot {
  format: typeof SNAPSHOT_FORMAT
  version: number
  /** ISO 8601. */
  savedAt: string
  mode: SimMode
  time: { speed: number; playing: boolean }
  /** Each store's part, encoded (`codec.encode`). */
  sections: { [id: string]: Json }
}

/** Largest file `readSnapshot` will parse (a full session is a few hundred kB). */
export const MAX_SNAPSHOT_BYTES = 16 * 1024 * 1024

// ---------------------------------------------------------------------------
// Sections
// ---------------------------------------------------------------------------

const sections = new Map<string, SnapshotSection>([
  ['plant', plantSection],
  ['gem', gemSection],
])
/** Lazy sections: id → the import that registers it. */
const loaders = new Map<string, () => Promise<unknown>>()
/** Read from a snapshot before their chunk loaded; applied when it registers. */
const pending = new Map<string, Json>()

/**
 * Register a section. A lazy mode calls this when its chunk is evaluated; if a
 * snapshot already held a part for it, that part is validated and applied now (and
 * a toast says so if it cannot be).
 */
export function registerSnapshotSection(id: string, section: SnapshotSection): void {
  sections.set(id, section)
  const raw = pending.get(id)
  if (raw === undefined) return
  pending.delete(id)
  try {
    section.prepare(decode(raw, id))()
  } catch (e) {
    toastError(m.session.runRestoreFailed(id, messageOf(e)))
  }
}

/** How to load a lazy section's chunk (so importing a file can validate it before applying anything). */
export function registerSectionLoader(id: string, load: () => Promise<unknown>): void {
  loaders.set(id, load)
}

/** A section read from a snapshot whose chunk has not loaded yet (for tests / diagnostics). */
export const pendingSection = (id: string): Json | undefined => pending.get(id)

/** Forget pending sections (tests). */
export function clearPendingSections(): void {
  pending.clear()
}

// ---------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------

/** The session as it is now (without the sections in `except`). Reads the stores; writes nothing. */
export function toSnapshot(now: Date = new Date(), except: readonly string[] = []): WorldSnapshot {
  const { speed, isPlaying } = useTimeStore.getState()
  const out: WorldSnapshot['sections'] = {}
  for (const [id, section] of sections) if (!except.includes(id)) out[id] = section.capture()
  for (const [id, raw] of pending) if (!(id in out)) out[id] = raw
  return {
    format: SNAPSHOT_FORMAT,
    version: SNAPSHOT_VERSION,
    savedAt: now.toISOString(),
    mode: useModeStore.getState().mode,
    time: { speed, playing: isPlaying },
    sections: out,
  }
}

export const serializeSnapshot = (s: WorldSnapshot): string => JSON.stringify(s)

/**
 * The session as a save's text. `written` holds sections somebody else has already turned into
 * text (the sim worker's plant section, which is most of a save), so this thread need not.
 */
export function sessionText(written: Record<string, string> = {}, now: Date = new Date()): string {
  const { sections: own, ...head } = toSnapshot(now, Object.keys(written))
  const parts = [...Object.entries(own).map(([id, v]) => [id, JSON.stringify(v)]), ...Object.entries(written)]
  return `${JSON.stringify(head).slice(0, -1)},"sections":{${parts.map(([id, text]) => `${JSON.stringify(id)}:${text}`).join()}}}`
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

const simMode = oneOf<SimMode>({ plant: true, gem: true, parasite: true })
const timeGuard = obj<WorldSnapshot['time']>({ speed: range(0, 3), playing: bool })

/** Text → a current-version snapshot whose header is valid. Sections are checked by `prepare`. */
export function readSnapshot(text: string, policy: VersionPolicy = DEFAULT_POLICY): WorldSnapshot {
  if (typeof text !== 'string') throw new SnapshotError('not a text file')
  if (text.length > MAX_SNAPSHOT_BYTES) throw new SnapshotError('the file is too large to be a save')
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new SnapshotError('the file is not valid JSON (it may be truncated)')
  }
  if (typeof json !== 'object' || json === null || Array.isArray(json)) throw new SnapshotError('the file is not a save')
  const file = json as SnapshotJson
  if (file['format'] !== SNAPSHOT_FORMAT) throw new SnapshotError('the file is not a Plant Lab save')
  const current = migrate(file, policy)
  return {
    format: SNAPSHOT_FORMAT,
    version: current['version'] as number,
    savedAt: typeof current['savedAt'] === 'string' ? current['savedAt'].slice(0, 40) : '',
    mode: simMode(current['mode'], 'mode'),
    time: timeGuard(current['time'], 'time'),
    sections: sectionsOf(current['sections']),
  }
}

function sectionsOf(v: Json | undefined): WorldSnapshot['sections'] {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError('sections: expected an object')
  const out: WorldSnapshot['sections'] = {}
  for (const id of Object.keys(v)) {
    if (!sections.has(id) && !loaders.has(id)) throw new SnapshotError(`sections: unknown part "${id}"`)
    out[id] = v[id]
  }
  for (const required of ['plant', 'gem']) if (!(required in out)) throw new SnapshotError(`sections: "${required}" is missing`)
  return out
}

export interface PrepareOptions {
  /**
   * A section whose chunk has not loaded: `defer` holds it until it registers
   * (startup restore, which must not wait on a chunk); `refuse` treats it as an
   * error (call {@link loadLazySections} first).
   */
  unregistered?: 'defer' | 'refuse'
}

/**
 * Validate every section of `snap` and return the function that applies it all.
 * Throws {@link SnapshotError} — having changed nothing — if any part is invalid.
 */
export function prepareSnapshot(snap: WorldSnapshot, { unregistered = 'defer' }: PrepareOptions = {}): () => void {
  const commits: (() => void)[] = []
  const deferred: [string, Json][] = []
  for (const [id, raw] of Object.entries(snap.sections)) {
    const section = sections.get(id)
    if (section) {
      commits.push(section.prepare(decode(raw, id)))
    } else if (unregistered === 'defer') {
      deferred.push([id, raw])
    } else {
      throw new SnapshotError(`the ${id} part could not be checked (its code is not loaded)`)
    }
  }
  return () => {
    for (const commit of commits) commit()
    pending.clear() // a part held from an earlier snapshot is not this one's
    for (const [id, raw] of deferred) pending.set(id, raw)
    const time = useTimeStore.getState()
    time.setSpeed(snap.time.speed)
    if (snap.time.playing) time.play()
    else time.pause()
    useModeStore.getState().setMode(snap.mode)
  }
}

/** Load the chunks of the lazy sections `snap` holds, so they can be validated now. */
export async function loadLazySections(snap: WorldSnapshot): Promise<void> {
  const wanted = Object.keys(snap.sections).filter((id) => !sections.has(id) && loaders.has(id))
  await Promise.all(wanted.map((id) => loaders.get(id)!()))
}

/** Apply a snapshot now (lazy sections not yet loaded are deferred). All or nothing. */
export function applySnapshot(snap: WorldSnapshot): void {
  prepareSnapshot(snap, { unregistered: 'defer' })()
}

/**
 * Read and apply a snapshot the user handed us (an import): every chunk it needs is
 * loaded first, so every part is checked before anything is applied.
 */
export async function importSnapshot(text: string): Promise<WorldSnapshot> {
  const snap = readSnapshot(text)
  await loadLazySections(snap)
  prepareSnapshot(snap, { unregistered: 'refuse' })()
  return snap
}

/** The message to show for a failed load. */
export function messageOf(e: unknown): string {
  if (e instanceof SnapshotError) return e.message
  return `unexpected error (${e instanceof Error ? e.message : String(e)})`
}
