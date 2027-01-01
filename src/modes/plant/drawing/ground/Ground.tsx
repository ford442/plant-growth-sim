import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { describeRenderer } from '../../../../rendering'
import { QUALITY } from '../../../../rendering/quality'
import { wake } from '../../../../rendering/renderDemand'
import { normalTemperature } from '../../../../simulation/climate'
import { smoothstep } from '../../../../simulation/color'
import type { GardenField } from '../../../../simulation/ecosystem/overlay'
import { GARDEN_WIDTH } from '../../../../simulation/ecosystem/volume'
import { SOIL_COLS, cellMoisture, type SoilState } from '../../../../simulation/SoilField'
import { usePlantViewStore } from '../../../../stores/plantViewStore'
import { useQualityStore } from '../../../../stores/qualityStore'
import { gardenField, useGardenField } from '../../../../stores/simInterest'
import { useSimStore } from '../../../../stores/simStore'
import type { GroundProps } from '../GroundLayer'
import { relaxWetness } from '../leafAppearance'
import { SOIL_LOOK, WET_SOIL, soilWetness } from '../soilLook'
import { SproutLayer, sheetGeometry, soilTextures } from './groundMeshes'
import { COARSE_STEP, FADE, STEP, buildSheet, type Plot, type Sheet, type Spot } from './groundShape'
import { scatter } from './tufts'

/** Seconds between two looks at the water in the soil. */
const REFRESH = 0.25
/** Rain (mm/h) that keeps a film of water standing on the surface. */
const SOAKING = 2.5
/** What is left of a green tuft's tint in winter: straw. */
const STRAW = new THREE.Color(1.9, 1.05, 0.9)
const GREEN = new THREE.Color(1, 1, 1)

/**
 * The ground of the outdoor views: a textured sheet of the bed's soil, darker where it is wet, with
 * grass and moss away from the plants. The loose leaves on it are `LeafLitter`'s.
 *
 * A lazy chunk of its own (`GroundLayer.tsx`): the first load has no room for it.
 */
export default function Ground({ block, aroundFocus = false }: GroundProps) {
  const profile = useSimStore((s) => s.soilProfile)
  // where the stems stand: a string, so this only renders again when one comes or goes
  const standing = useSimStore((s) => s.plot.map((p) => `${p.x},${p.z}`).join(' '))
  const centre = useSimStore((s) => {
    const p = aroundFocus && s.plot.find((ind) => ind.id === s.focusId)
    return p ? `${p.x},${p.z}` : '0,0'
  })
  const quality = useQualityStore((s) => s.quality)
  // (the garden's block reads the whole volume for its cut faces; only one field is sent at a time)
  const reading = block ? 'water' : 'surface'
  useGardenField(reading)

  const classic = describeRenderer(useThree((s) => s.gl)) === 'webgl'
  const plain = !QUALITY[quality].groundDetail
  const look = SOIL_LOOK[profile]
  const front = block?.front
  const { sheet, grass, moss, origin } = useMemo(() => {
    const plants = spots(standing)
    const [from] = spots(centre)
    const half = GARDEN_WIDTH / 2
    const plot: Plot =
      front === undefined
        ? { minX: -FADE[1], maxX: FADE[1], minZ: -FADE[1], maxZ: FADE[1], fades: true }
        : { minX: -half, maxX: half, minZ: -half, maxZ: front, fades: false }
    return {
      sheet: buildSheet(plot, from, plants, look.grass, plain ? COARSE_STEP : STEP),
      grass: new SproutLayer('grass', plain ? [] : scatter('grass', plot, from, plants, look.grass)),
      moss: new SproutLayer('moss', plain ? [] : scatter('moss', plot, from, plants, look.moss)),
      origin: from,
    }
  }, [standing, centre, front, look, plain])
  const geometry = useMemo(() => sheetGeometry(sheet), [sheet])
  useEffect(() => () => geometry.dispose(), [geometry])
  useEffect(
    () => () => {
      grass.dispose()
      moss.dispose()
    },
    [grass, moss],
  )

  const fades = front === undefined
  const material = useMemo(() => {
    const { map, normalMap } = soilTextures(profile)
    const common = { name: 'ground', map, vertexColors: true, transparent: fades }
    // the cheap tier pays for one lookup and no highlights (a node renderer's Lambert leaves the environment out, and would be half as bright)
    if (plain) return classic ? new THREE.MeshLambertMaterial(common) : new THREE.MeshStandardMaterial({ ...common, roughness: 1 })
    return new THREE.MeshPhysicalMaterial({ ...common, normalMap, metalness: 0 })
  }, [profile, plain, fades, classic])
  useEffect(() => () => material.dispose(), [material])

  // the chunk may have come after a paused scene had settled
  useEffect(wake, [])

  const film = useRef(0)
  const drawn = useRef<{ sheet: Sheet | null; field: GardenField | SoilState['water'] | null; since: number }>({ sheet: null, field: null, since: 0 })

  useFrame((state, dt) => {
    const { ecosystem, soil, soilProfile, climate, weather } = useSimStore.getState()
    film.current = relaxWetness(film.current, Math.min(1, weather.precipitation / SOAKING), dt)
    material.color.setScalar(1 - 0.45 * film.current)
    if (material instanceof THREE.MeshPhysicalMaterial) {
      // dry crumbs shade their own highlights; a film of water lies over them and shines
      material.roughness = 0.95 - 0.35 * film.current
      material.specularIntensity = 0.25 + 0.4 * film.current
    }

    const winter = climate.manual ? 0 : 1 - smoothstep(3, 11, normalTemperature(climate, climate.day))
    grass.tint.lerpColors(GREEN, STRAW, winter)

    const camera = state.camera as THREE.PerspectiveCamera
    const pixels = state.size.height / (2 * Math.tan(((camera.fov / camera.zoom) * Math.PI) / 360))
    const tier = usePlantViewStore.getState().lodTier
    grass.update(tier, camera.position, pixels)
    moss.update(tier, camera.position, pixels)

    const d = drawn.current
    d.since += dt
    if (d.sheet === sheet && d.since < REFRESH) return
    d.since = 0
    const field = ecosystem ? gardenField(ecosystem, soilProfile, reading) : soil.water
    if (!field || (d.sheet === sheet && d.field === field)) return
    d.sheet = sheet
    d.field = field
    const colors = geometry.attributes['color'] as THREE.BufferAttribute
    wetten(colors.array as Float32Array, sheet, origin, ecosystem ? surfaceOf(field as GardenField) : evenly(soil))
    colors.needsUpdate = true
  })

  return (
    <group name="ground">
      {/* before everything else see-through: it is under all of it */}
      <mesh geometry={geometry} material={material} receiveShadow renderOrder={-1} />
      <primitive key={grass.group.uuid} object={grass.group} />
      <primitive key={moss.group.uuid} object={moss.group} />
    </group>
  )
}

const spots = (list: string): Spot[] =>
  list.split(' ').map((s) => {
    const [x, z] = s.split(',').map(Number)
    return { x, z }
  })

/** Water in the top layer at a place in the bed, as a share of its pores. */
type Surface = (x: number, z: number) => number

/** Without shared soil there is one number for it: the top of the focused plant's own slice. */
function evenly(soil: SoilState): Surface {
  let sum = 0
  for (let i = 0; i < SOIL_COLS; i++) sum += cellMoisture(soil, i)
  return () => sum / SOIL_COLS
}

/** The top layer of the shared soil, smooth between its cells. */
function surfaceOf({ grid: { nx, nz }, cells }: GardenField): Surface {
  const clamp = (v: number, n: number) => Math.max(0, Math.min(n - 1, v))
  return (x, z) => {
    const u = clamp((x / GARDEN_WIDTH + 0.5) * nx - 0.5, nx)
    const v = clamp((z / GARDEN_WIDTH + 0.5) * nz - 0.5, nz)
    const [i, j] = [Math.floor(u), Math.floor(v)]
    const [i1, j1] = [Math.min(nx - 1, i + 1), Math.min(nz - 1, j + 1)]
    const near = cells[j * nx + i] + (cells[j * nx + i1] - cells[j * nx + i]) * (u - i)
    const far = cells[j1 * nx + i] + (cells[j1 * nx + i1] - cells[j1 * nx + i]) * (u - i)
    return (near + (far - near) * (v - j)) / 255
  }
}

/** The sheet's colours, darkened by the water under each vertex. */
function wetten(out: Float32Array, { colors, positions }: Sheet, origin: Spot, surface: Surface): void {
  for (let v = 0; v * 4 < out.length; v++) {
    const dark = 1 - (1 - WET_SOIL) * soilWetness(surface(positions[v * 3] + origin.x, positions[v * 3 + 2] + origin.z))
    for (let k = 0; k < 3; k++) out[v * 4 + k] = colors[v * 4 + k] * dark
  }
}
