import * as THREE from 'three'
import { cross, dot, faceArea, mul, sub, type Mat3, type Polyhedron, type Vec3 } from '../../../simulation/CrystalHabit'
import { FACET_KINDS } from '../../../simulation/lapidary/cuts'

const DOME = FACET_KINDS.indexOf('dome')
const key = (v: Vec3) => v.map((x) => Math.round(x * 1e5)).join()

/**
 * A cut stone as a mesh: its design turned the way it lies in the crystal, so that +Y is the c-axis
 * for every gem material, in units of half its width. Facets are flat; a dome is shaded smooth, by
 * giving each corner the mean normal of the planes that meet there.
 */
export function cutGeometry(design: Polyhedron, rotation: Mat3): THREE.BufferGeometry {
  const smooth = new Map<string, Vec3>()
  for (const f of design.faces) {
    if (f.family !== DOME) continue
    const area = faceArea(f)
    for (const v of f.verts) {
      const n = smooth.get(key(v)) ?? [0, 0, 0]
      smooth.set(key(v), [n[0] + f.normal[0] * area, n[1] + f.normal[1] * area, n[2] + f.normal[2] * area])
    }
  }
  const position: number[] = []
  const normal: number[] = []
  const put = (v: Vec3, n: Vec3) => {
    position.push(...mul(rotation, v))
    const l = Math.hypot(...n)
    normal.push(...mul(rotation, [n[0] / l, n[1] / l, n[2] / l]))
  }
  for (const f of design.faces) {
    const at = (v: Vec3) => (f.family === DOME ? smooth.get(key(v))! : f.normal)
    const [a, b, c] = f.verts
    // clipping does not promise a winding: make it face outwards
    const outwards = dot(cross(sub(b, a), sub(c, a)), f.normal) >= 0
    for (let i = 1; i < f.verts.length - 1; i++) {
      const [p, q] = outwards ? [f.verts[i], f.verts[i + 1]] : [f.verts[i + 1], f.verts[i]]
      for (const v of [a, p, q]) put(v, at(v))
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  return g
}

/** Every facet edge as line segments, in the same frame; the edges between a dome's planes are left out. */
export function cutEdges(design: Polyhedron, rotation: Mat3): Float32Array {
  const seen = new Map<string, { a: Vec3; b: Vec3; domes: number }>()
  for (const f of design.faces) {
    f.verts.forEach((a, i) => {
      const b = f.verts[(i + 1) % f.verts.length]
      const k = [key(a), key(b)].sort().join('|')
      const edge = seen.get(k) ?? { a, b, domes: 0 }
      if (f.family === DOME) edge.domes++
      seen.set(k, edge)
    })
  }
  const out: number[] = []
  for (const { a, b, domes } of seen.values()) if (domes < 2) out.push(...mul(rotation, a), ...mul(rotation, b))
  return new Float32Array(out)
}
