/**
 * Layout of the leaf view, in world units: the patch of underside on the left, the section on the
 * right, both to a scale of their own (each has its scale bar), the labels down the right-hand side.
 */
import { AIR_BELOW, PATCH_RADIUS, SECTION_HEIGHT, SECTION_WIDTH } from './anatomy'

/** World units per µm. */
export const SECTION_SCALE = 0.018
export const PATCH_SCALE = 0.038

export const SECTION_W = SECTION_WIDTH * SECTION_SCALE
export const SECTION_H = SECTION_HEIGHT * SECTION_SCALE
export const PATCH_R = PATCH_RADIUS * PATCH_SCALE

const GAP = 0.7
/** Room for the labels beside the section. */
const LABELS = 1.5

export const SCENE_WIDTH = 2 * PATCH_R + GAP + SECTION_W + LABELS
/** With the captions above and below. */
export const SCENE_HEIGHT = SECTION_H + 1.1

export const PATCH_X = -SCENE_WIDTH / 2 + PATCH_R
export const SECTION_X = PATCH_X + PATCH_R + GAP + SECTION_W / 2
/** Where the lower face of the blade is: thin leaves hang in the same air as thick ones. */
export const BLADE_Y = -SECTION_H / 2 + AIR_BELOW * SECTION_SCALE
