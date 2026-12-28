import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { specimenPolyhedron } from '../../simulation/CrystalGrowth'
import { polyhedronEdges } from '../../simulation/CrystalHabit'
import type { GemstoneDef } from '../../simulation/GemstonePresets'
import { lerpColor } from '../../simulation/color'
import { useGemStore } from '../../stores/gemStore'

/** The outlines of the crystal's earlier selves, one per growth zone, in the crystal's frame. */
export function Phantoms({ def, worldPerMm }: { def: GemstoneDef; worldPerMm: number }) {
  const zones = useGemStore((s) => s.crystal.zones)
  const peak = useGemStore((s) => Math.round(s.crystal.peakTemperature / 10) * 10)
  // a phantom only survives if it is still inside the crystal (not dissolved)
  const rq = useGemStore((s) => Math.round(s.crystal.nuclei[0].radius * 20) / 20)
  const lines = useMemo(() => {
    // each recorded zone start is an old crystal surface: a phantom
    return zones.slice(1).filter((z) => z.radius < rq * 0.97).map((z) => {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(polyhedronEdges(specimenPolyhedron(def, z.h), worldPerMm), 3))
      const col = def.bodyColor(z.impurity, z.temperature, peak)
      return { g, color: lerpColor(col, '#ffffff', 0.25), key: `${z.age.toFixed(3)}` }
    })
  }, [zones, def, worldPerMm, peak, rq])
  useEffect(() => () => lines.forEach((l) => l.g.dispose()), [lines])
  return (
    <group>
      {lines.map((l) => (
        // opaque on purpose: opaque objects are captured by the transmission
        // pass, so the phantom is seen refracted through the gem
        <lineSegments key={l.key} geometry={l.g}>
          <lineBasicMaterial color={l.color} />
        </lineSegments>
      ))}
    </group>
  )
}
