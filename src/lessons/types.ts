/**
 * A guided lesson as data. A step says what to look at, can do itself (`setup`) and can say when
 * it has happened (`waitFor`). Both work only on the stores they are handed: the lessons add no
 * simulation code, and a node test can run every one against the pure sim.
 */
import type { SimMode } from '../stores/modeStore'

export interface LessonStepSpec<S> {
  text: string
  /** CSS selector of the control or readout to spotlight. */
  highlight?: string
  /** The step is done in the 3D view: ring the control, and leave the view as bright as it is. */
  inView?: boolean
  /** Do what the step asks ("Do it for me"). */
  setup?: (stores: S) => void
  /** Has it happened? `mark` is what `mark()` read when the step began (or just before it was done for you). */
  waitFor?: (stores: S, mark: number) => boolean
  mark?: (stores: S) => number
  /** The most simulated days `waitFor` takes after `setup`; a test holds the sim to it. */
  timeoutDays?: number
}

export interface LessonSpec<S> {
  id: string
  mode: SimMode
  title: string
  summary: string
  /** Put the sim into the known state the lesson starts from (the visitor's session is set aside first). */
  prepare: (stores: S) => void
  steps: LessonStepSpec<S>[]
}

/** A step bound to its stores: what the runner and the tests see. */
export interface LessonStep {
  text: string
  highlight?: string | undefined
  inView?: boolean | undefined
  setup?: (() => void) | undefined
  waitFor?: ((mark: number) => boolean) | undefined
  mark?: (() => number) | undefined
  timeoutDays?: number | undefined
}

export interface Lesson {
  id: string
  mode: SimMode
  title: string
  summary: string
  prepare: () => void
  steps: LessonStep[]
}

export function defineLesson<S>(stores: S, spec: LessonSpec<S>): Lesson {
  return {
    id: spec.id,
    mode: spec.mode,
    title: spec.title,
    summary: spec.summary,
    prepare: () => spec.prepare(stores),
    steps: spec.steps.map(({ text, highlight, inView, setup, waitFor, mark, timeoutDays }) => ({
      text,
      highlight,
      inView,
      timeoutDays,
      setup: setup && (() => setup(stores)),
      waitFor: waitFor && ((at: number) => waitFor(stores, at)),
      mark: mark && (() => mark(stores)),
    })),
  }
}
