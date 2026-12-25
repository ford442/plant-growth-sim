/**
 * The growth zones as light meets them inside a stone (pure): how strongly each depth of the crystal
 * absorbs, along and across the c-axis, and how included it is. The traced gem material looks this
 * up along every ray, which is what makes colour bands and a cloudy rim visible *through* the facets.
 *
 * Depth is a gauge: a point's share of the way from the crystal's centre to its surface, measured
 * towards the face it is nearest to (0 centre, 1 surface). Old surfaces are close to surfaces of
 * constant gauge, exactly so while the habit does not change.
 */
import type { CrystalState } from '../CrystalGrowth'
import { inclusionLoad, pleochroicTint, trapping, type GemAppearance } from '../GemOptics'
import type { GemstoneDef } from '../GemstonePresets'

type Rgb = [number, number, number]

/** The darkest a channel counts as: a colour of exactly zero would absorb without limit. */
const DARKEST = 1 / 255

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)

/** Beer–Lambert absorption per mm (linear r, g, b) of a material that shows `color` after `mm`. */
export function absorbance(color: string, mm: number): Rgb {
  return [1, 3, 5].map((i) => {
    const linear = toLinear(Math.max(DARKEST, parseInt(color.slice(i, i + 2), 16) / 255))
    return -Math.log(linear) / Math.max(mm, 1e-6)
  }) as Rgb
}

export interface ZoneProfile {
  samples: number
  /** `samples` × (absorption per mm: r, g, b; inclusion density 0–1), from the centre outwards, for light along c. */
  along: Float32Array
  /** The same for light across c. */
  across: Float32Array
}

/**
 * The profile of a crystal, scaled so that its mean over the zones (by `volumes`: how much of each
 * the stone holds) is exactly what `appearance` says of the whole stone. So a stone with one zone
 * has one colour, the same one the untraced materials show.
 */
export function zoneProfile(def: GemstoneDef, crystal: CrystalState, appearance: GemAppearance, volumes: readonly number[], samples = 64): ZoneProfile {
  const { zones, peakTemperature } = crystal
  const { look } = def
  const radius = crystal.nuclei[0].radius || 1
  const total = volumes.reduce((a, b) => a + b, 0)

  const bands = (tint: string | undefined, target: Rgb): Rgb[] => {
    const raw = zones.map((z) => {
      const body = def.bodyColor(z.impurity, z.temperature, peakTemperature)
      return absorbance(tint ? pleochroicTint(body, tint) : body, look.absorptionMm / (0.25 + 1.5 * z.impurity))
    })
    const mean = [0, 1, 2].map((k) => (total > 0 ? raw.reduce((sum, a, i) => sum + a[k] * volumes[i], 0) / total : 0))
    return raw.map((a) => [0, 1, 2].map((k) => (mean[k] > 1e-9 ? (a[k] * target[k]) / mean[k] : target[k])) as Rgb)
  }
  const along = bands(look.pleochroism?.alongC, absorbance(appearance.alongC, appearance.attenuationMm))
  const across = bands(look.pleochroism?.acrossC, absorbance(appearance.acrossC, appearance.attenuationMm))
  const load = zones.map((z) => inclusionLoad(def, trapping(z.saturation)))

  // where each zone starts, as far as it survived what later dissolved
  const starts = new Array<number>(zones.length).fill(0)
  let least = 1
  for (let i = zones.length - 1; i > 0; i--) starts[i] = least = Math.min(least, zones[i].radius / radius)

  const profile: ZoneProfile = { samples, along: new Float32Array(samples * 4), across: new Float32Array(samples * 4) }
  let zone = 0
  for (let s = 0; s < samples; s++) {
    while (zone + 1 < zones.length && starts[zone + 1] <= (s + 0.5) / samples) zone++
    profile.along.set([...along[zone], load[zone]], s * 4)
    profile.across.set([...across[zone], load[zone]], s * 4)
  }
  return profile
}
