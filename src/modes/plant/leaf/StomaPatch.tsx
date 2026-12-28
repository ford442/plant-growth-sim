import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { SpeciesId } from '../../../simulation/species'
import { smoothstep } from '../../../simulation/color'
import { useDisplayStore } from '../../../stores/displayStore'
import { InstanceLayer } from '../cellular/instances'
import { COLOR, mixColor } from '../cellular/palette'
import { LEAF_ANATOMY, leafPatch, poreWidth } from './anatomy'
import { PATCH_R, PATCH_SCALE, PATCH_X } from './geometry'
import { paintEpidermis } from './paintEpidermis'
import { createStomaShape, guardMiddle, shapeStoma, stripIndex, type StomaShape } from './stomaShape'
import type { ShownLeaf } from './shown'
import { Caption, ScaleBar } from './labels'
import { m } from '../../../i18n'

const TEXTURE_SIZE = 384
/** Most stomata a patch holds (the oak's). */
const CAP = 8
/** Chloroplasts drawn in one guard cell. */
const PLASTIDS = 5

const PARTS = ['guard', 'lumen', 'pore'] as const

/** The underside of the leaf, face-on: every stoma opens and shuts with the simulated conductance. */
export function StomaPatch({ species, shown }: { species: SpeciesId; shown: ShownLeaf }) {
  const colourSafe = useDisplayStore((s) => s.colourSafe) // the skin is repainted in the palette in use
  const stomata = useMemo(() => leafPatch(species), [species])
  const { stomaLength, grass } = LEAF_ANATOMY[species]

  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = TEXTURE_SIZE
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    return t
  }, [])
  useEffect(() => () => texture.dispose(), [texture])
  useEffect(() => {
    const ctx = (texture.image as HTMLCanvasElement).getContext('2d')
    if (!ctx) return
    paintEpidermis(ctx, TEXTURE_SIZE, species)
    texture.needsUpdate = true
  }, [texture, species, colourSafe])

  // one shape for all of them, rewritten as the pore moves; the instances only place it
  const shape = useMemo(() => {
    const at = createStomaShape()
    const geometry = {} as Record<keyof StomaShape, THREE.BufferGeometry>
    for (const part of PARTS) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(at[part], 3))
      g.setIndex(stripIndex(part === 'pore' ? 1 : 2))
      geometry[part] = g
    }
    return { at, geometry, gape: -1, grass: false }
  }, [])
  useEffect(() => () => PARTS.forEach((part) => shape.geometry[part].dispose()), [shape])

  const meshes = useRef<Partial<Record<(typeof PARTS)[number], THREE.InstancedMesh | null>>>({})
  const lumen = useRef<THREE.MeshBasicMaterial>(null)
  const skin = useRef<THREE.MeshBasicMaterial>(null)
  const dotsRef = useRef<THREE.InstancedMesh>(null)
  const dots = useRef<InstanceLayer | null>(null)

  useEffect(() => {
    const o = new THREE.Object3D()
    for (const part of PARTS) {
      const mesh = meshes.current[part]
      if (!mesh) continue
      stomata.forEach((s, i) => {
        o.position.set(s.x * PATCH_SCALE, s.y * PATCH_SCALE, 0)
        o.rotation.set(0, 0, s.angle)
        o.scale.setScalar(stomaLength * PATCH_SCALE)
        o.updateMatrix()
        mesh.setMatrixAt(i, o.matrix)
      })
      mesh.count = stomata.length
      mesh.instanceMatrix.needsUpdate = true
    }
  }, [stomata, stomaLength])

  useFrame(() => {
    const { stomata: open, water, leaves } = shown.current
    const gape = poreWidth(open, LEAF_ANATOMY[species]) / stomaLength
    if (Math.abs(gape - shape.gape) > 1e-4 || shape.grass !== grass) {
      shape.gape = gape
      shape.grass = grass
      shapeStoma(gape, grass, shape.at)
      for (const part of PARTS) shape.geometry[part].attributes['position'].needsUpdate = true
    }
    // guard cells full of water are bright; limp ones, and the skin of a wilting leaf, dull
    const wilt = leaves > 0 ? 1 - smoothstep(0.35, 0.95, water) : 1
    if (lumen.current) mixColor(lumen.current.color, COLOR.guard, COLOR.wilted, 0.65 * wilt)
    skin.current?.color.setRGB(1 - 0.25 * wilt, 1 - 0.32 * wilt, 1 - 0.5 * wilt)

    if (!dotsRef.current) return
    dots.current ??= new InstanceLayer(dotsRef.current, CAP * PLASTIDS * 2)
    const layer = dots.current
    layer.reset()
    const d = stomaLength * PATCH_SCALE
    for (const s of stomata) {
      const c = Math.cos(s.angle)
      const n = Math.sin(s.angle)
      for (let k = 0; k < PLASTIDS * 2; k++) {
        const y = (((k % PLASTIDS) + 0.5) / PLASTIDS - 0.5) * 0.7
        const x = guardMiddle(y, gape, grass) * (k < PLASTIDS ? -1 : 1)
        const size = d * (grass ? 0.05 : 0.075)
        layer.add(s.x * PATCH_SCALE + (x * c - y * n) * d, s.y * PATCH_SCALE + (x * n + y * c) * d, 0, size, size, COLOR.chloroplast)
      }
    }
    layer.flush()
  })

  const colour = { guard: COLOR.guardWall, lumen: COLOR.guard, pore: COLOR.pore }
  return (
    <group position={[PATCH_X, 0, 0]}>
      <mesh>
        <circleGeometry args={[PATCH_R, 96]} />
        <meshBasicMaterial ref={skin} map={texture} fog={false} toneMapped={false} />
      </mesh>
      {PARTS.map((part, i) => (
        <instancedMesh
          key={part}
          ref={(mesh) => {
            meshes.current[part] = mesh
          }}
          args={[shape.geometry[part], undefined, CAP]}
          position={[0, 0, 0.01 * (i + 1)]}
          frustumCulled={false}
        >
          <meshBasicMaterial ref={part === 'lumen' ? lumen : null} color={colour[part]} side={THREE.DoubleSide} fog={false} toneMapped={false} />
        </instancedMesh>
      ))}
      <instancedMesh ref={dotsRef} args={[undefined, undefined, CAP * PLASTIDS * 2]} position={[0, 0, 0.04]}>
        <circleGeometry args={[0.5, 12]} />
        <meshBasicMaterial fog={false} toneMapped={false} />
      </instancedMesh>
      <Caption at={[0, PATCH_R + 0.24]} title>{m.leaf.underside}</Caption>
      <ScaleBar at={[0, -PATCH_R - 0.2]} um={20} scale={PATCH_SCALE} />
    </group>
  )
}
