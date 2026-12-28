# Rendering pipeline: depth, tone mapping, the post pass

[Issue 90](https://github.com/ford442/plant-growth-sim/issues/90). What each choice is, why it was
made, and what has been checked. **Nothing here has been timed on a real GPU yet** (§5): the cost
arguments below are arguments, not measurements.

| Part | File | In one line |
| --- | --- | --- |
| Depth buffer | `src/rendering/depthBuffer.ts`, `DepthRange.tsx` | Reversed where the device can, logarithmic where it cannot; the near plane follows the camera |
| Output | `OUTPUT` in `src/rendering/createRenderer.ts` | Khronos Neutral at exposure 1.3, sRGB |
| Post pass | `src/rendering/post/` | Ambient occlusion and bloom, chosen per view, scaled by the quality tier, absent at `low` |
| Plant shadows | `src/modes/plant/drawing/plantShadows.ts` | Plants receive shadows only with `?shadows=plants` |
| Frame-cost bench | `bench/frames.html` | Every view × tier, before and after, as Markdown |

URL switches: `?depth=log`, `?post=off`, `?shadows=plants`, `?quality=low|medium|high`.

## 1. Depth

Logarithmic depth makes every material write `gl_FragDepth`, and a shader that writes depth cannot
be skipped for a hidden pixel (early-z). Reversed depth needs no shader code. It needs
`EXT_clip_control` in WebGL; a WebGPU device always has it.

- `pickDepthMode` asks for exactly one of the two. three r186 turned both on when asked for both.
- **Reversing only gains precision in a floating-point buffer.** The canvas's own buffer is the
  browser's choice, commonly 24-bit fixed point, where a step at distance z is z² / (near · 2²⁴)
  either way round. With the near planes the scales ask for (0.001 in the cellular view) that is
  coarser than the gaps between layers. So `DepthRange` keeps the near plane at 1 % of the distance
  to the orbit target. `depthBuffer.test.ts` holds the arithmetic for every scale. Software GL
  stores floats whatever it reports, so the browser tests could not show a loss here.
- A hand-written shader still includes the `logdepthbuf_*` chunks (`parasite/slice/wallShader.ts`,
  `gem/cut/tracedMaterial.ts`). They compile to nothing with reversed depth, and the fallback needs them.
- `e2e/depth.spec.ts` takes the extension away and holds four views to the same baselines as the
  normal path, and checks that no plant-mode fragment shader writes depth when it is there.

One visible change: the hairline gaps between soil tiles are drawn evenly where log depth broke them up.

![Soil seams: logarithmic depth on the left, reversed on the right](../media/rendering/depth-soil-seams.png)

## 2. Tone mapping

R3F's default was ACES filmic at exposure 1. Colour carries information in this app (a leaf's is its
season and its water, a stone's is its dopant), so the curve was chosen for keeping it. Over seven
authored leaf and gem colours, each from half to four times its brightness:

| Curve | mean hue shift | saturation kept |
| --- | -: | -: |
| ACES, exposure 1 (before) | 6.5° | 85 % |
| AgX, exposure 1 | 3.8° | 62 % |
| Neutral, exposure 1 | 1.8° | 97 % |
| **Neutral, exposure 1.3** | **2.2°** | **91 %** |

Exposure 1.3 is where the lit views have the mid-tones they had under ACES (mean level of the oak in
autumn 69 against 71, in summer 73 against 76, the sunflower 70 against 72). Dark tints come out
stronger than before, most of all the slice's teal and the gem backgrounds' violet.

![ACES, AgX, Neutral at 1 and Neutral at 1.3, on five scenes](../media/rendering/tone-mapping.jpg)

## 3. The post pass

`ModeDefinition.postFor(scale)` says what suits a view, `QUALITY[tier]` how much of it the device gets.

| Tier | Ambient occlusion | Bloom |
| --- | --- | --- |
| `low` | none | none: the scene is drawn straight to the canvas |
| `medium` | 7 samples a pixel, half resolution | yes |
| `high` | 13 samples a pixel, half resolution | yes |

| Views | Ambient occlusion | Bloom |
| --- | --- | --- |
| Macro, garden, architecture | where plants meet the ground | |
| Formation | where crystals meet the matrix | as below |
| Crystal, cut | | by how much the stone glows (`glowLevel`): fluorescence and heat, so a ruby and not a quartz |
| Cyst garden | around cysts, in the host mosaic | yes |
| Tissue, cell, organelle, lytic cycle | | yes |
| Cellular, roots, lattice, parasite soil, field | | |

![The pass off and on: an oak, the cyst garden, a ruby](../media/rendering/post-pass.jpg)

- **The classic renderer has its own pass**, not three's `outputBufferType` + effects. That one
  tone-maps the finished frame, which recolours every `toneMapped={false}` layer (sky, soil overlays,
  backlight), and its depth texture is fixed point. `ClassicPost` draws the scene into a target three
  treats like the canvas, so a pixel neither effect touches is bit-identical to a frame without the
  pass (`e2e/post.spec.ts`).
- White highlights do not bloom: the bloom source is the *coloured* part of a pixel.
- The cysts are translucent and write no depth, so the cyst garden draws their bodies once more into
  depth only. That is a sixth draw call, and only while occlusion is on.
- **The node renderer** uses three's `ssao` and `bloom` nodes behind an `import()` (`post/tsl/nodePost.ts`).
  Strengths are matched by eye. It has no occlusion under log depth.

## 4. Smaller things

- The bark's normal map is filtered anisotropically (8×; three caps it at what the device has).
- three 0.188 reflects ambient and hemisphere light as a distant environment, so lit surfaces are a
  little brighter than under 0.186.
- **Plants receiving shadows** works and looks right (branches need a tapered caster,
  `createBarkDepthMaterial`), but costs a shadow lookup on every lit plant pixel. It stays off until
  the bench says what that is at `high`.

## 5. Frame cost: not measured yet

| View × tier, before and after | Hardware |
| --- | --- |
| ❌ **not measured** | This was built in a container without a GPU. Its software rasteriser runs the bench, but its times say nothing about a GPU, so none are given |

To fill this in, on a named machine:

1. `npm run dev`, then open `/bench/frames.html` in Chrome and leave the window in front.
2. Paste what it prints here. It names the GPU, the browser and the drawing-buffer sizes.

It times every view at every tier with a GPU timer query where the browser has one, and otherwise
from the first call to the last pixel. "Before" is `?depth=log&post=off`; tone mapping and three.js
are the current ones in both columns. The heavy cases have rows of their own: the garden at 32
plants, a cut ruby, 200 cysts. A second table compares plants with and without received shadows.

What to decide from it:

- `?shadows=plants` as the default at `high`, if the 32-plant garden can afford it.
- The occlusion's sample counts and the tiers' limits (`QUALITY`), if the pass costs more than the
  early-z it was meant to be paid with.

## 6. Parasite mode on the node renderer: not yet

All seven views were walked on `WebGPURenderer`'s WebGL2 backend with the mode let through (the
field without its animals, which are off by default). Six draw without an error. It stays `false` in `NODE_READY_MODES`, for two reasons:

- **The cyst wall is missing.** It is a `ShaderMaterial`, which that renderer does not draw
  ("Material "ShaderMaterial" is not compatible"). It needs a node material.
- **Translucent layers look different.** The node renderer tone-maps the finished frame, the classic
  one each layer before it is blended, so the host cells come out much more saturated. The mode is
  mostly translucent layers, and each view would need a look of its own.
