/**
 * `?lesson=<id>` opens the page on that lesson, so one can be sent to someone. The link only picks
 * the mode; that mode's `LessonsPanel` starts the lesson once it is on screen, because a lazy
 * mode's lessons arrive with its chunk.
 */
import { m } from '../i18n'
import { useModeStore, type SimMode } from '../stores/modeStore'
import { toastError } from '../stores/toastStore'
import type { LessonEntry } from './entry'

/** Where each lesson lives (`link.test.ts` holds this to the modes' own lists). */
export const LESSON_MODES: Readonly<Record<string, SimMode>> = {
  liebig: 'plant',
  soilWater: 'plant',
  rings: 'plant',
  wilt: 'plant',
  gardener: 'plant',
  inclusions: 'gem',
  latency: 'parasite',
  lytic: 'parasite',
}

/** The linked lesson nobody has started yet. */
let pending: string | null = null

export function openLessonLink(id: string): void {
  const mode = Object.hasOwn(LESSON_MODES, id) ? LESSON_MODES[id] : undefined
  if (!mode) {
    toastError(m.lessons.unknownLink)
    return
  }
  pending = id
  useModeStore.getState().setMode(mode)
}

/** The linked lesson, if it is one of `lessons`. Only the first to ask gets it. */
export function takeLinkedLesson(lessons: readonly LessonEntry[]): LessonEntry | null {
  const entry = lessons.find((l) => l.id === pending) ?? null
  if (entry) pending = null
  return entry
}
