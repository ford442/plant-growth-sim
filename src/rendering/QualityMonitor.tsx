import { PerformanceMonitor } from '@react-three/drei'
import { useQualityStore } from '../stores/qualityStore'

/** No frame rate reaches this, so drei calls `onDecline` for every window: a once-a-second sampler. */
const everyWindow = (): [number, number] => [Infinity, Infinity]
const sample = ({ fps }: { fps: number }) => useQualityStore.getState().sample(fps)

/**
 * Feeds the measured frame rate to the quality store. drei's `<PerformanceMonitor>` does the
 * measuring; the rules for moving a tier are the repo's own (`lod/adaptiveLod.ts`), not its
 * incline / decline thresholds. Mount it only while the scene renders continuously: it times
 * frames by the wall clock, so an idle gap would read as a very slow second.
 */
export function QualityMonitor() {
  const auto = useQualityStore((s) => s.auto)
  if (!auto) return null
  return <PerformanceMonitor ms={1000} iterations={1} threshold={0} bounds={everyWindow} onDecline={sample} />
}
