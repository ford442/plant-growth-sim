import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { SpeciesId } from '../../../simulation/species'
import { smoothstep } from '../../../simulation/color'
import { useDisplayStore } from '../../../stores/displayStore'
import { useSimStore } from '../../../stores/simStore'
import { InstanceLayer } from '../cellular/instances'
import { COLOR, HEX, LEAF_COLOUR, mixColor } from '../cellular/palette'
import { LEAF_ANATOMY, leafSection, poreWidth, type LeafCellKind } from './anatomy'
import { carbonDot, CARBON_DOTS, waterDot, WATER_SLOTS, type Dot } from './gasFlow'
import { BLADE_Y, SECTION_H, SECTION_SCALE as S, SECTION_W, SECTION_X } from './geometry'
import { Caption, ScaleBar } from './labels'
import type { ShownLeaf } from './shown'
import { m } from '../../../i18n'

/**
 * The leaf cut across: skin, green cells, a vein and the stomata in the lower skin, with the water
 * going out and the carbon dioxide coming in. Laid out once per species (`anatomy.ts`); the cells
 * are only repainted when the leaf's water or its season has moved.
 */

const CAP_CELLS = 520
const CAP_ROUND = 1400
const CAP_PLASTIDS = 1400

const Z_ROUND = 0.01
const Z_PLASTID = 0.03
const Z_GUARD = 0.04
const Z_DOT = 0.06

const WALLS: Record<LeafCellKind, keyof typeof COLOR> = {
  epidermis: 'leafSkinWall',
  palisade: 'palisadeWall',
  spongy: 'spongyWall',
  sheath: 'sheathWall',
  xylem: 'vesselWall',
  phloem: 'phloemWall',
}
/** Wall thickness, µm, and how much of the cell is green enough to yellow. */
const WALL_UM: Record<LeafCellKind, number> = { epidermis: 1.3, palisade: 0.7, spongy: 0.8, sheath: 0.9, xylem: 1.5, phloem: 0.7 }

const wall = new THREE.Color()
const fill = new THREE.Color()
const dot: Dot = { x: 0, y: 0, fade: 0, vapour: false }

interface Layers {
  boxes: InstanceLayer
  rounds: InstanceLayer
  plastids: InstanceLayer
  guards: InstanceLayer
  dots: InstanceLayer
}

export function LeafSection({ species, shown }: { species: SpeciesId; shown: ShownLeaf }) {
  const colourSafe = useDisplayStore((s) => s.colourSafe)
  const leaf = useMemo(() => leafSection(species), [species])
  const refs = {
    boxes: useRef<THREE.InstancedMesh>(null),
    rounds: useRef<THREE.InstancedMesh>(null),
    plastids: useRef<THREE.InstancedMesh>(null),
    guards: useRef<THREE.InstancedMesh>(null),
    dots: useRef<THREE.InstancedMesh>(null),
  }
  const layers = useRef<Layers | null>(null)
  const painted = useRef('')

  useFrame(() => {
    if (!layers.current) {
      const { boxes, rounds, plastids, guards, dots } = refs
      if (!boxes.current || !rounds.current || !plastids.current || !guards.current || !dots.current) return
      layers.current = {
        boxes: new InstanceLayer(boxes.current, CAP_CELLS),
        rounds: new InstanceLayer(rounds.current, CAP_ROUND),
        plastids: new InstanceLayer(plastids.current, CAP_PLASTIDS),
        guards: new InstanceLayer(guards.current, 64),
        dots: new InstanceLayer(dots.current, WATER_SLOTS + CARBON_DOTS),
      }
    }
    const L = layers.current
    const { stomata, water, flux, fixing, leaves } = shown.current
    const { phenology, waterStatus } = useSimStore.getState()
    const bare = leaves <= 0.001
    const wilt = bare ? 1 : 1 - smoothstep(0.35, 0.95, water)
    const yellow = bare ? 1 : phenology.senescence

    const key = `${species}:${colourSafe}:${wilt.toFixed(2)}:${yellow.toFixed(2)}:${waterStatus.toFixed(1)}`
    if (key !== painted.current) {
      painted.current = key
      L.boxes.reset()
      L.rounds.reset()
      L.plastids.reset()
      for (const cell of leaf.cells) {
        wall.copy(COLOR[WALLS[cell.kind]])
        fill.copy(COLOR[LEAF_COLOUR[cell.kind]])
        const wood = cell.kind === 'xylem'
        if (wood) mixColor(fill, fill, COLOR.air, smoothstep(0.35, 0.1, waterStatus))
        else {
          if (cell.kind === 'palisade' || cell.kind === 'spongy') mixColor(fill, fill, COLOR.yellowing, 0.6 * yellow)
          mixColor(fill, fill, COLOR.wilted, 0.45 * wilt)
        }
        const k = 0.92 + 0.12 * cell.tone
        wall.multiplyScalar(k)
        fill.multiplyScalar(k)
        const w = cell.w * S
        const h = cell.h * S
        const inset = 2 * WALL_UM[cell.kind] * S
        // a limp cell draws in from its wall
        const limp = wood ? 1 : 1 - 0.16 * wilt
        const layer = cell.round ? L.rounds : L.boxes
        const z = cell.round ? Z_ROUND : 0
        layer.add(cell.x * S, cell.y * S, z, w, h, wall)
        layer.add(cell.x * S, cell.y * S, z + 0.005, (w - inset) * limp, (h - inset) * limp, fill)
      }
      // the waxy cuticle over the upper skin
      L.boxes.add(0, (leaf.thickness + 1.2) * S, 0, SECTION_W, 2.6 * S, COLOR.cuticle)
      mixColor(fill, COLOR.chloroplast, COLOR.yellowing, yellow)
      for (const p of leaf.plastids) L.plastids.add(p.x * S, p.y * S, Z_PLASTID, p.size * S, p.size * S * 0.8, fill)
      L.boxes.flush()
      L.rounds.flush()
      L.plastids.flush()
    }

    // guard cells, cut across their middle: apart by what the pore gapes
    L.guards.reset()
    const gape = poreWidth(stomata, LEAF_ANATOMY[species])
    mixColor(fill, COLOR.guard, COLOR.wilted, 0.65 * wilt)
    // full cells are round; empty ones sag
    const width = leaf.guardWidth
    const height = leaf.skin * (0.72 + 0.16 * stomata)
    for (const x of leaf.stomata) {
      for (const side of [-1, 1]) {
        const cx = (x + side * (gape / 2 + width / 2)) * S
        const cy = leaf.skin * 0.46 * S
        L.guards.add(cx, cy, Z_GUARD, width * S, height * S, COLOR.guardWall)
        L.guards.add(cx + side * 0.5 * S, cy, Z_GUARD + 0.005, (width - 2.6) * S, (height - 2.6) * S, fill)
        L.guards.add(cx + side * 0.8 * S, cy + 1.5 * S, Z_GUARD + 0.008, 3 * S, 2.6 * S, COLOR.chloroplast)
      }
    }
    L.guards.flush()

    L.dots.reset()
    for (let i = 0; i < WATER_SLOTS && !bare; i++) {
      if (!waterDot(leaf, i, shown.seconds, flux * leaves, dot)) break
      const size = (dot.vapour ? 4.2 : 3.4) * S * dot.fade
      L.dots.add(dot.x * S, dot.y * S, Z_DOT, size, size, dot.vapour ? COLOR.vapour : COLOR.water)
    }
    for (let i = 0; i < CARBON_DOTS && !bare; i++) {
      if (!carbonDot(leaf, i, shown.seconds, fixing * leaves, dot)) break
      const size = 3.4 * S * dot.fade
      L.dots.add(dot.x * S, dot.y * S, Z_DOT, size, size, COLOR.carbon)
    }
    L.dots.flush()
  })

  const { palisadeRows, thickness } = LEAF_ANATOMY[species]
  const top = SECTION_H / 2
  const half = SECTION_W / 2
  const spongyTop = palisadeRows > 1 ? 0.42 : palisadeRows ? 0.55 : 0.9
  const labels: { kind: keyof typeof LEAF_COLOUR; y: number }[] = [
    { kind: 'epidermis', y: thickness - leaf.skin / 2 },
    ...(palisadeRows ? [{ kind: 'palisade' as const, y: thickness * 0.72 }] : []),
    { kind: 'xylem', y: leaf.vein.y + (palisadeRows ? 5 : 8) },
    { kind: 'spongy', y: thickness * spongyTop * 0.48 },
    { kind: 'stomata', y: 2 },
  ]

  return (
    <group position={[SECTION_X, 0, 0]}>
      <mesh position={[0, 0, -0.03]}>
        <planeGeometry args={[SECTION_W, SECTION_H]} />
        <meshBasicMaterial color={COLOR.background} fog={false} toneMapped={false} />
      </mesh>
      {/* four edges as segments, not a LineLoop: WebGPURenderer does not draw LineLoop */}
      <lineSegments position={[0, 0, -0.02]}>
        <bufferGeometry>
          <bufferAttribute
            attach="attributes-position"
            args={[
              new Float32Array([
                -half, -top, 0, half, -top, 0,
                half, -top, 0, half, top, 0,
                half, top, 0, -half, top, 0,
                -half, top, 0, -half, -top, 0,
              ]),
              3,
            ]}
          />
        </bufferGeometry>
        <lineBasicMaterial color="#3f6f46" fog={false} toneMapped={false} />
      </lineSegments>

      <group position={[0, BLADE_Y, 0]}>
        <instancedMesh ref={refs.boxes} args={[undefined, undefined, CAP_CELLS]}>
          <planeGeometry args={[1, 1]} />
          <meshBasicMaterial fog={false} toneMapped={false} />
        </instancedMesh>
        <instancedMesh ref={refs.rounds} args={[undefined, undefined, CAP_ROUND]}>
          <circleGeometry args={[0.5, 24]} />
          <meshBasicMaterial fog={false} toneMapped={false} />
        </instancedMesh>
        <instancedMesh ref={refs.plastids} args={[undefined, undefined, CAP_PLASTIDS]}>
          <circleGeometry args={[0.5, 10]} />
          <meshBasicMaterial fog={false} toneMapped={false} />
        </instancedMesh>
        <instancedMesh ref={refs.guards} args={[undefined, undefined, 64]}>
          <circleGeometry args={[0.5, 24]} />
          <meshBasicMaterial fog={false} toneMapped={false} />
        </instancedMesh>
        <instancedMesh ref={refs.dots} args={[undefined, undefined, WATER_SLOTS + CARBON_DOTS]}>
          <circleGeometry args={[0.5, 12]} />
          <meshBasicMaterial fog={false} toneMapped={false} />
        </instancedMesh>
        {labels.map(({ kind, y }) => (
          <Caption key={kind} at={[half + 0.1, y * S]} place="start" color={colourSafe ? `color-mix(in srgb, ${HEX[LEAF_COLOUR[kind]]} 70%, white)` : HEX[LEAF_COLOUR[kind]]}>
            {kind === 'xylem' ? m.leaf.vein : m.leaf.kind[kind].label}
          </Caption>
        ))}
      </group>
      <Caption at={[0, top + 0.24]} title>{m.leaf.section}</Caption>
      <ScaleBar at={[0, -top - 0.2]} um={50} scale={S} />
    </group>
  )
}
