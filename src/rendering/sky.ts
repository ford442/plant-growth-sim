/**
 * The light of one moment of the climate (pure): where the key light stands, how strong and
 * what colour it, the fill and the sky are.
 *
 * Two things keep a year watchable:
 *
 *  - **Time-lapse.** At the default speed a day lasts two seconds. A sun crossing the sky that
 *    fast is a strobe, so as the clock speeds up the picture passes from the real sun to a
 *    steady mid-morning one that only moves with the season ({@link timeLapse}). Slow the
 *    clock and the days come back. The plants always live under the real sun; this is the view.
 *  - **Night is dim, not black.** The key light never drops below {@link MIN_LIGHT_ELEVATION};
 *    after sunset it carries on round as a weak blue moon.
 */
import { CLIMATE_PRESETS, fairCloud, type ClimateState } from '../simulation/climate'
import { clamp01, smoothstep } from '../simulation/color'
import { solarPosition, sunVector } from '../simulation/solar'
import { KEY_LIGHT_DISTANCE, KEY_LIGHT_POSITION } from './keyLight'

/** sRGB, 0–1 each. */
export type Rgb = [number, number, number]

export interface SkyLight {
  /** Unit vector towards the key light, scene axes (+X east, +Y up, +Z south). */
  direction: [number, number, number]
  /** Unit vector to the sun itself, which goes below the horizon at night. */
  sun: [number, number, number]
  key: { intensity: number; color: Rgb }
  ambient: number
  hemisphere: { intensity: number; sky: Rgb; ground: Rgb }
  /** Multiplier on the environment map. */
  environment: number
  zenith: Rgb
  horizon: Rgb
  /** The glow round the sun, 0–1, and its colour. */
  glow: number
  glowColor: Rgb
  /** 0 night – 1 day. */
  daylight: number
}

const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** What a scene without a climate is lit by. `KeyLights` draws exactly this when it has no sun. */
export const STUDIO: SkyLight = {
  direction: KEY_LIGHT_POSITION.map((x) => x / KEY_LIGHT_DISTANCE) as [number, number, number],
  sun: KEY_LIGHT_POSITION.map((x) => x / KEY_LIGHT_DISTANCE) as [number, number, number],
  key: { intensity: 1.2, color: [1, 1, 1] },
  ambient: 0.35,
  hemisphere: { intensity: 0.4, sky: rgb('#87ceeb'), ground: rgb('#2d4a2d') },
  environment: 1,
  zenith: rgb('#0a0f0a'),
  horizon: rgb('#0a0f0a'),
  glow: 0,
  glowColor: [1, 1, 1],
  daylight: 1,
}

const DEG = Math.PI / 180
/** The key light is never lower than this: a shadow would run off the bed. */
export const MIN_LIGHT_ELEVATION = 14 * DEG

/** Simulated days per second at which days begin to blur, and at which only the season is shown. */
const LAPSE_FROM = 0.08
const LAPSE_FULL = 0.35
/** Hour of the day a time-lapse is lit at. */
const LAPSE_HOUR = 10

/** 0 at a speed where a day can be watched, 1 where it would flicker. */
export const timeLapse = (speed: number) => smoothstep(LAPSE_FROM, LAPSE_FULL, speed)

// day, the hour around sunset, night; kept dark enough for the interface to sit on
const DAY = { zenith: rgb('#143243'), horizon: rgb('#4a6d76'), key: rgb('#fff6e6') }
const DUSK = { zenith: rgb('#1c2142'), horizon: rgb('#b9683c'), key: rgb('#ffb072') }
const NIGHT = { zenith: rgb('#04070f'), horizon: rgb('#16253a'), key: rgb('#8fb0e6') }
const CLOUD = { zenith: rgb('#26323a'), horizon: rgb('#46555b') }

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const lerp = (a: number, b: number, t: number) => a + (b - a) * t

function litFrom(day: number, latitude: number, cloud: number): SkyLight {
  const position = solarPosition(day, latitude)
  const { elevation, azimuth } = position
  const daylight = smoothstep(-7 * DEG, 9 * DEG, elevation)
  // strongest with the sun on the horizon, gone well above and below it
  const dusk = smoothstep(-9 * DEG, 0, elevation) * (1 - smoothstep(4 * DEG, 20 * DEG, elevation)) * (1 - 0.7 * cloud)
  const tint = (part: 'zenith' | 'horizon') => {
    const day = mix(DAY[part], CLOUD[part], smoothstep(0.35, 1, cloud))
    return mix(mix(NIGHT[part], day, daylight), DUSK[part], dusk * (part === 'horizon' ? 0.85 : 0.5))
  }
  const horizon = tint('horizon')
  return {
    direction: sunVector({ elevation: Math.max(MIN_LIGHT_ELEVATION, elevation), azimuth }),
    sun: sunVector(position),
    key: {
      intensity: lerp(0.5, 1.55 - 0.75 * cloud, daylight),
      color: mix(mix(NIGHT.key, DAY.key, daylight), DUSK.key, dusk),
    },
    ambient: lerp(0.5, 0.32 + 0.14 * cloud, daylight),
    hemisphere: { intensity: lerp(0.7, 0.5, daylight), sky: mix(NIGHT.key, rgb('#9fd0e6'), daylight), ground: rgb('#2d4a2d') },
    environment: lerp(0.34, 1 - 0.2 * cloud, daylight),
    zenith: tint('zenith'),
    horizon,
    glow: daylight * (1 - 0.85 * cloud) + 0.4 * dusk,
    glowColor: mix(DAY.key, DUSK.key, clamp01(dusk * 1.2)),
    daylight,
  }
}

/** `t` of the way from one light to another. */
export function blendSky(a: SkyLight, b: SkyLight, t: number): SkyLight {
  const towards = (u: [number, number, number], v: [number, number, number]): [number, number, number] => {
    const m = mix(u, v, t)
    const l = Math.hypot(...m) || 1
    return [m[0] / l, m[1] / l, m[2] / l]
  }
  return {
    direction: towards(a.direction, b.direction),
    sun: towards(a.sun, b.sun),
    key: { intensity: lerp(a.key.intensity, b.key.intensity, t), color: mix(a.key.color, b.key.color, t) },
    ambient: lerp(a.ambient, b.ambient, t),
    hemisphere: {
      intensity: lerp(a.hemisphere.intensity, b.hemisphere.intensity, t),
      sky: mix(a.hemisphere.sky, b.hemisphere.sky, t),
      ground: mix(a.hemisphere.ground, b.hemisphere.ground, t),
    },
    environment: lerp(a.environment, b.environment, t),
    zenith: mix(a.zenith, b.zenith, t),
    horizon: mix(a.horizon, b.horizon, t),
    glow: lerp(a.glow, b.glow, t),
    glowColor: mix(a.glowColor, b.glowColor, t),
    daylight: lerp(a.daylight, b.daylight, t),
  }
}

/** Biggest difference in anything the eye would notice: what a view eases until. */
export function skyDistance(a: SkyLight, b: SkyLight): number {
  let d = Math.max(Math.abs(a.key.intensity - b.key.intensity), Math.abs(a.ambient - b.ambient), Math.abs(a.environment - b.environment), Math.abs(a.glow - b.glow))
  for (let k = 0; k < 3; k++) {
    d = Math.max(d, Math.abs(a.direction[k] - b.direction[k]), Math.abs(a.sun[k] - b.sun[k]), Math.abs(a.zenith[k] - b.zenith[k]), Math.abs(a.horizon[k] - b.horizon[k]))
  }
  return d
}

/** What the sky fades to below the horizon, where most plant views look. */
const EARTH = rgb('#0a120d')

/**
 * Sky colour in the unit direction (x, y, z), sRGB, into `out[o …]`: horizon to zenith, a glow
 * round the sun, and dark earth under it. The node sky draws the same (`tsl/skyNodeMaterial.ts`).
 */
export function skyColor(s: SkyLight, x: number, y: number, z: number, out: Float32Array | number[], o = 0): void {
  const up = Math.pow(Math.max(0, y), 0.55)
  const down = 0.45 * smoothstep(0, 0.12, -y) + 0.4 * smoothstep(0.1, 0.8, -y)
  const toSun = Math.max(0, x * s.sun[0] + y * s.sun[1] + z * s.sun[2])
  const halo = s.glow * (0.28 * Math.pow(toSun, 8) + 0.5 * Math.pow(toSun, 120)) * (1 - smoothstep(0, 0.2, -y))
  for (let k = 0; k < 3; k++) {
    const sky = s.horizon[k] + (s.zenith[k] - s.horizon[k]) * up
    const c = sky + (EARTH[k] - sky) * down
    out[o + k] = c + (s.glowColor[k] - c) * halo
  }
}

/** sRGB 0–1 to linear. */
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

/**
 * Mean brightness of the baked sky: that of the fixed map (`forest_slope_256.hdr`) the lights were
 * balanced with. How bright the environment is at any moment stays with `SkyLight.environment`.
 */
export const ENVIRONMENT_MEAN = 0.49
/** The sky is painted in deep colours for the interface to sit on. As light, this much of its tint goes. */
const WASH = 0.45

/**
 * The sky as a light source, for image-based lighting (`skyEnvironment.ts`): linear colour in each
 * of the unit `directions` (x, y, z after each other, of a latitude–longitude sphere), into `out`.
 * The gradient and the glow round the sun are {@link skyColor}'s, so the brightest side is the
 * sun's; below the horizon there is lit ground.
 */
export function skyRadiance(s: SkyLight, directions: ArrayLike<number>, out: Float32Array): void {
  const ground = s.hemisphere.ground.map(linear)
  let sum = 0
  let weights = 0
  for (let i = 0; i < directions.length; i += 3) {
    const y = directions[i + 1]
    skyColor(s, directions[i], Math.max(0, y), directions[i + 2], out, i)
    const grey = luma(linear(out[i]), linear(out[i + 1]), linear(out[i + 2]))
    const down = smoothstep(0, 0.3, -y)
    for (let k = 0; k < 3; k++) {
      const sky = linear(out[i + k])
      const washed = sky + (grey - sky) * WASH
      // the ground takes its light from the whole sky, so it is never brighter than the horizon over it
      out[i + k] = washed + (Math.min(washed, ground[k]) - washed) * down
    }
    // rows of the sphere crowd together at the poles
    const weight = Math.sqrt(Math.max(0, 1 - y * y))
    sum += weight * luma(out[i], out[i + 1], out[i + 2])
    weights += weight
  }
  const gain = (ENVIRONMENT_MEAN * weights) / Math.max(1e-6, sum)
  for (let i = 0; i < directions.length; i++) out[i] *= gain
}

/** The light at `climate.day`, watched at `speed` simulated days a second. {@link STUDIO} without a climate. */
export function skyLight(climate: ClimateState, speed: number): SkyLight {
  if (climate.manual) return STUDIO
  const { latitude, cloud } = CLIMATE_PRESETS[climate.preset]
  const lapse = timeLapse(speed)
  const real = lapse < 1 ? litFrom(climate.day, latitude, fairCloud(climate, climate.day)) : null
  if (real && lapse === 0) return real
  // the day's date at a fixed hour: it moves a third of a degree a day at most
  const steady = litFrom(Math.floor(climate.day) + LAPSE_HOUR / 24, latitude, cloud)
  return real ? blendSky(real, steady, lapse) : steady
}
