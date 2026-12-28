import { useEffect, useState } from 'react'
import { frameStats } from '../rendering/frameStats'
import { tickStats } from '../stores/clockDriver'
import { useQualityStore } from '../stores/qualityStore'
import { useRendererStore } from '../stores/rendererStore'

/** How often the panel reads the counters, ms. */
const SAMPLE_MS = 500

const read = () => ({ ...frameStats, tickMs: tickStats.ms, at: performance.now() })

/**
 * The `?debug=1` frame statistics, over the viewport. It polls on a timer and draws HTML, so
 * watching it costs the canvas no frames: a paused, idle scene really shows 0 fps.
 */
export function DebugStats() {
  const [[before, now], setSamples] = useState(() => [read(), read()] as const)
  const quality = useQualityStore((s) => s.quality)
  const auto = useQualityStore((s) => s.auto)
  const renderer = useRendererStore((s) => s.active)
  const depth = useRendererStore((s) => s.depth)

  useEffect(() => {
    const timer = setInterval(() => setSamples(([, last]) => [last, read()] as const), SAMPLE_MS)
    return () => clearInterval(timer)
  }, [])

  const seconds = (now.at - before.at) / 1000
  const fps = seconds > 0 ? (now.frames - before.frames) / seconds : 0
  const rows: [string, string][] = [
    ['fps', fps.toFixed(0)],
    ['frame', fps > 0 ? `${now.frameMs.toFixed(1)} ms` : 'idle'],
    ['sim tick', `${now.tickMs.toFixed(2)} ms`],
    ['draw calls', String(now.drawCalls)],
    ['triangles', now.triangles.toLocaleString('en-US')],
    ['quality', `${quality}${auto ? '' : ' (pinned)'}`],
    ['renderer', renderer ?? 'none'],
    ['depth', depth ?? 'plain'],
  ]

  return (
    <dl className="debug-stats">
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}
