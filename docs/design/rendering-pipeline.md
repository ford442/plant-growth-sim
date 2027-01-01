# Rendering pipeline: depth, tone mapping, the post pass

[Issue 90](https://github.com/ford442/plant-growth-sim/issues/90). What each choice is, why it was
made, and what has been checked. **Nothing here has been timed on a real GPU yet** (§5): the cost
arguments below are arguments, not measurements.

| Part | File | In one line |
| --- | --- | --- |
| Depth buffer | `src/rendering/depthBuffer.ts`, `DepthRange.tsx` | Reversed where the device can, logarithmic where it cannot; the near plane follows the camera |
| Output | `OUTPUT` in `src/rendering/createRenderer.ts` | Khronos Neutral at exposure 1.3, sRGB |
| Post pass | `src/rendering/post/` | Ambient occlusion and bloom, chosen per view, scaled by the quality tier, absent at `low` |
| Antialiasing | `MSAA_SAMPLES` in `createRenderer.ts`, `post/directFrame.ts` | One 4× buffer, the app's own; the canvas has none (§7) |
| Sky light | `src/rendering/skyEnvironment.ts` | A 64 px environment map baked from the simulated sky when it has moved (§8) |
| Ground | `src/modes/plant/drawing/ground/` | A lazy chunk: textured soil, darker where wet, with grass and moss (§9) |
| Leaf | `src/modes/plant/drawing/leafMaterial.ts` | Veins, transmitted light and wetness on the classic renderer too (§10) |
| Plant shadows | `src/modes/plant/drawing/plantShadows.ts` | Plants receive shadows at `ultra`, or with `?shadows=plants` |
| Frame-cost bench | `bench/frames.html` | Every view × tier, before and after, as Markdown |

URL switches: `?depth=log`, `?post=off`, `?shadows=plants`, `?quality=low|medium|high|ultra`, `?msaa=canvas`.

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
| `ultra` | 23 samples a pixel, half resolution | yes |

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
  `createBarkDepthMaterial`), but costs a shadow lookup on every lit plant pixel. It is part of
  `ultra`, and stays off below it until the bench says what it is at `high`.

## 5. Frame cost: not measured yet

| View × tier, before and after | Hardware |
| --- | --- |
| ❌ **not measured** | This was built in a container without a GPU. Its software rasteriser runs the bench, but its times say nothing about a GPU, so none are given |

To fill this in, on a named machine:

1. `npm run dev`, then open `/bench/frames.html` in Chrome and leave the window in front.
2. Paste what it prints here. It names the GPU, the browser and the drawing-buffer sizes.

It times every view at every tier with a GPU timer query where the browser has one, and otherwise
from the first call to the last pixel. "Before" is `?depth=log&post=off&msaa=canvas`; tone mapping, three.js, the
ground, the leaves and the sky's light are the current ones in both columns. To compare with the app
before [issue 103](https://github.com/ford442/plant-growth-sim/issues/103), run the bench on commit `ef94a95` as well. The heavy cases have rows of their own: the garden at 32
plants, a cut ruby, 200 cysts. Two more tables compare
one choice each: plants with and without received shadows, and the canvas multisampled as well or not.

What to decide from it:

- `?shadows=plants` as the default at `high`, if the 32-plant garden can afford it.
- That `low` costs no more than it did at `ef94a95`, which issue 103 asks for and only the argument in §9 supports.
- Whether resolving our own buffer is as cheap as the canvas's where there is no pass (roots). If not, §7 has the other way.
- Whether `ultra` may be reached by the governor rather than only asked for.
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

## 7. One multisampled buffer

With `antialias` on the canvas and a multisampled target for the post pass, every view with a pass
held two 4× buffers of colour and depth, and drew into one of them.

The canvas now has neither samples nor depth. A view with a pass resolves from the pass's target. A
view without one (roots, leaf, cellular, everything at `low`) is drawn by `DirectFrame` into a raw 4×
framebuffer that one `blitFramebuffer` resolves onto the canvas, which is what a browser does for an
antialiased canvas itself. It is not a pass: no texture, no quad, no second tone mapping.

- **Checked, by counting in a browser:** exactly one multisampled colour buffer on both renderers,
  with and without a pass (`e2e/picture.spec.ts`). Against an antialiased canvas, 0.16 % of the pixels
  of a view at `low` differ, all on edges.
- **Not measured:** time. The issue asked for the choice to rest on a measurement, and there is no
  GPU here (§5). What it rests on is memory (one 4× buffer less, 32 bytes a pixel) and that the work
  that is left is the work that was there. `?msaa=canvas` brings the old way back for the bench. The
  other way would be an antialiased canvas and a post pass that copies out of it, which cannot give the
  occlusion a depth texture.
- If the formats of the canvas and the buffer do not match, the blit is refused; the code finds out
  once, tries the other format, and then falls back to `ClassicPost` with no effect.

## 8. Light from the simulated sky

The environment map was one photograph of a forest, dimmed at night. With the climate running it is
now the sky that is drawn, `skyRadiance`: the same gradient and the same glow round the sun, less
saturated (the sky is painted deep for the interface to sit on), lit ground under the horizon, and
scaled to the mean brightness of the photograph so the lights stay balanced.

| Tier | Baked again when the sky has moved by (`skyStep`) | Bakes a second, watching a day pass in 50 s |
| --- | -: | -: |
| `low` | 0.25 | 0.6 |
| `medium` | 0.15 | 1.0 |
| `high`, `ultra` | 0.1 | 1.5 |

Faster than about a day in three seconds the light is a steady time-lapse one and a bake comes every
few seconds. A paused scene bakes nothing, asleep or awake. Manual weather keeps the photograph.

## 9. The ground

One sheet of the bed's soil for the three outdoor views: the close view shows the patch the plant
stands on in the wide one. Everything is made in code from hashes, so the same session gives the same
picture: a tiling 512² colour and normal map per soil profile (60–80 ms, once), a surface that dips up
to 6 cm between the plants, and grass and moss on a lattice.

- **Wet soil is darker**, by the water in the top layer of the shared volume. Rain on top of that
  lays a film that darkens and shines.
- **The edge fades** between 6.5 and 10.5 m. The garden's block has an edge of its own, and a rim
  that hangs over the cut faces.
- **LOD:** grass is culled in 5.3 m squares and thinned by how many pixels tall a tuft is. The sheet is
  tinted green where it grows, so a far patch does not change colour when its tufts go.
- **At `low`** there is no grass, no normal map and no highlight, and the sheet is a coarse one: a
  Lambert material with one texture, where there was a physically based one without. It does cover more
  of the screen than the old disk. That a frame costs no more than it did is an argument, not a
  measurement (§5); what could be counted is this, the bed after 40 days at 1280 × 800:

| Draw calls / triangles | `low` before | `low` now | `high` before | `high` now |
| --- | -: | -: | -: | -: |
| Macro | 21 / 18 276 | 21 / 20 254 | 29 / 44 680 | 46 / 113 383 |
| Garden | 21 / 161 108 | 22 / 116 030 | 29 / 186 312 | 47 / 181 501 |
| Architecture | 6 / 5 304 | 6 / 7 298 | 10 / 10 868 | 15 / 57 096 |

![Macro, garden and architecture, each with the row before over the row after: noon, dusk, rain, autumn](../media/rendering/ground-before-after.jpg)

## 10. The classic leaf

`leafMaterial.ts` draws what only the node renderer did, from the same numbers (`LEAF_LOOK`): veins
that stay green longest, a wet sheen, and the sun through the blade. Veins fade out before they are
finer than a pixel. At `low` water and pigment tint the whole leaf and the shader is the old one.

## 11. `ultra`, and the still frame

`ultra` is pixel ratio 2, a 2048² shadow map, plants that receive shadows and 23 occlusion samples.
Nobody gets it without asking (the Renderer panel, or `?quality=ultra`). Once asked for, the governor
may still step down from it.

At every tier a paused scene draws its last frame at the screen's own pixel ratio, up to 8 million
pixels, and sleeps on it.
