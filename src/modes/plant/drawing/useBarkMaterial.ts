import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import { useThree } from '@react-three/fiber'
import { describeRenderer } from '../../../rendering'
import { createBarkMaterial, type BarkMaterial } from './barkMaterial'
import type { PlantColors } from './plantColors'

/**
 * The bark of one plant, in its current colours. The classic material until (and unless)
 * the renderer is a node one and the TSL bark has loaded, so the branches are never
 * missing. Owned here: call it from a component that outlives the re-keyed meshes.
 */
export function useBarkMaterial(colors: PlantColors, twigRadius: number): BarkMaterial {
  const gl = useThree((s) => s.gl)
  const nodeRenderer = describeRenderer(gl) !== 'webgl'
  // built once; later colours go through update() below, not a new material
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const classic = useMemo(() => createBarkMaterial(colors), [])
  useEffect(() => () => classic.dispose(), [classic])

  const [node, setNode] = useState<BarkMaterial | null>(null)
  useEffect(() => {
    if (!nodeRenderer) return
    let alive = true
    let created: BarkMaterial | null = null
    // dynamic: keeps three/webgpu + three/tsl out of the WebGL-only bundle path
    import('./tsl/barkNodeMaterial')
      .then((m) => {
        if (!alive) return
        created = m.createBarkNodeMaterial(colors, twigRadius)
        setNode(created)
      })
      .catch((err) => console.warn('[Bark] TSL material unavailable — keeping the standard material', err))
    return () => {
      alive = false
      created?.dispose()
      setNode(null)
    }
    // the ridge size belongs to the species; colours go through update()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nodeRenderer, twigRadius])

  const bark = node ?? classic
  useLayoutEffect(() => bark.update(colors), [bark, colors])
  return bark
}
