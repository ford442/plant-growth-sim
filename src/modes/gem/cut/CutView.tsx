import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { KEY_LIGHT_POSITION, describeRenderer } from '../../../rendering'
import { motionDelta } from '../../../rendering/motion'
import { QUALITY } from '../../../rendering/quality'
import { polyhedronEdges, polyhedronExtents, polyhedronToMesh, type Polyhedron } from '../../../simulation/CrystalHabit'
import { GEMSTONE_PRESETS, type GemstoneDef } from '../../../simulation/GemstonePresets'
import { CUT_DESIGNS } from '../../../simulation/lapidary/cuts'
import { designDepth, pleochroicColor } from '../../../simulation/lapidary/grade'
import { zoneProfile } from '../../../simulation/lapidary/zoning'
import { useGemStore } from '../../../stores/gemStore'
import { useLapidaryStore, type CutStone } from '../../../stores/lapidaryStore'
import { useQualityStore } from '../../../stores/qualityStore'
import { Phantoms } from '../Phantoms'
import { createStarInputs, orientStar } from '../asterism'
import { glowLevel } from '../../../simulation/GemOptics'
import { gemGlow } from '../gemGlow'
import { useGemMaterial } from '../useGemMaterial'
import { cutEdges, cutGeometry } from './cutGeometry'
import { stonePose, type StonePose } from './pose'
import { TracedGemMaterial } from './tracedMaterial'

/** How often a growing crystal is cut again, at most. */
const REFIT_MS = 250
/** World size (half-lengths) the rough and the finished stone are shown at. */
const ROUGH_SIZE = 2
const STONE_SIZE = 1.55
const CENTRE = new THREE.Vector3(0, 1.25, 0)
/** Turntable speed, and how much faster the lamp goes round than the stone, radians per second. */
const YAW_RATE = 0.16
const LAMP_RATE = 0.7
const LAMP_REST = new THREE.Vector3(...KEY_LIGHT_POSITION).normalize()
const UP = new THREE.Vector3(0, 1, 0)

/** Keeps the stone on the bench up to date with the crystal while the view is open. */
function useLiveStone(): CutStone | null {
  useEffect(() => {
    const { refit } = useLapidaryStore.getState()
    refit()
    let timer: ReturnType<typeof setTimeout> | null = null
    const off = useGemStore.subscribe((now, before) => {
      if (now.gemstone !== before.gemstone) refit()
      else if (now.crystal !== before.crystal || now.geology !== before.geology) {
        timer ??= setTimeout(() => {
          timer = null
          refit()
        }, REFIT_MS)
      }
    })
    return () => {
      off()
      if (timer) clearTimeout(timer)
    }
  }, [])
  return useLapidaryStore((s) => s.stone)
}

/** The classic renderer's traced material: null while the quality tier, the design or the renderer rules it out. */
function useTraced(stone: CutStone, bounces: number): TracedGemMaterial | null {
  const classic = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  // a dome has no facets to trace: it is drawn by the physical material, with its star
  const wanted = classic && bounces > 0 && CUT_DESIGNS[stone.cut].style !== 'cabochon'
  const traced = useMemo(() => (wanted ? new TracedGemMaterial() : null), [wanted])
  useEffect(() => () => traced?.dispose(), [traced])
  return traced
}

function Stone({ stone, def, phantoms }: { stone: CutStone; def: GemstoneDef; phantoms: boolean }) {
  const mesh = useRef<THREE.Mesh>(null)
  const edges = useRef<THREE.LineSegments>(null)
  const rough = useRef<THREE.Group>(null)
  const lamp = useRef<THREE.PointLight>(null)
  const lampBead = useRef<THREE.Mesh>(null)

  const bounces = useQualityStore((s) => QUALITY[s.quality].gemBounces)
  const star = useMemo(createStarInputs, [])
  const physical = useGemMaterial(def, { star })
  const traced = useTraced(stone, bounces)
  // the traced stone is only there once the environment it looks into has loaded
  const environment = useThree((s) => s.scene.environment)
  const [hasEnvironment, setHasEnvironment] = useState(environment !== null)

  const { design, fit, grade } = stone
  const geometry = useMemo(() => cutGeometry(design, fit.rotation), [design, fit.rotation])
  const outline = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(cutEdges(design, fit.rotation), 3))
    return g
  }, [design, fit.rotation])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(() => () => outline.dispose(), [outline])
  useEffect(() => traced?.setGeometry(geometry), [traced, geometry])
  useEffect(() => {
    traced?.setStone(def, fit, stone.rough, zoneProfile(def, useGemStore.getState().crystal, grade.appearance, grade.zones), grade.appearance)
  }, [traced, def, fit, stone.rough, grade])

  /** What the frame loop works towards, worked out once per stone. */
  const target = useMemo(() => {
    const extent = polyhedronExtents(stone.rough)
    const ys = design.faces.flatMap((f) => f.verts.map((v) => v[1]))
    return {
      roughScale: (2 * ROUGH_SIZE) / Math.max(extent.length, extent.width, 1e-6),
      stoneScale: STONE_SIZE / Math.max(fit.scale * CUT_DESIGNS[stone.cut].lengthRatio, 1e-6),
      middle: ((Math.max(...ys) + Math.min(...ys)) / 2) * fit.scale,
      depth: designDepth(design),
      radius: useGemStore.getState().crystal.nuclei[0].radius,
    }
  }, [stone, design, fit])

  const shown = useRef({ yaw: 0, lamp: 0, finished: useLapidaryStore.getState().finished ? 1 : 0, roughScale: 0, stoneScale: 0 })
  const tmp = useMemo(
    () => ({
      pose: { crystal: new THREE.Quaternion(), offset: new THREE.Vector3(), scale: 1 } as StonePose,
      lamp: new THREE.Vector3(),
      view: new THREE.Vector3(),
      axis: new THREE.Vector3(),
    }),
    [],
  )

  useFrame(({ camera, scene, gl }, dt) => {
    if (!mesh.current) return
    const { finished, turntable } = useLapidaryStore.getState()
    const st = shown.current
    if (st.roughScale === 0) Object.assign(st, { roughScale: target.roughScale, stoneScale: target.stoneScale })
    const ease = 1 - Math.exp(-dt / 0.18)
    st.finished += ((finished ? 1 : 0) - st.finished) * ease
    if (Math.abs(st.finished - (finished ? 1 : 0)) < 1e-4) st.finished = finished ? 1 : 0
    st.roughScale += (target.roughScale - st.roughScale) * ease
    st.stoneScale += (target.stoneScale - st.stoneScale) * ease
    if (turntable) {
      st.yaw += motionDelta(dt) * YAW_RATE
      st.lamp += motionDelta(dt) * LAMP_RATE
    }

    const pose = stonePose({ rotation: fit.rotation, place: fit.offset, middle: target.middle, yaw: st.yaw, finished: st.finished, roughScale: st.roughScale, stoneScale: st.stoneScale }, tmp.pose)
    const m = mesh.current
    m.position.copy(CENTRE).add(pose.offset)
    m.quaternion.copy(pose.crystal)
    m.scale.setScalar(Math.max(1e-4, fit.scale * pose.scale))
    if (edges.current) {
      edges.current.position.copy(m.position)
      edges.current.quaternion.copy(m.quaternion)
      edges.current.scale.copy(m.scale).multiplyScalar(1.001)
    }
    if (rough.current) {
      rough.current.visible = st.finished < 0.98
      // the ghost stays behind, growing thinner, as the stone lifts out
      rough.current.position.copy(CENTRE)
      rough.current.quaternion.copy(pose.crystal)
      rough.current.scale.setScalar(pose.scale)
      rough.current.traverse((o) => {
        const material = (o as THREE.Mesh).material as THREE.Material | undefined
        if (!material) return
        const opacity = (material.userData['opacity'] ??= material.opacity) as number
        material.opacity = opacity * (1 - st.finished)
        material.transparent = true
      })
    }

    // the lamp starts where the key light is and goes round the stone
    const direction = tmp.lamp.copy(LAMP_REST).applyAxisAngle(UP, st.lamp)
    lamp.current?.position.copy(CENTRE).addScaledVector(direction, 5)
    lampBead.current?.position.copy(CENTRE).addScaledVector(direction, 5)

    const { appearance } = grade
    gemGlow.current = glowLevel(appearance)
    const cubed = (scene.environment as THREE.CubeTexture | null)?.isCubeTexture ? scene.environment : null
    if ((cubed !== null) !== hasEnvironment) setHasEnvironment(cubed !== null)
    const drawn = traced && cubed ? traced.material : physical.material
    if (m.material !== drawn) m.material = drawn
    if (traced && cubed) {
      const size = gl.getDrawingBufferSize(drawSize)
      traced.update(camera, size.x, size.y, cubed, bounces, direction, turntable ? 14 : 6)
      return
    }
    // light crosses the stone and comes back: the path its colour is graded over
    physical.update(appearance, 0, pose.scale, 2 * target.depth)
    tmp.view.copy(camera.position).sub(m.position).normalize()
    tmp.axis.set(0, 1, 0).applyQuaternion(pose.crystal)
    const angle = THREE.MathUtils.radToDeg(Math.acos(Math.min(1, Math.abs(tmp.view.dot(tmp.axis)))))
    const r = Math.max(target.radius, 1e-6)
    physical.updateCut(pleochroicColor(appearance, angle), fit.scale / r, fit.offset.map((v) => v / r), grade.star)
    star.strength.value = 1.6 * grade.star
    star.light.copy(direction)
    star.color.set(appearance.body).lerp(WHITE, 0.6)
    orientStar(star, pose.crystal)
  })

  return (
    <group>
      <mesh ref={mesh} geometry={geometry} material={physical.material} />
      <lineSegments ref={edges} geometry={outline}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.1} depthWrite={false} />
      </lineSegments>
      <group ref={rough}>
        <GhostRough rough={stone.rough} color={def.swatch} />
        {phantoms && <Phantoms def={def} worldPerMm={1} />}
      </group>
      <pointLight ref={lamp} intensity={40} distance={14} />
      <mesh ref={lampBead}>
        <sphereGeometry args={[0.05, 16, 12]} />
        <meshBasicMaterial color="#fff6e0" toneMapped={false} />
      </mesh>
    </group>
  )
}

const WHITE = new THREE.Color('#ffffff')
const drawSize = new THREE.Vector2()

/** The crystal the stone is cut from, as tinted glass and an outline, in mm. */
function GhostRough({ rough, color }: { rough: Polyhedron; color: string }) {
  const { faces, outline } = useMemo(() => {
    const mesh = polyhedronToMesh(rough)
    const faces = new THREE.BufferGeometry()
    faces.setAttribute('position', new THREE.BufferAttribute(mesh.positions, 3))
    faces.setAttribute('normal', new THREE.BufferAttribute(mesh.normals, 3))
    const outline = new THREE.BufferGeometry()
    outline.setAttribute('position', new THREE.BufferAttribute(polyhedronEdges(rough), 3))
    return { faces, outline }
  }, [rough])
  useEffect(
    () => () => {
      faces.dispose()
      outline.dispose()
    },
    [faces, outline],
  )
  return (
    <>
      <mesh geometry={faces} renderOrder={1}>
        <meshStandardMaterial color={color} transparent opacity={0.13} roughness={0.15} depthWrite={false} />
      </mesh>
      <lineSegments geometry={outline} renderOrder={2}>
        <lineBasicMaterial color={color} transparent opacity={0.55} depthWrite={false} />
      </lineSegments>
    </>
  )
}

/** The lapidary bench: the stone that would be cut, inside the ghost of its rough or out of it. */
export function CutView({ phantoms }: { phantoms: boolean }) {
  const stone = useLiveStone()
  if (!stone) return null
  return <Stone key={stone.gemstone} stone={stone} def={GEMSTONE_PRESETS[stone.gemstone]} phantoms={phantoms} />
}
