import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { growthText as t } from '../../../i18n/growth'
import type { HistoryRecord } from '../../../simulation/plantSession'
import { isFounder, type RunChange } from '../../../simulation/variant'
import { useComparisonStore } from '../../../stores/comparisonStore'
import { useSessionStore } from '../../../stores/sessionStore'
import { useSimStore } from '../../../stores/simStore'
import { compareInputs, type CompareInput } from './compareInputs'
import { runComparison } from './runComparison'

const same = (a: RunChange, b: RunChange) => JSON.stringify(a) === JSON.stringify(b)

/** What the picker offers first: something else than now. */
const firstOther = (input: CompareInput): RunChange => ('choices' in input ? input.choices.find((c) => !same(c.change, input.now))!.change : input.now)

/** "What if…": one input, another value for it, and the button that grows that run. */
export function ComparePicker({ run, comparing }: { run: readonly HistoryRecord[]; comparing: boolean }) {
  // (hand-set weather stands still and a climate's is not read, so this does not re-render every step)
  const state = useSimStore(
    useShallow((s) => ({ species: s.species, soilProfile: s.soilProfile, preset: s.climate.preset, offsets: s.climate.offsets, manual: s.climate.manual, weather: s.climate.manual ? s.weather : null })),
  )
  const inputs = compareInputs({ ...state, climate: { ...useSimStore.getState().climate, ...state }, weather: state.weather ?? useSimStore.getState().weather })
  const growing = useComparisonStore((s) => s.growing)
  const busy = useSessionStore((s) => s.replay !== null)
  const [inputId, setInputId] = useState(inputs[0].id)
  const [picked, setPicked] = useState<{ id: string; change: RunChange } | null>(null)

  // (the climate may have been switched off since: then its inputs are not there any more)
  const input = inputs.find((i) => i.id === inputId) ?? inputs[0]
  const change = picked?.id === input.id && picked.change.input === input.now.input ? picked.change : firstOther(input)
  const pick = (c: RunChange) => setPicked({ id: input.id, change: c })

  if (!isFounder(run[0].id, run[0].seed)) {
    return (
      <div className="compare">
        <span className="stat-label">{t.compare}</span>
        <p className="tissue-note">{t.notFounder}</p>
      </div>
    )
  }

  return (
    <div className="compare">
      <span className="stat-label">{t.compare}</span>
      <div className="compare-pick">
        <select aria-label={t.input} value={input.id} onChange={(e) => setInputId(e.target.value)}>
          {inputs.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
        {'choices' in input && (
          <select aria-label={t.value} value={input.choices.findIndex((c) => same(c.change, change))} onChange={(e) => pick(input.choices[+e.target.value].change)}>
            {input.choices.map((c, i) => (
              <option key={c.name} value={i}>
                {same(c.change, input.now) ? t.now(c.name) : c.name}
              </option>
            ))}
          </select>
        )}
      </div>
      {'slider' in input && 'value' in change && (
        <div className="control">
          <label>
            {t.value}
            <span className="val">{input.slider.text(change.value)}</span>
          </label>
          <input type="range" aria-label={t.value} min={input.slider.min} max={input.slider.max} step={input.slider.step} value={change.value} onChange={(e) => pick(input.change(+e.target.value))} />
        </div>
      )}
      <div className="btn-row">
        {growing ? (
          <button className="btn" onClick={() => growing.abort()}>
            {t.cancel}
          </button>
        ) : (
          <button className="btn" disabled={busy} title={t.compareHint} onClick={() => void runComparison(change)}>
            {t.grow}
          </button>
        )}
        {comparing && !growing && (
          <button className="btn" onClick={() => useComparisonStore.setState({ comparison: null })}>
            {t.clear}
          </button>
        )}
      </div>
      <p className="muted small">{t.compareHint}</p>
    </div>
  )
}
