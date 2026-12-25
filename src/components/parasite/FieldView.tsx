/**
 * The Field view: the arena the behavioural layer plays out on, from above.
 *
 * Four draw calls however many animals there are — ground, odour heat layer,
 * rodents, cats — plus a predation flash and, under `?debug=1`, one line segment
 * per rodent showing where it is steering.
 *
 * Like every other view in this mode it holds no simulation: each frame it reads
 * `world.behaviour` out of the store and writes instance matrices. Scene units
 * are **metres** here rather than micrometres (the parent group scales them), so
 * the arena is 40 units across and the ground is to scale; the animals are not,
 * and `DRAW_SCALE` says why.
 *
 * The odour texture is uploaded only when the arena has actually settled — the
 * field changes four times a simulated hour, not sixty times a second — so a
 * paused scene uploads nothing at all.
 */

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { useHideWhileEmpty } from '../../rendering/instancing/useHideWhileEmpty'
import { motionTime } from '../../rendering/motion'
import { ARENA_SIZE, ODOUR_CELLS } from '../../simulation/parasite/behaviour/arena'
import { inBurrow } from '../../simulation/parasite/behaviour/rodent'
import { useFieldViewStore } from '../../stores/fieldViewStore'
import { useParasiteStore } from '../../stores/parasiteStore'
import { writeOdourTexture, ODOUR_TEXTURE_BYTES } from './field/fieldTexture'
import { DRAW_SCALE, FELID_BODY_M, FIELD_PALETTE, RODENT_BODY_M, rodentColor } from './field/palette'

/** Instance capacity. The guards cap a saved arena at these, so a tier change never reallocates. */
const RODENT_CAPACITY = 512
const FELID_CAPACITY = 64

/** How long the predation flash lasts, in wall-clock seconds. */
const FLASH_SECONDS = 1.6

export function FieldView() {
  const showOdour = useFieldViewStore((s) => s.showOdour)
  const showVectors = useFieldViewStore((s) => s.showVectors)

  const rodents = useRef<THREE.InstancedMesh>(null)
  const cats = useRef<THREE.InstancedMesh>(null)
  const burrows = useRef<THREE.InstancedMesh>(null)
  const heat = useRef<THREE.Mesh>(null)
  const flash = useRef<THREE.Mesh>(null)
  const vectors = useRef<THREE.LineSegments>(null)

  // One texture for the life of the view; its bytes are rewritten in place.
  const odour = useMemo(() => {
    const data = new Uint8ClampedArray(ODOUR_TEXTURE_BYTES)
    const texture = new THREE.DataTexture(data, ODOUR_CELLS, ODOUR_CELLS, THREE.RGBAFormat)
    texture.magFilter = THREE.LinearFilter
    texture.minFilter = THREE.LinearFilter
    texture.needsUpdate = true
    return { data, texture }
  }, [])
  useEffect(() => () => odour.texture.dispose(), [odour])

  const scratch = useMemo(
    () => ({
      matrix: new THREE.Matrix4(),
      position: new THREE.Vector3(),
      quaternion: new THREE.Quaternion(),
      scale: new THREE.Vector3(),
      color: new THREE.Color(),
      focalTint: new THREE.Color(FIELD_PALETTE.focal),
      up: new THREE.Vector3(0, 1, 0),
      /**
       * The odour array and settle count of the last upload. The array's
       * *identity* matters as well as the count: a reroll or a loaded save
       * replaces the arena with one whose settle count can be the same or lower,
       * and this view stays mounted across both.
       */
      uploadedOdour: null as Float64Array | null,
      uploadedSettles: -1,
      /** The arena this view's latched state belongs to. */
      arena: null as object | null,
      /** `firstPredationHour` last seen, so the flash fires on the change, not the value. */
      seenPredationHour: null as number | null,
      /** Elapsed time when the carrier was taken, or -1; and where it happened. */
      flashAt: -1,
      flashPos: new THREE.Vector3(),
      /** Reported stats, so the store is written only when a figure changes. */
      reported: '',
      vectorPositions: new Float32Array(RODENT_CAPACITY * 6),
    }),
    [],
  )

  const edges = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(ARENA_SIZE, 0.01, ARENA_SIZE)), [])
  useEffect(() => () => edges.dispose(), [edges])

  const burrowGeometry = useMemo(() => {
    const g = new THREE.CircleGeometry(0.5, 10)
    g.rotateX(-Math.PI / 2)
    return g
  }, [])
  useEffect(() => () => burrowGeometry.dispose(), [burrowGeometry])

  const vectorGeometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(scratch.vectorPositions, 3))
    return g
  }, [scratch])
  useEffect(() => () => vectorGeometry.dispose(), [vectorGeometry])

  useFrame((state) => {
    const now = motionTime(state.clock.elapsedTime)
    const { world } = useParasiteStore.getState()
    const b = world.behaviour
    const rodentMesh = rodents.current
    const catMesh = cats.current
    const burrowMesh = burrows.current
    if (!rodentMesh || !catMesh || !burrowMesh) return

    if (b === null) {
      rodentMesh.count = 0
      catMesh.count = 0
      burrowMesh.count = 0
      if (vectors.current) vectors.current.visible = false
      // the arena is gone, so nothing of it may stay on screen: the heat layer
      // and a ring still expanding would otherwise hang there for good, since
      // this branch returns before their own upkeep runs
      if (heat.current) heat.current.visible = false
      if (flash.current) flash.current.visible = false
      scratch.arena = null
      scratch.uploadedOdour = null
      scratch.uploadedSettles = -1
      scratch.seenPredationHour = null
      scratch.flashAt = -1
      return
    }

    // A different arena: drop everything latched about the last one.
    if (scratch.arena !== b) {
      scratch.arena = b
      scratch.uploadedOdour = null
      scratch.uploadedSettles = -1
      scratch.seenPredationHour = b.firstPredationHour
      scratch.flashAt = -1
    }

    // --- the odour field, uploaded only when it has changed ------------------
    if (heat.current) heat.current.visible = showOdour
    if (showOdour && (b.odour !== scratch.uploadedOdour || b.settles !== scratch.uploadedSettles)) {
      writeOdourTexture(b.odour, odour.data)
      odour.texture.needsUpdate = true
      scratch.uploadedOdour = b.odour
      scratch.uploadedSettles = b.settles
    }

    // --- rodents -------------------------------------------------------------
    let drawn = 0
    let infected = 0
    for (const r of b.rodents) {
      if (!r.alive || drawn >= RODENT_CAPACITY) continue
      const sheltering = inBurrow(r)
      scratch.position.set(r.pos.x, sheltering ? 0.05 : 0.16 * DRAW_SCALE, r.pos.z)
      scratch.quaternion.setFromAxisAngle(scratch.up, -r.heading)
      // a sheltering animal is drawn flattened into its hole rather than removed,
      // so the eye can still find it
      const body = RODENT_BODY_M * DRAW_SCALE * (sheltering ? 0.5 : 1)
      scratch.scale.set(body, body * (sheltering ? 0.3 : 1), body)
      scratch.matrix.compose(scratch.position, scratch.quaternion, scratch.scale)
      rodentMesh.setMatrixAt(drawn, scratch.matrix)

      scratch.color.set(sheltering ? FIELD_PALETTE.sheltering : rodentColor(r.fearGain))
      // the focal rodent — the one the tissue sim is actually about — is marked
      if (r.id === b.focalId) {
        scratch.color.lerp(scratch.focalTint, 0.45)
        scratch.flashPos.set(r.pos.x, 0.3, r.pos.z)
      }
      rodentMesh.setColorAt(drawn, scratch.color)

      if (showVectors) {
        const o = drawn * 6
        const reach = 2.5
        scratch.vectorPositions[o] = r.pos.x
        scratch.vectorPositions[o + 1] = 0.3
        scratch.vectorPositions[o + 2] = r.pos.z
        scratch.vectorPositions[o + 3] = r.pos.x + Math.cos(r.heading) * reach
        scratch.vectorPositions[o + 4] = 0.3
        scratch.vectorPositions[o + 5] = r.pos.z + Math.sin(r.heading) * reach
      }

      if (r.infectedHours !== null || r.id === b.focalId) infected++
      drawn++
    }
    rodentMesh.count = drawn
    rodentMesh.instanceMatrix.needsUpdate = true
    if (rodentMesh.instanceColor) rodentMesh.instanceColor.needsUpdate = true

    // --- burrows -------------------------------------------------------------
    let holes = 0
    for (const r of b.rodents) {
      if (holes >= RODENT_CAPACITY) break
      scratch.position.set(r.burrow.x, 0.01, r.burrow.z)
      scratch.quaternion.identity()
      scratch.scale.setScalar(0.5 * DRAW_SCALE)
      scratch.matrix.compose(scratch.position, scratch.quaternion, scratch.scale)
      burrowMesh.setMatrixAt(holes, scratch.matrix)
      holes++
    }
    burrowMesh.count = holes
    burrowMesh.instanceMatrix.needsUpdate = true

    // --- cats ----------------------------------------------------------------
    let felids = 0
    for (const c of b.cats) {
      if (felids >= FELID_CAPACITY) break
      scratch.position.set(c.pos.x, 0.22 * DRAW_SCALE, c.pos.z)
      const heading = Math.atan2(c.pos.z - c.territory.z, c.pos.x - c.territory.x)
      scratch.quaternion.setFromAxisAngle(scratch.up, -heading)
      const body = FELID_BODY_M * DRAW_SCALE
      scratch.scale.set(body, body, body)
      scratch.matrix.compose(scratch.position, scratch.quaternion, scratch.scale)
      catMesh.setMatrixAt(felids, scratch.matrix)
      scratch.color.set(c.pursuingId === null ? FIELD_PALETTE.felid : FIELD_PALETTE.hunting)
      catMesh.setColorAt(felids, scratch.color)
      felids++
    }
    catMesh.count = felids
    catMesh.instanceMatrix.needsUpdate = true
    if (catMesh.instanceColor) catMesh.instanceColor.needsUpdate = true

    // --- the predation flash --------------------------------------------------
    // `focalPredated` is set for one simulation step, which a frame can miss, so
    // the flash is latched off the predation count instead.
    // The flash marks the *carrier* being taken, so it latches on
    // `firstPredationHour` changing. Watching the predation count would fire it
    // again for every rodent a cat took afterwards, at the carrier's last
    // position; watching `focalPredated`, which is set for one simulation step,
    // would miss it whenever a frame fell between steps.
    if (b.firstPredationHour !== scratch.seenPredationHour) {
      scratch.seenPredationHour = b.firstPredationHour
      if (b.firstPredationHour !== null) scratch.flashAt = now
    }
    if (flash.current) {
      // R3F restarts `state.clock` when the frameloop changes, so a negative age
      // means the clock moved under us rather than that the flash is in the
      // future: drop it instead of letting it hang on screen
      const age = scratch.flashAt < 0 ? Infinity : now - scratch.flashAt
      if (age < 0) scratch.flashAt = -1
      const alive = age >= 0 && age < FLASH_SECONDS
      flash.current.visible = alive
      if (alive) {
        const t = age / FLASH_SECONDS
        flash.current.position.copy(scratch.flashPos)
        flash.current.scale.setScalar(1 + t * 14)
        const material = flash.current.material as THREE.MeshBasicMaterial
        material.opacity = (1 - t) * 0.7
      }
    }

    if (showVectors && vectors.current) {
      vectors.current.visible = true
      vectorGeometry.setDrawRange(0, drawn * 2)
      const attribute = vectorGeometry.getAttribute('position') as THREE.BufferAttribute
      attribute.needsUpdate = true
    } else if (vectors.current) {
      vectors.current.visible = false
    }

    // --- what the sidebar reports, only when a figure moves --------------------
    const line = `${drawn}/${infected}/${felids}/${b.predations}`
    if (line !== scratch.reported) {
      scratch.reported = line
      useFieldViewStore.getState().setStats({ rodents: drawn, infected, cats: felids, predations: b.predations })
    }
  })

  // after the useFrame that sets the counts, so the guard sees this frame's
  useHideWhileEmpty(rodents)
  useHideWhileEmpty(cats)
  useHideWhileEmpty(burrows)

  return (
    <group>
      {/* ground, to scale */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow={false}>
        <planeGeometry args={[ARENA_SIZE, ARENA_SIZE]} />
        <meshStandardMaterial color={FIELD_PALETTE.ground} roughness={0.95} metalness={0} />
      </mesh>

      {/* the cat-odour field, blended over it. Always mounted, shown by the
          frame loop, so turning it off or losing the arena cannot leave a stale
          sheet behind. */}
      <mesh ref={heat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.02, 0]} visible={false}>
        <planeGeometry args={[ARENA_SIZE, ARENA_SIZE]} />
        <meshBasicMaterial map={odour.texture} transparent depthWrite={false} opacity={0.85} />
      </mesh>

      {/* the arena's edge, so the bounds are legible */}
      <lineSegments position={[0, 0.05, 0]} geometry={edges}>
        <lineBasicMaterial color={FIELD_PALETTE.edge} transparent opacity={0.8} />
      </lineSegments>

      {/* a circle is built in the XY plane, so it has to be laid down onto the
          ground; the instance matrices carry no rotation of their own */}
      <instancedMesh ref={burrows} args={[burrowGeometry, undefined, RODENT_CAPACITY]} frustumCulled={false} visible={false}>
        <meshBasicMaterial color={FIELD_PALETTE.burrow} transparent opacity={0.9} />
      </instancedMesh>

      <instancedMesh ref={rodents} args={[undefined, undefined, RODENT_CAPACITY]} frustumCulled={false} visible={false}>
        <capsuleGeometry args={[0.32, 0.7, 3, 7]} />
        <meshStandardMaterial roughness={0.5} metalness={0.05} emissiveIntensity={0.3} />
      </instancedMesh>

      <instancedMesh ref={cats} args={[undefined, undefined, FELID_CAPACITY]} frustumCulled={false} visible={false}>
        <capsuleGeometry args={[0.34, 0.95, 4, 9]} />
        <meshStandardMaterial roughness={0.42} metalness={0.08} emissiveIntensity={0.35} />
      </instancedMesh>

      {/* predation flash: an expanding ring where the carrier was taken */}
      <mesh ref={flash} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.3, 0]} visible={false}>
        <ringGeometry args={[0.8, 1.15, 48]} />
        <meshBasicMaterial color={FIELD_PALETTE.hunting} transparent opacity={0} depthWrite={false} />
      </mesh>

      {showVectors && (
        <lineSegments ref={vectors} geometry={vectorGeometry} visible={false}>
          <lineBasicMaterial color={FIELD_PALETTE.focal} transparent opacity={0.55} />
        </lineSegments>
      )}
    </group>
  )
}
