import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import * as THREE from 'three'
import { motionTime } from '../../../rendering/motion'
import { smoothstep } from '../../../simulation/color'
import { stageOf } from '../../../simulation/LSystemMorph'
import { focusSeed } from '../../../simulation/plot'
import { useSimStore } from '../../../stores/simStore'
import { useTimeStore } from '../../../stores/timeStore'
import { heroScale } from '../drawing/heroScale'
import { heroSway } from '../drawing/heroSway'
import { seasonLook } from '../drawing/leafAppearance'
import { airNow } from '../drawing/litterLayer'
import { getMorphedPlant } from '../drawing/MorphedPlant'
import { viewedPhenologyNow, viewedProgressNow, viewedRecordNow } from '../drawing/viewedHistory'
import type { RootPose } from './rootSkeleton'
import { ShootPath } from './shootPath'
import { FLOW, PHASE_FREE, PHASE_SOIL, PHASE_STEM, PHASE_VAPOUR, WaterFlow, type Wind } from './waterFlow'
import { m as text } from '../../../i18n'

/**
 * The Roots view's water: particles that leave the soil where the sim says the
 * roots are drawing from it, run up the drawn roots, stem and branches, and
 * leave the leaves as vapour (`waterFlow.ts` holds the model; this is only
 * drawing). Everything is read from `useSimStore.getState()` inside useFrame —
 * no React re-render per tick — and the animation stops with the shared clock
 * when the sim is paused.
 */

/** Slice-front depth the particles ride at (the view's SLAB / 2 + the root lines). */
const Z_FRONT = 0.18
const REFRESH = 0.2 // s between re-aims of the emitters at the sink map, and measurements of the shoot
/** Width (m) of the stream in the stem; it narrows to a thread on the way to the leaf. */
const STEM_WIDTH = 0.05
const SIZE = { soil: 0.016, root: 0.02, stem: 0.016, vapour: 0.013 } as const
/** How much a parcel of vapour swells before it is gone. */
const SWELL = 1
const TINT = {
  soil: new THREE.Color('#7fcaff'),
  root: new THREE.Color('#33a8ff'),
  stem: new THREE.Color('#8fdcff'),
  vapour: new THREE.Color('#a9d6ea'),
}
/** Vapour starts fainter than liquid water: hundreds of parcels overlap, and the leaves must show through. */
const HAZE = 0.22

/** The plant drawn over the slice this frame (the timeline's day, or the live one). */
function heroNow() {
  const sim = useSimStore.getState()
  const viewed = viewedRecordNow()
  const species = viewed?.species ?? sim.species
  return {
    species,
    height: viewed?.height ?? sim.height,
    stage: stageOf(viewedProgressNow()),
    seed: viewed?.seed ?? focusSeed(sim),
    look: seasonLook(species, viewedPhenologyNow()),
  }
}

export function WaterFlowLayer({ pose }: { pose: RootPose }) {
  const flow = useMemo(() => new WaterFlow(pose.skeleton), [pose])
  const mesh = useRef<THREE.InstancedMesh>(null)
  const v = useMemo(() => ({ o: new THREE.Object3D(), sway: new THREE.Euler(), lean: new THREE.Matrix4(), tint: new THREE.Color() }), [])
  const clock = useRef(REFRESH)
  const shoot = useRef<{ key: string; path: ShootPath; version: number; look: string } | null>(null)
  const xylem = useRef<THREE.Group>(null)
  const vapour = useRef<THREE.Group>(null)
  const seen = useRef<{ version: number; field: ArrayLike<number> | null }>({ version: -1, field: null })

  useEffect(() => {
    // make sure the per-instance colour attribute exists before the first draw
    mesh.current?.setColorAt(0, TINT.root)
  }, [flow])

  useFrame((state, delta) => {
    const m = mesh.current
    if (!m) return
    const dt = Math.min(delta, 0.1)
    const sim = useSimStore.getState()
    const soil = sim.soil
    const posed = pose.update(soil)

    // the shoot: another plant object when it steps to its next stage, the same leaves by key
    const hero = heroNow()
    const key = `${hero.species}:${hero.seed}:${hero.stage}`
    if (shoot.current?.key !== key) {
      const path = new ShootPath(getMorphedPlant(hero.species, hero.stage, hero.seed))
      const from = shoot.current?.path.plant
      if (from) flow.reroute((leaf) => path.find(from, leaf))
      shoot.current = { key, path, version: -1, look: '' }
    }
    const { path } = shoot.current
    const plant = getMorphedPlant(hero.species, hero.stage, hero.seed)

    clock.current += dt
    if (clock.current >= REFRESH || shoot.current.version < 0) {
      clock.current = 0
      // re-aim the emitters when the sink map or the drawn roots changed
      if (seen.current.version !== pose.version || seen.current.field !== soil.uptakeField) {
        seen.current = { version: pose.version, field: soil.uptakeField }
        flow.setSources(posed, soil.uptakeField)
      }
      if (shoot.current.version !== plant.version || shoot.current.look !== hero.look.key) {
        shoot.current.version = plant.version
        shoot.current.look = hero.look.key
        path.measure(hero.look)
      }
    }
    path.scale = heroScale(hero.species, hero.height, plant.top)
    const top = plant.top * path.scale
    xylem.current?.position.set(0.12, top * 0.4, 0)
    vapour.current?.position.set(plant.bounds.max.x * path.scale + 0.08, top * 0.85, 0)

    const air = airNow(sim.weather.wind)
    const wind: Wind = [air.windX * air.wind, air.windZ * air.wind]
    flow.step(useTimeStore.getState().isPlaying ? dt : 0, posed, path, wind)

    heroSway(motionTime(state.clock.elapsedTime), sim.weather.wind, v.sway)
    v.lean.makeRotationFromEuler(v.sway)
    const { o, tint } = v
    let n = 0
    for (let i = 0; i < flow.capacity; i++) {
      const phase = flow.phase[i]
      if (phase === PHASE_FREE) continue
      const f = flow.fade[i]
      if (f <= 0.01) continue
      const kind = phase === PHASE_SOIL ? 'soil' : phase === PHASE_STEM ? 'stem' : phase === PHASE_VAPOUR ? 'vapour' : 'root'
      const y = flow.y[i]
      const jit = flow.jit[i]
      // in the slice's plane while underground; slides back onto the plant's own axis as it rises
      const up = smoothstep(0, FLOW.collar, y)
      // in the stem the stream fans across the width of the vessel bundle instead of a single file
      const fan = (jit - 0.5) * STEM_WIDTH * up * (kind === 'stem' ? 1 - flow.progress(i, path) : 0)
      o.position.set(flow.x[i] + fan, y, flow.z[i] + Z_FRONT * (1 - up) + (kind === 'soil' || kind === 'root' ? (jit - 0.5) * 0.03 : 0))
      if (y > 0) o.position.applyMatrix4(v.lean)
      const r = SIZE[kind] * (kind === 'vapour' ? 1 + SWELL * (1 - f) : f) * (0.8 + 0.5 * jit)
      o.scale.setScalar(r)
      o.updateMatrix()
      m.setMatrixAt(n, o.matrix)
      // additive: vapour fades by going dark, not by shrinking
      m.setColorAt(n, kind === 'vapour' ? tint.copy(TINT.vapour).multiplyScalar(HAZE * f) : TINT[kind])
      n++
    }
    m.count = n
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
  })

  return (
    <>
      <group ref={xylem} position={[0.12, 0.4, 0]}>
        <Callout>{text.soilScene.xylem}</Callout>
      </group>
      <group ref={vapour} position={[0.12, 0.8, 0]}>
        <Callout>{text.soilScene.vapour}</Callout>
      </group>
      <instancedMesh ref={mesh} args={[undefined, undefined, flow.capacity]} frustumCulled={false} renderOrder={10}>
        <sphereGeometry args={[1, 8, 6]} />
        {/* seen through the wood it runs in */}
        <meshBasicMaterial transparent depthWrite={false} depthTest={false} blending={THREE.AdditiveBlending} toneMapped={false} />
      </instancedMesh>
    </>
  )
}

function Callout({ children }: { children: string }) {
  return (
    <Html zIndexRange={[20, 0]} style={{ pointerEvents: 'none', transform: 'translate(0, -50%)' }}>
      <span className="soil-callout flow">{children}</span>
    </Html>
  )
}
