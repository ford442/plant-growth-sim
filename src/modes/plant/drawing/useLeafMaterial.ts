import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { describeRenderer } from '../../../rendering'
import { QUALITY } from '../../../rendering/quality'
import { useQualityStore } from '../../../stores/qualityStore'
import { useSimStore } from '../../../stores/simStore'
import { leafAppearance, relaxWetness } from './leafAppearance'
import { createLeafMaterial, type LeafMaterial } from './leafMaterial'

/**
 * The leaf of one plant, kept in step with the simulation: the classic material until (and unless)
 * the renderer is a node one and the TSL leaf has loaded, so the leaves are never missing.
 *
 * Called from a component that outlives the leaf mesh: the mesh is re-keyed on every L-system
 * stage and the material must not be rebuilt — or flash back to the fallback — each time.
 *
 * `baseColor` is the species' healthy leaf: both materials do the water-stress tint themselves,
 * continuously. `id` is the individual of the bed whose water and nutrition it shows; the focused
 * plant without one.
 */
export function useLeafMaterial(baseColor: string, id?: string): LeafMaterial {
  const gl = useThree((s) => s.gl)
  const nodeRenderer = describeRenderer(gl) !== 'webgl'
  const detail = useQualityStore((s) => QUALITY[s.quality].leafDetail)
  // later colours go through update() below, not a new material
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const classic = useMemo(() => createLeafMaterial(baseColor, detail), [detail])
  useEffect(() => () => classic.dispose(), [classic])

  const [node, setNode] = useState<LeafMaterial | null>(null)
  const wetness = useRef(0)
  useEffect(() => {
    if (!nodeRenderer) return
    let alive = true
    let created: LeafMaterial | null = null
    // dynamic: keeps three/webgpu + three/tsl out of the WebGL-only bundle path
    import('./tsl/leafNodeMaterial')
      .then((m) => {
        if (!alive) return
        created = m.createLeafNodeMaterial(baseColor)
        setNode(created)
      })
      .catch((err) => console.warn('[Leaf] TSL material unavailable — keeping the standard material', err))
    return () => {
      alive = false
      created?.dispose()
      setNode(null)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeRenderer])
  const leaf = node ?? classic

  // Views derive from pure state each frame instead of subscribing (AGENTS.md conventions).
  useFrame((_, dt) => {
    const s = useSimStore.getState()
    const plant = (id !== undefined && s.plot.find((p) => p.id === id)) || s
    const target = leafAppearance({
      waterStatus: plant.waterStatus,
      nutrientStatus: plant.nutrientStatus,
      light: s.weather.light,
      humidity: s.weather.humidity,
      precipitation: s.weather.precipitation,
      wind: s.weather.wind,
    })
    wetness.current = relaxWetness(wetness.current, target.wetness, dt)
    leaf.update(target, baseColor, wetness.current)
  })

  return leaf
}
