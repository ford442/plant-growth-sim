import * as THREE from 'three'

/**
 * The branch cylinder: radius 1 at y = 0, `endRadius` at y = 1. Unlike three's
 * `CylinderGeometry` its caps share the rim's outward normals and only turn to ±y at their
 * centre, so an end shades as a rounded one. Neighbouring segments overlap across every
 * joint, and a flat-lit cap showing through there draws a bright ring around the stem.
 * UVs: u around, v along.
 */
export function createBranchGeometry(sides: number, capped: boolean, endRadius = 1): THREE.BufferGeometry {
  const position: number[] = []
  const normal: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const slope = 1 - endRadius // the side of a cone faces a little upwards
  const l = Math.hypot(1, slope)
  for (const y of [0, 1]) {
    const r = y === 0 ? 1 : endRadius
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2
      const x = Math.sin(a)
      const z = Math.cos(a)
      position.push(x * r, y, z * r)
      normal.push(x / l, slope / l, z / l)
      uv.push(k / sides, y)
    }
  }
  const top = sides + 1
  for (let k = 0; k < sides; k++) index.push(k, k + 1, top + k, k + 1, top + k + 1, top + k)
  if (capped) {
    const base = position.length / 3
    position.push(0, 0, 0, 0, 1, 0)
    normal.push(0, -1, 0, 0, 1, 0)
    uv.push(0.5, 0, 0.5, 1)
    for (let k = 0; k < sides; k++) index.push(base, k + 1, k, base + 1, top + k, top + k + 1)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(index)
  return g
}
