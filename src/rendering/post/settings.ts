/**
 * What the post pass does to a view (pure). A view says what suits it (`ModeDefinition.postFor`),
 * the quality tier says how much of that the device gets, and `?post=off` turns it all off.
 * With nothing to do there is no pass: the scene is drawn straight to the canvas, as it was
 * before there was one, so `low` and the flat views pay nothing.
 */
import { QUALITY, type QualityTier } from '../quality'

/** Darkening where surfaces meet: a stem and the ground, a cyst and the cells around it. */
export interface AoSpec {
  /** How far a surface can shade another, world units. A contact term: small against the subject. */
  radius: number
  /** 0 = none, 1 = a full crease goes black. */
  strength: number
}

/** Light spilling from what glows: a fluorescing stone, a parasite's stain. */
export interface BloomSpec {
  /** Where it starts, on the brightest channel of the displayed colour (linear, 0–1). */
  threshold: number
  strength: number
  /** Read every frame, 0–1: how much of the strength is due now. At 0 the bloom is not worked out at all. */
  level?: () => number
}

export interface PostSpec {
  ao?: AoSpec
  bloom?: BloomSpec
}

export interface PostSettings {
  ao: (AoSpec & { samples: number }) | null
  bloom: BloomSpec | null
}

/** `?post=off`: no post pass at any tier (the bench's "before", and a way to look at a view without it). */
export const postDisabled = (search: string): boolean => new URLSearchParams(search).get('post') === 'off'

/** What to run for a view at a tier, or null for nothing at all. */
export function postSettings(spec: PostSpec | null, tier: QualityTier): PostSettings | null {
  const { aoSamples, bloom } = QUALITY[tier]
  const settings: PostSettings = {
    ao: spec?.ao && aoSamples > 0 ? { ...spec.ao, samples: aoSamples } : null,
    bloom: spec?.bloom && bloom ? spec.bloom : null,
  }
  return settings.ao || settings.bloom ? settings : null
}
