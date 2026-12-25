import type { Lesson } from './types'

/** A lesson as the sidebar lists it: enough to show, and how to get the rest. */
export interface LessonEntry {
  id: string
  title: string
  summary: string
  load: () => Promise<Lesson>
}

/** An entry for a lesson that is already loaded (a lazy mode's lessons live in its chunk). */
export const loaded = (lesson: Lesson): LessonEntry => ({
  id: lesson.id,
  title: lesson.title,
  summary: lesson.summary,
  load: () => Promise.resolve(lesson),
})
