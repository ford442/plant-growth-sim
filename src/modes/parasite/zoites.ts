/** What the tissue and the cell view both draw zoites with. */

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { STAGE_DEFS, type AgentStage } from '../../simulation/parasite/stages'
import { crescentGeometry } from './bodyGeometry'

export const AGENT_ORDER: AgentStage[] = ['tachyzoite', 'bradyzoite', 'sporozoite', 'merozoite']

/** Evenly spread directions on a sphere — used for rosette and cyst packing. */
export function fibonacciDirection(i: number, n: number, out: THREE.Vector3): THREE.Vector3 {
  const y = n === 1 ? 0 : 1 - (i / (n - 1)) * 2
  const r = Math.sqrt(Math.max(0, 1 - y * y))
  const theta = i * 2.399963229728653
  return out.set(Math.cos(theta) * r, y, Math.sin(theta) * r)
}

export function useAgentGeometries() {
  const geometries = useMemo(() => {
    const out = {} as Record<AgentStage, THREE.BufferGeometry>
    for (const stage of AGENT_ORDER) {
      const def = STAGE_DEFS[stage]
      out[stage] = crescentGeometry({
        length: def.length,
        width: def.width,
        // bradyzoites are the more strongly curved of the two (research §2.2)
        bend: stage === 'bradyzoite' ? 0.19 : 0.14,
        radialSegments: 10,
        lengthSegments: 18,
      })
    }
    return out
  }, [])
  useEffect(() => () => Object.values(geometries).forEach((g) => g.dispose()), [geometries])
  return geometries
}
