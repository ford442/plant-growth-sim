/**
 * The session in the browser: restore on load, autosave, file export / import, share
 * links and "Reset session". Everything here is glue between `snapshot.ts` /
 * `shareLink.ts` and the page (localStorage, the URL, downloads, the clipboard).
 *
 * On load (`bootSession`, called by `main.tsx` before the first render):
 *
 *   ?s=<link>   open the shared session (a recipe re-simulates with a progress bar);
 *               the visitor's own autosave is set aside, not lost (`restoreBackup`)
 *   ?fresh      start a new session; the autosave then writes over the old one
 *   otherwise   restore the autosave, if there is one and it reads
 *
 *   ?lesson=<id> (with either of the last two) open on that lesson (`lessons/link.ts`)
 *
 * A new session starts on 1 April with the climate running (`simStore.startSeasons`).
 *
 * Autosave writes the whole snapshot to localStorage every {@link AUTOSAVE_MS} of wall
 * time and when the page is hidden. With the sim in its worker, the worker writes the plant
 * section (the store holds only a mirror, `worker/frame.ts`); a page that is closing uses the
 * last one it got. A save that will not read is moved aside
 * (`plantlab.session.broken`) with an error toast, and the app starts fresh.
 */
import { SnapshotError, applySnapshot, importSnapshot, messageOf, readSnapshot, serializeSnapshot, sessionText } from './snapshot'
import { buildShareParam, readShareParam, replayRecipe, shareUrl } from './shareLink'
import { STEPS_PER_DAY } from '../simulation/plantSession'
import { openLessonLink } from '../lessons/link'
import { capturePng } from '../rendering/capture'
import { useModeStore } from '../stores/modeStore'
import { useSessionStore } from '../stores/sessionStore'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { toastError, toastInfo } from '../stores/toastStore'
import { simWorker, simWorkerReady } from '../worker/start'
import { m } from '../i18n'

export const STORAGE_KEY = 'plantlab.session'
export const BACKUP_KEY = 'plantlab.session.previous'
export const BROKEN_KEY = 'plantlab.session.broken'
/** The visitor's own session, set aside while a lesson drives the sim. */
export const LESSON_KEY = 'plantlab.session.beforeLesson'
/** Wall time between autosaves. */
export const AUTOSAVE_MS = 5000

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem' | 'removeItem'>

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null // a sandboxed frame or privacy mode can throw on access
  }
}

// ---------------------------------------------------------------------------
// Autosave
// ---------------------------------------------------------------------------

let autosaveStop: (() => void) | null = null
let quotaWarned = false

/** Write the session to localStorage now, its plant section as the sim worker last gave it. False if it could not be written. */
export function saveNow(store: Storage | null = storage()): boolean {
  if (!store) return false
  try {
    const plant = simWorker()?.lastSaved
    store.setItem(STORAGE_KEY, sessionText(plant ? { plant } : {}))
    return true
  } catch (e) {
    if (!quotaWarned) {
      quotaWarned = true
      toastError(m.session.autosaveFailed(e instanceof Error ? e.message : String(e)))
    }
    return false
  }
}

/** Get the plant section from the sim worker (if it runs there), then {@link saveNow}. */
async function autosave(): Promise<void> {
  try {
    await simWorker()?.save()
  } catch {
    // it could not, or has just stopped: save what the page has
  }
  if (autosaveStop) saveNow()
}

/** Save every {@link AUTOSAVE_MS} and when the page is hidden. Returns the function that stops it. */
export function startAutosave(): () => void {
  autosaveStop?.()
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') void autosave()
  }, AUTOSAVE_MS)
  const onHide = () => {
    if (document.visibilityState !== 'hidden') return
    saveNow() // at once, in case the page never gets another turn
    void autosave()
  }
  const onPageHide = () => saveNow()
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', onPageHide)
  autosaveStop = () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', onPageHide)
    autosaveStop = null
  }
  return autosaveStop
}

/** Restore the autosave (if any). True if a session was restored. */
export function restoreSaved(store: Storage | null = storage()): boolean {
  const text = store?.getItem(STORAGE_KEY)
  if (!store || !text) return false
  try {
    applySnapshot(readSnapshot(text))
    return true
  } catch (e) {
    // A save from a *newer* build is not damaged: this build simply cannot read
    // it yet. Leave it exactly where it is, so opening the newer build again
    // resumes it — moving it aside would throw away the plant and gem work in it
    // too, and nothing here could put it back.
    if (e instanceof SnapshotError && e.fromNewerVersion) {
      toastError(m.session.newerVersion)
      return false
    }
    // keep the unreadable save for a bug report, and start fresh
    store.setItem(BROKEN_KEY, text)
    store.removeItem(STORAGE_KEY)
    toastError(m.session.restoreFailed(messageOf(e)))
    return false
  }
}

// ---------------------------------------------------------------------------
// Lessons
// ---------------------------------------------------------------------------

/**
 * Set the session aside before a lesson replaces it. A copy already there is the older one, from
 * before an earlier lesson, so it is kept: that one is the visitor's own.
 */
export async function keepLessonBackup(store: Storage | null = storage()): Promise<void> {
  if (!store || store.getItem(LESSON_KEY) !== null) return
  try {
    await simWorker()?.save()
  } catch {
    // the worker could not: keep what the page has
  }
  try {
    const plant = simWorker()?.lastSaved
    store.setItem(LESSON_KEY, sessionText(plant ? { plant } : {}))
  } catch (e) {
    toastError(m.session.setAsideFailed(messageOf(e)))
  }
}

export const hasLessonBackup = (store: Storage | null = storage()): boolean => !!store && store.getItem(LESSON_KEY) !== null

/** Go back to the session set aside by {@link keepLessonBackup}. */
export async function restoreLessonBackup(store: Storage | null = storage()): Promise<void> {
  const text = store?.getItem(LESSON_KEY)
  if (!store || !text) return
  try {
    await importSnapshot(text)
    store.removeItem(LESSON_KEY)
  } catch (e) {
    toastError(m.session.earlierFailed(messageOf(e)))
  }
}

export function dropLessonBackup(store: Storage | null = storage()): void {
  store?.removeItem(LESSON_KEY)
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

/**
 * Restore what the URL and storage say, synchronously where possible (so the first
 * frame is already the saved session), then start autosave. A share link loads
 * asynchronously after the first render; autosave starts when it is done.
 */
export function bootSession(location: Pick<Location, 'search'> = window.location): void {
  const params = new URLSearchParams(location.search)
  const store = storage()
  useSessionStore.getState().setHasBackup(!!store?.getItem(BACKUP_KEY))
  const shared = params.get('s')
  const lesson = params.get('lesson')
  if (lesson !== null) {
    dropQueryParam('lesson') // once: a reload does not start it again
    // a share link is a session of its own, and lands late: it would be written over the lesson's
    if (!shared) openLessonLink(lesson)
  }
  if (shared) {
    startSeasons() // what is there if the link does not open
    // the visitor's own session is set aside before the shared one is autosaved over it
    const own = store?.getItem(STORAGE_KEY)
    if (own && store) {
      store.setItem(BACKUP_KEY, own)
      useSessionStore.getState().setHasBackup(true)
    }
    void openShareParam(shared).finally(() => {
      dropQueryParam('s')
      startAutosave()
    })
    return
  }
  if (params.has('fresh')) {
    dropQueryParam('fresh') // once: a reload restores what this session autosaves
    startSeasons()
  } else if (!restoreSaved(store)) startSeasons()
  startAutosave()
}

/** A new session opens in spring, in a climate; the store by itself starts in hand-set weather. */
function startSeasons() {
  useSimStore.getState().startSeasons()
}

function dropQueryParam(name: string) {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(name)) return
  url.searchParams.delete(name)
  window.history.replaceState(window.history.state, '', url)
}

/** Open a share link's payload. Errors become a toast; the session is left as it was. */
export async function openShareParam(param: string): Promise<void> {
  const time = useTimeStore.getState()
  const wasPlaying = time.isPlaying
  time.pause() // no growth while the bed is being rebuilt
  try {
    const payload = await readShareParam(param)
    if (payload.kind === 'full') {
      await importSnapshot(serializeSnapshot(payload.snapshot))
      toastInfo(m.session.openedShared)
      return
    }
    const { recipe } = payload
    await replayRecipe(recipe, { onProgress: (p) => useSessionStore.getState().setReplay(p), worker: await simWorkerReady() })
    useModeStore.getState().setMode('plant')
    // paused on the shared day, so what opens is exactly what was shared
    toastInfo(m.session.openedBed(Math.floor(recipe.steps / STEPS_PER_DAY)))
  } catch (e) {
    if (wasPlaying) useTimeStore.getState().play()
    toastError(m.session.linkOpenFailed(messageOf(e)))
  } finally {
    useSessionStore.getState().setReplay(null)
  }
}
// ---------------------------------------------------------------------------
// User actions
// ---------------------------------------------------------------------------

const fileStamp = (now: Date) => now.toISOString().slice(0, 19).replace(/[:T]/g, '-')

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/** Download the session as `.plantlab.json`. */
export async function downloadSnapshot(now = new Date()): Promise<void> {
  try {
    await simWorker()?.pull()
  } catch (e) {
    toastError(m.session.saveFailed(messageOf(e)))
    return
  }
  const text = sessionText({}, now)
  downloadBlob(
    new Blob([text], { type: 'application/json' }),
    `session-${fileStamp(now)}.plantlab.json`, // check this name, see below
  )
}

/** Download a picture of the 3D view. */
export async function savePng(now = new Date()): Promise<void> {
  try {
    downloadBlob(await capturePng(), `plantlab-${useModeStore.getState().mode}-${fileStamp(now)}.png`)
  } catch (e) {
    toastError(m.session.pngFailed(messageOf(e)))
  }
}

/** Load a `.plantlab.json` the user picked. Every part is checked before anything changes. */
export async function importSnapshotFile(file: File): Promise<boolean> {
  try {
    await importSnapshot(await file.text())
    saveNow()
    toastInfo(m.session.loaded(file.name))
    return true
  } catch (e) {
    toastError(m.session.loadFailed(file.name, messageOf(e)))
    return false
  }
}

/** Put a share link on the clipboard (or show it, where the clipboard is not available). */
export async function copyShareLink(): Promise<void> {
  try {
    await simWorker()?.pull()
    const { param, kind } = await buildShareParam()
    const url = shareUrl(param)
    const note = kind === 'recipe' ? m.session.noteRecipe : m.session.noteFull
    try {
      await navigator.clipboard.writeText(url)
      toastInfo(m.session.linkCopied(note))
    } catch {
      window.prompt(m.session.copyPrompt, url)
    }
  } catch (e) {
    toastError(m.session.linkFailed(messageOf(e)))
  }
}

/** Restore the session a share link set aside. */
export function restoreBackup(store: Storage | null = storage()): void {
  const text = store?.getItem(BACKUP_KEY)
  if (!store || !text) return
  try {
    applySnapshot(readSnapshot(text))
    store.removeItem(BACKUP_KEY)
    useSessionStore.getState().setHasBackup(false)
    saveNow(store)
    toastInfo(m.session.previousBack)
  } catch (e) {
    toastError(m.session.previousFailed(messageOf(e)))
  }
}

/** Forget the saved session and start a new one (a reload, so every store starts clean). */
export function resetSession(store: Storage | null = storage()): void {
  autosaveStop?.() // or `pagehide` would save the old session again on the way out
  store?.removeItem(STORAGE_KEY)
  store?.removeItem(BACKUP_KEY)
  window.location.replace(window.location.pathname + '?fresh')
}

export { SnapshotError }
