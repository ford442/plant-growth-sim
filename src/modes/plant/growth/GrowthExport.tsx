import { useSimStore } from '../../../stores/simStore'
import { toastError } from '../../../stores/toastStore'
import { m } from '../../../i18n'
import type { GrowthFile } from './growthData'

/** Plant mode's data files, among the session's own (`SessionControls`). */
export function GrowthExport() {
  const shared = useSimStore((s) => s.ecosystem !== null)
  const get = (file: GrowthFile) => () => {
    void import('./growthData').then(
      (data) => data.downloadGrowth(file),
      (e: unknown) => toastError(m.growthData.failed(e instanceof Error ? e.message : String(e))),
    )
  }
  return (
    <div className="growth-data" role="group" aria-label={m.growthData.label}>
      <span className="stat-label">{m.growthData.label}</span>
      <div className="btn-row">
        <button className="btn" onClick={get('history')} title={m.growthData.historyTitle}>
          {m.growthData.history}
        </button>
        <button className="btn" onClick={get('census')} disabled={!shared} title={m.growthData.censusTitle}>
          {m.growthData.census}
        </button>
        <button className="btn" onClick={get('json')} title={m.growthData.jsonTitle}>
          {m.growthData.json}
        </button>
      </div>
    </div>
  )
}
