import { useLayoutEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { GARDEN_WIDTH, cellWidth, layerHeight } from '../../../simulation/ecosystem/volume'
import type { GardenField } from '../../../simulation/ecosystem/overlay'
import type { SoilGrid } from '../../../simulation/ecosystem/soilKernel'
import { gardenField, useGardenField } from '../../../stores/simInterest'
import { usePlantViewStore } from '../../../stores/plantViewStore'
import { useSimStore } from '../../../stores/simStore'
import { useDisplayStore } from '../../../stores/displayStore'
import { exposedCells, maxExposed, overlayRamp } from './soilVoxels'

/** Seconds between two looks at the soil (which moves eight times a simulated day). */
const REFRESH = 0.2

/**
 * The shared soil as a block of voxels, cut open at the slider: one instanced mesh of the cells
 * that show (about 11 000 of 131 000), placed when the cut moves and coloured when the soil does.
 */
export function SoilBlock({ grid, keep }: { grid: SoilGrid; keep: number }) {
  const overlay = usePlantViewStore((s) => s.gardenOverlay)
  useGardenField(overlay)
  const mesh = useRef<THREE.InstancedMesh>(null)
  const capacity = maxExposed(grid)
  const cells = useMemo(() => exposedCells(grid, keep), [grid, keep])
  const width = cellWidth(grid)
  const height = layerHeight(grid)
  /** The reading that is on screen, and the time since the last look. */
  const drawn = useRef<{ field: GardenField | null; safe: boolean; since: number }>({ field: null, safe: false, since: REFRESH })

  useLayoutEffect(() => {
    const m = mesh.current
    if (!m) return
    const matrix = new THREE.Matrix4()
    const { nx, nz } = grid
    cells.forEach((cell, i) => {
      const x = cell % nx
      const z = Math.floor(cell / nx) % nz
      const k = Math.floor(cell / (nx * nz))
      matrix.setPosition((x + 0.5) * width - GARDEN_WIDTH / 2, -(k + 0.5) * height, (z + 0.5) * width - GARDEN_WIDTH / 2)
      m.setMatrixAt(i, matrix)
    })
    m.count = cells.length
    m.instanceMatrix.needsUpdate = true
    m.instanceColor ??= new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3).fill(0.05), 3)
    drawn.current = { field: null, safe: false, since: REFRESH }
  }, [cells, grid, width, height, capacity])

  useFrame((_, dt) => {
    const m = mesh.current
    const d = drawn.current
    d.since += dt
    if (!m?.instanceColor || d.since < REFRESH) return
    d.since = 0
    const { ecosystem, soilProfile } = useSimStore.getState()
    const field = ecosystem && gardenField(ecosystem, soilProfile, overlay)
    const safe = useDisplayStore.getState().colourSafe
    if (!field || (field === d.field && safe === d.safe) || field.grid.nx !== grid.nx || field.grid.nz !== grid.nz || field.grid.nk !== grid.nk) return
    d.field = field
    d.safe = safe
    const linear = linearRamp(overlayRamp(overlay, safe))
    const out = m.instanceColor.array as Float32Array
    for (let i = 0; i < cells.length; i++) {
      const c = field.cells[cells[i]] * 3
      out[i * 3] = linear[c]
      out[i * 3 + 1] = linear[c + 1]
      out[i * 3 + 2] = linear[c + 2]
    }
    m.instanceColor.needsUpdate = true
  })

  return (
    <instancedMesh key={capacity} ref={mesh} args={[undefined, undefined, capacity]} frustumCulled={false} receiveShadow>
      <boxGeometry args={[width * 0.97, height * 0.95, width * 0.97]} />
      <meshStandardMaterial roughness={1} metalness={0} />
    </instancedMesh>
  )
}

const linearRamps = new WeakMap<Uint8Array, Float32Array>()

/** A ramp in the renderer's working space (linear), which is what an instance colour is taken as. */
function linearRamp(srgb: Uint8Array): Float32Array {
  let out = linearRamps.get(srgb)
  if (!out) {
    const c = new THREE.Color()
    out = new Float32Array(srgb.length)
    for (let i = 0; i < srgb.length; i += 3) c.setRGB(srgb[i] / 255, srgb[i + 1] / 255, srgb[i + 2] / 255, THREE.SRGBColorSpace).toArray(out, i)
    linearRamps.set(srgb, out)
  }
  return out
}
