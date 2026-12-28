import { useParasiteStore } from '../../stores/parasiteStore'
import { OBJECTIVE_IDS, OBJECTIVES, objectiveBlocked, type ObjectiveId } from '../../simulation/parasite/objectives'
import { availablePassage } from '../../simulation/parasite/world'
import { pm } from '../../i18n/parasite'

/** Objective picker, progress, transmission route and the event log. */
export function ObjectivePanel() {
  const objective = useParasiteStore((s) => s.objective)
  const progress = useParasiteStore((s) => s.progress)
  const config = useParasiteStore((s) => s.config)
  const world = useParasiteStore((s) => s.world)
  const setObjective = useParasiteStore((s) => s.setObjective)
  const passage = useParasiteStore((s) => s.passage)
  const reset = useParasiteStore((s) => s.reset)

  const def = OBJECTIVES[objective]
  const blocked = objectiveBlocked(objective, config.modifiers)
  const route = availablePassage(world, config)
  const log = world.log.slice(-7).reverse()

  return (
    <div className="panel objective-panel">
      <h3>{pm.objective.heading}</h3>

      <select
        className="objective-select"
        aria-label={pm.objective.heading}
        value={objective}
        onChange={(e) => setObjective(e.target.value as ObjectiveId)}
      >
        {OBJECTIVE_IDS.map((id) => (
          <option key={id} value={id}>
            {OBJECTIVES[id].name}
          </option>
        ))}
      </select>

      <p className="gem-blurb">{def.brief}</p>
      <p className="objective-how">{def.how}</p>

      <div className="status-bar">
        <div className="bar-track">
          <div
            className="bar-fill"
            style={{
              width: `${progress.progress * 100}%`,
              background:
                progress.status === 'won' ? '#4ade80' : progress.status === 'lost' ? '#f87171' : '#5eead4',
            }}
          />
        </div>
        <div className="objective-metric">{progress.metric}</div>
      </div>

      {progress.status !== 'active' && (
        <div className={`objective-result ${progress.status}`}>
          <strong>{progress.status === 'won' ? pm.objective.complete : pm.objective.over}</strong>
          <span>{progress.reason}</span>
          <button className="btn primary" onClick={reset}>
            {pm.objective.again}
          </button>
        </div>
      )}

      {blocked && <div className="gem-note tone-warn">{blocked}</div>}

      <ul className="objective-detail">
        {progress.detail.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>

      {route && (
        <button className="btn passage-btn" onClick={passage} title={route.detail}>
          {route.label}
          <span className="passage-detail">{route.detail}</span>
        </button>
      )}

      <div className="status-label">{pm.objective.log}</div>
      <ul className="event-log">
        {log.map((e) => (
          <li key={e.id} className={`event ${e.kind}`}>
            <span className="event-hour">{formatHours(e.hour)}</span>
            {e.text}
          </li>
        ))}
        {log.length === 0 && <li className="event muted">{pm.objective.emptyLog}</li>}
      </ul>
    </div>
  )
}

function formatHours(h: number): string {
  if (h < 24) return `${h.toFixed(0)} h`
  if (h < 24 * 90) return `${(h / 24).toFixed(1)} d`
  return `${(h / (24 * 30)).toFixed(1)} mo`
}
