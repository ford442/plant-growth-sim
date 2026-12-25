/**
 * The step card of the running lesson, and the spotlight on the control it is about. Shared by
 * every mode and loaded when the first lesson starts. It never touches a simulation: it asks the
 * lesson store to poll, and the lesson's own closures do the rest.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { m } from '../../i18n'
import { MODES } from '../../modes/registry'
import { dropLessonBackup, hasLessonBackup, restoreLessonBackup } from '../../persistence/session'
import { useLessonStore } from '../../stores/lessonStore'
import { useModeStore } from '../../stores/modeStore'
import { useTissue } from '../../stores/simInterest'
import { useTimeStore } from '../../stores/timeStore'
import './lesson.css'

/** How often the step's predicate is looked at, and the spotlight re-measured (ms). */
const POLL_MS = 200

interface Box {
  left: number
  top: number
  width: number
  height: number
}

/** Where the highlighted element is now; follows scrolling and re-layout by polling. */
function useBox(selector: string | undefined): Box | null {
  const [box, setBox] = useState<Box | null>(null)
  useLayoutEffect(() => {
    if (!selector) return setBox(null)
    let scrolled = false
    const read = () => {
      const el = document.querySelector(selector)
      const r = el?.getBoundingClientRect()
      if (!el || !r || r.width === 0) return setBox(null)
      if (!scrolled) {
        scrolled = true
        el.scrollIntoView({ block: 'nearest' })
      }
      setBox((was) =>
        was && was.left === r.left && was.top === r.top && was.width === r.width && was.height === r.height
          ? was
          : { left: r.left, top: r.top, width: r.width, height: r.height },
      )
    }
    read()
    const id = setInterval(read, POLL_MS)
    window.addEventListener('scroll', read, true)
    window.addEventListener('resize', read)
    return () => {
      clearInterval(id)
      window.removeEventListener('scroll', read, true)
      window.removeEventListener('resize', read)
    }
  }, [selector])
  return box
}

/** Focus the control inside (or at) the highlighted element. */
function focusTarget(selector: string): void {
  const el = document.querySelector<HTMLElement>(selector)
  if (!el) return
  const focusable = 'input, button, select, textarea, a[href], [tabindex]'
  const target = el.matches(focusable) ? el : el.querySelector<HTMLElement>(focusable)
  el.scrollIntoView({ block: 'nearest' })
  target?.focus()
}

export function LessonRunner() {
  const lesson = useLessonStore((s) => s.lesson)
  const index = useLessonStore((s) => s.step)
  const done = useLessonStore((s) => s.done)
  const mode = useModeStore((s) => s.mode)
  const playing = useTimeStore((s) => s.isPlaying)
  const heading = useRef<HTMLHeadingElement>(null)
  const step = lesson?.steps[index]
  const ended = !!lesson && index >= lesson.steps.length
  const away = !!lesson && mode !== lesson.mode
  const box = useBox(step && !away ? step.highlight : undefined)
  // a lesson may watch the stem tissue while another view is showing
  useTissue()

  useEffect(() => {
    if (!step?.waitFor || done) return
    useLessonStore.getState().poll()
    const id = setInterval(() => useLessonStore.getState().poll(), POLL_MS)
    return () => clearInterval(id)
  }, [step, done])

  // a new step is read from its heading; when the card closes, focus goes back where it came from
  useEffect(() => {
    heading.current?.focus()
  }, [index, lesson])
  useEffect(() => {
    const opener = document.activeElement
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [])

  const exit = useCallback(() => {
    dropLessonBackup()
    useLessonStore.getState().exit()
  }, [])

  if (!lesson) return null
  const { go, doIt } = useLessonStore.getState()
  const last = index === lesson.steps.length - 1

  return (
    <>
      {box && !done && <div className="lesson-spot" aria-hidden="true" style={box} />}
      {box && done && <div className="lesson-spot lit" aria-hidden="true" style={box} />}
      <div
        className="lesson-card"
        role="dialog"
        aria-labelledby="lesson-card-title"
        aria-describedby="lesson-card-text"
        onKeyDown={(e) => {
          if (e.key !== 'Escape') return
          e.stopPropagation()
          if (ended) exit()
          else go(lesson.steps.length)
        }}
      >
        <p className="lesson-progress">{ended ? lesson.title : m.lessons.step(index + 1, lesson.steps.length)}</p>
        <h2 id="lesson-card-title" ref={heading} tabIndex={-1}>
          {ended ? m.lessons.endHeading : lesson.title}
        </h2>
        <p id="lesson-card-text">{ended ? m.lessons.endText : step?.text}</p>
        {ended ? (
          <div className="btn-row">
            {hasLessonBackup() && (
              <button
                type="button"
                className="btn primary"
                onClick={() => {
                  useLessonStore.getState().exit()
                  void restoreLessonBackup()
                }}
              >
                {m.lessons.restore}
              </button>
            )}
            <button type="button" className="btn" onClick={exit}>
              {m.lessons.keep}
            </button>
          </div>
        ) : (
          <>
            <p className="lesson-status" role="status">
              {away ? m.lessons.elsewhere : step?.waitFor ? (done ? m.lessons.done : playing ? m.lessons.waiting : m.lessons.paused) : ''}
            </p>
            <div className="btn-row">
              <button type="button" className="btn" onClick={() => go(index - 1)} disabled={index === 0}>
                {m.lessons.back}
              </button>
              {away ? (
                <button type="button" className="btn" onClick={() => useModeStore.getState().setMode(lesson.mode)} onFocus={MODES[lesson.mode].preload}>
                  {m.lessons.goThere}
                </button>
              ) : (
                <>
                  {step?.setup && (
                    <button type="button" className="btn" data-lesson-do onClick={doIt}>
                      {m.lessons.doIt}
                    </button>
                  )}
                  {step?.highlight && (
                    <button type="button" className="btn" onClick={() => focusTarget(step.highlight!)}>
                      {m.lessons.showMe}
                    </button>
                  )}
                </>
              )}
              <button type="button" className={`btn ${done || !step?.waitFor ? 'primary' : ''}`} data-lesson-next onClick={() => go(index + 1)}>
                {!step?.waitFor || done ? (last ? m.lessons.finish : m.lessons.next) : m.lessons.skip}
              </button>
              <button type="button" className="btn" onClick={() => go(lesson.steps.length)}>
                {m.lessons.exit}
              </button>
            </div>
          </>
        )}
      </div>
    </>
  )
}
