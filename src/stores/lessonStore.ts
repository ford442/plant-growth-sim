/**
 * The running lesson: which one, which step, and whether the step has happened. Mode-agnostic and
 * view-only; the lesson's own closures do anything that touches a simulation.
 */
import { create } from 'zustand'
import type { Lesson } from '../lessons/types'
import { useModeStore } from './modeStore'

export interface LessonState {
  lesson: Lesson | null
  /** Index into `lesson.steps`; `steps.length` is the closing card. */
  step: number
  /** The current step's `waitFor` has been true at least once. */
  done: boolean
  /** What the step's `mark()` read. */
  mark: number
  start: (lesson: Lesson) => void
  go: (step: number) => void
  /** Run the step's `setup` for the visitor. */
  doIt: () => void
  /** Look at `waitFor` again. */
  poll: () => void
  exit: () => void
}

function enter(lesson: Lesson, step: number) {
  const s = lesson.steps[step]
  const mark = s?.mark?.() ?? 0
  return { step, mark, done: false }
}

export const useLessonStore = create<LessonState>((set, get) => ({
  lesson: null,
  step: 0,
  done: false,
  mark: 0,
  start: (lesson) => {
    useModeStore.getState().setMode(lesson.mode)
    lesson.prepare()
    set({ lesson, ...enter(lesson, 0) })
  },
  go: (step) => {
    const { lesson } = get()
    if (!lesson || step < 0 || step > lesson.steps.length) return
    set(enter(lesson, step))
  },
  doIt: () => {
    const { lesson, step } = get()
    const s = lesson?.steps[step]
    if (!s?.setup) return
    // read before, so that a step can wait for a change that `setup` makes at once
    const mark = s.mark?.() ?? 0
    s.setup()
    set({ mark })
    get().poll()
  },
  poll: () => {
    const { lesson, step, done, mark } = get()
    if (done) return
    if (lesson?.steps[step]?.waitFor?.(mark)) set({ done: true })
  },
  exit: () => set({ lesson: null, step: 0, done: false, mark: 0 }),
}))
