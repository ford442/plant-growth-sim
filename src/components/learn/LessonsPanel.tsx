/** The sidebar's list of a mode's lessons. Starting one sets the visitor's session aside first. */
import { useCallback, useEffect, useState } from 'react'
import { m } from '../../i18n'
import type { LessonEntry } from '../../lessons/entry'
import { takeLinkedLesson } from '../../lessons/link'
import { keepLessonBackup } from '../../persistence/session'
import { useLessonStore } from '../../stores/lessonStore'
import { toastError } from '../../stores/toastStore'

export function LessonsPanel({ lessons }: { lessons: LessonEntry[] }) {
  const running = useLessonStore((s) => s.lesson?.id)
  const [starting, setStarting] = useState<string | null>(null)

  const start = useCallback(async (entry: LessonEntry) => {
    setStarting(entry.id)
    try {
      const lesson = await entry.load()
      await keepLessonBackup()
      useLessonStore.getState().start(lesson)
    } catch {
      toastError(m.lessons.failed)
    } finally {
      setStarting(null)
    }
  }, [])

  // `?lesson=<id>`
  useEffect(() => {
    const linked = takeLinkedLesson(lessons)
    if (linked) void start(linked)
  }, [lessons, start])

  return (
    <section className="panel lessons-panel" id="lessons" aria-labelledby="lessons-heading">
      <h3 id="lessons-heading">{m.lessons.heading}</h3>
      <ul className="lesson-list">
        {lessons.map((l) => (
          <li key={l.id}>
            <div>
              <div className="lesson-title">{l.title}</div>
              <div className="muted small">{l.summary}</div>
            </div>
            <button
              type="button"
              className={`btn ${running === l.id ? 'primary' : ''}`}
              aria-label={m.lessons.startLabel(l.title)}
              data-lesson-start={l.id}
              disabled={starting !== null}
              onClick={() => void start(l)}
            >
              {starting === l.id ? m.lessons.starting : m.lessons.start}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
