/**
 * Grows the other run of an A/B comparison, **on demand**: the first run's journal with one input
 * changed (`simulation/variant.ts`), replayed from its first step to the step the first is at. The
 * replay is the share links' own (in the sim worker where there is one), with their progress bar.
 *
 * On demand rather than live beside the first, because a second garden stepped all the time would
 * halve the speed of the first for as long as anyone forgot it was there.
 */
import { currentRun } from '../../../simulation/plantSession'
import { variantJournal, type FollowedRun, type RunChange } from '../../../simulation/variant'
import { regrow, type ReplayOptions } from '../../../persistence/shareLink'
import { inputsUntil, useComparisonStore } from '../../../stores/comparisonStore'
import { useSessionStore } from '../../../stores/sessionStore'
import { useSimStore, type SimState } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { toastError, toastInfo } from '../../../stores/toastStore'
import { simWorkerReady } from '../../../worker/start'
import { growthText } from '../../../i18n/growth'

export function followedRun(s: Pick<SimState, 'journal' | 'history' | 'weather'>): FollowedRun {
  const [first] = currentRun(s.history)
  return { journal: s.journal, id: first.id, seed: first.seed, since: first.day, weather: s.weather }
}

export async function runComparison(change: RunChange, options: Pick<ReplayOptions, 'yieldToHost'> = {}): Promise<void> {
  if (useComparisonStore.getState().growing) return
  const growing = new AbortController()
  useComparisonStore.setState({ growing })
  const time = useTimeStore.getState()
  time.pause() // both runs end on the same step
  try {
    const worker = await simWorkerReady()
    await worker?.pull() // the page's journal is stamped by the worker: get its last word
    const s = useSimStore.getState()
    const { steps } = s
    const run = followedRun(s)
    const journal = variantJournal(run, change)
    if (journal === run.journal) {
      toastInfo(growthText.same)
      return
    }
    const { history } = await regrow(journal, steps, {
      ...options,
      worker,
      signal: growing.signal,
      onProgress: (p) => useSessionStore.getState().setReplay({ ...p, comparison: true }),
    })
    useComparisonStore.setState({ comparison: { change, id: run.id, steps, inputs: inputsUntil(s.journal, steps), history } })
  } catch (e) {
    if (!growing.signal.aborted) toastError(growthText.failed(e instanceof Error ? e.message : String(e)))
  } finally {
    useSessionStore.getState().setReplay(null)
    useComparisonStore.setState({ growing: null })
    if (time.isPlaying) useTimeStore.getState().play()
  }
}
