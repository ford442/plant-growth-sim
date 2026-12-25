import { useState } from 'react'
import { downloadTimeLapseGLB, timeLapseRecords } from '../../components/plantExport'
import { recordFor } from '../../components/plant/viewedHistory'
import { usePlantViewStore } from '../../stores/plantViewStore'
import { useSimStore } from '../../stores/simStore'
import { m } from '../../i18n'

/**
 * The focused plant's timeline: one record per simulated day (`simStore.history`). Dragging shows
 * that day's plant in the architecture and roots views; the simulation is not rewound and keeps
 * running ("Live" goes back). The same records make the GLB time-lapse.
 */
export function HistoryScrubber() {
  // the ring buffer gets a new array once per simulated day, so this re-renders at most that often
  const history = useSimStore((s) => s.history)
  const day = usePlantViewStore((s) => s.historyDay)
  const setDay = usePlantViewStore((s) => s.setHistoryDay)
  const [exporting, setExporting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const viewed = recordFor(history, day)
  const first = history[0]?.day ?? 0
  const last = history[history.length - 1]?.day ?? 0
  const frames = timeLapseRecords(history).length

  const exportTimeLapse = async () => {
    setExporting(true)
    setError(null)
    try {
      const r = history[history.length - 1]
      await downloadTimeLapseGLB(`timelapse-${r.species}-day${r.day}.glb`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="history-scrubber control">
      <label>
        {m.timeline.label}
        <span className="val">{viewed ? m.timeline.value(viewed.day, viewed.height.toFixed(2)) : m.timeline.live}</span>
      </label>
      <input
        type="range"
        min={first}
        max={last}
        step={1}
        value={viewed?.day ?? last}
        disabled={history.length < 2}
        aria-label={m.timeline.slider}
        onChange={(e) => setDay(+e.target.value)}
      />
      <div className="btn-row">
        <button className="btn" onClick={() => setDay(null)} disabled={day === null} title={m.timeline.liveTitle}>
          {m.timeline.liveButton}
        </button>
        <button
          className="btn"
          onClick={exportTimeLapse}
          disabled={exporting || frames < 2}
          title={m.timeline.exportTitle(frames)}
        >
          {m.timeline.export}
        </button>
      </div>
      {error && <div className="stat-label">{m.timeline.failed(error)}</div>}
    </div>
  )
}
