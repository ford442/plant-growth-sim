# WebGPU renderer + TSL node materials — upgrade path

Issue #19 · track "Plant polish" · status: **optional, opt-in prototype**. The app
still defaults to the classic `WebGLRenderer`; nothing changes unless you ask.

## 1. TL;DR

- Try it: open the app with **`?renderer=webgpu`**, or use the **Renderer** panel in
  the plant sidebar (WebGL / WebGPU · TSL). The URL follows the toggle.
- What you get: plant leaves are shaded by a TSL node material
  (`src/modes/plant/drawing/tsl/leafNodeMaterial.ts`) — veins, chlorophyll loss,
  back-scattered light, rain wetness and wind flutter, all driven by the weather.
- It never *requires* WebGPU. No adapter → `WebGPURenderer` runs on its WebGL2
  backend (TSL compiles to GLSL). Module fails to load → plain `WebGLRenderer`.
  Leaf chunk fails to load → the ordinary `meshStandardMaterial` stays.
- Plant and gem modes honour the opt-in. Parasite always stays on WebGL
  (`NODE_READY_MODES` in `src/rendering/rendererPreference.ts`; why: `rendering-pipeline.md` §6).
- Gem mode (#15): gems are shaded by a TSL `MeshPhysicalNodeMaterial`
  (`src/modes/gem/tsl/gemNodeMaterial.ts`) — see §4b.

## 2. Audit (this repo, `package.json` / lockfile)

| Piece | Version | WebGPU / TSL status |
| --- | --- | --- |
| `three` | 0.188.0 | `WebGPURenderer` and TSL ship in core as the `three/webgpu` and `three/tsl` subpaths. `MeshSSSNodeMaterial` (translucency) is included. `tslFn` is gone — use `Fn`. |
| `@types/three` | 0.188.0 | Types the `three/webgpu` and `three/tsl` subpaths; the whole TSL material type-checks under `strict`. |
| `@react-three/fiber` | 9.8.2 | `gl` may be an **async factory**; it must `await renderer.init()` before returning (ours does). R3F owns a factory-built renderer and disposes it on unmount, including `WebGPURenderer`'s async `dispose()`. |
| `@react-three/drei` | 10.7.9 | `<Environment>` works under `WebGPURenderer` on the WebGL2 backend (lit surfaces matched the WebGL render to within 1/255). Not checked on a native WebGPU device. |
| `vite` | 6.x | `three/webgpu` is already split into a lazy chunk. In **dev**, the first time `three/tsl` is requested Vite re-optimises dependencies and reloads the page once; later loads are clean. |

Bundle (production build): the main chunk grew by ~9 KB (UI, store, preference
logic, `leafAppearance`). `three.webgpu` (715 KB / 201 KB gzip) and the leaf
material (12 KB) are separate chunks, fetched only after opting in — confirmed
against `vite preview`: default loads one JS file, `?renderer=webgpu` loads three.

## 3. How it fits together

```
getGraphicsCapability()          boot probe: WebGL2 tier + "did requestAdapter() succeed?"
        │
backendForMode(mode, preference) plant/gem → the user's preference; parasite → always 'webgl'
        │
rendererFactory({backend, capability})        (R3F `gl` factory; Canvas is re-keyed on backend)
   ├─ 'webgl'   → THREE.WebGLRenderer
   └─ 'webgpu'  → import('three/webgpu') → WebGPURenderer({ forceWebGL: !capability.webgpu })
                    └─ any failure → THREE.WebGLRenderer
        │
RendererLifecycle                reports describeRenderer(gl) → 'webgl' | 'webgpu' | 'webgl2-nodes'
        │
useLeafMaterial()                the classic leaf (leafMaterial.ts) at once;
                                 if describeRenderer !== 'webgl': import('./tsl/leafNodeMaterial') replaces it
```

Files: `src/rendering/{probeGraphicsCapability,createRenderer,rendererPreference,RendererLifecycle}`,
`src/stores/rendererStore.ts`, `src/components/RendererPanel.tsx`,
`src/modes/plant/drawing/{leafAppearance,leafMaterial,useLeafMaterial}.ts`, `src/modes/plant/drawing/tsl/leafNodeMaterial.ts`.

`ActiveRenderer` is what is *really* running, which can differ from what was
asked for: `webgl` (classic), `webgpu` (native device), `webgl2-nodes`
(`WebGPURenderer` on its WebGL2 backend — node materials work; compute and
storage buffers would not).

## 4. The prototype: TSL leaf material

`MeshSSSNodeMaterial` (a physical node material with a thickness / back-scatter
term), double-sided, on the shared instanced leaf blade (`leafGeometry.ts`: a UV-mapped strip
with u across the blade, midrib at 0.5, v base → tip — the material draws its veins and
flutter from those UVs, so any blade mesh must keep that layout).

| Effect | Mechanism |
| --- | --- |
| Veins | midrib + lateral veins from `uv()`; no texture |
| Chlorophyll | `mix(senescent, speciesColour, chlorophyll)`; veins keep pigment longest (interveinal chlorosis) |
| Translucency | `thicknessColorNode` = leaf colour pushed yellow-green, scaled by hydration |
| Wetness | roughness 0.7 → 0.16 and ~22 % darker as it rises |
| Wind flutter | `positionNode`: tip-weighted, per-leaf phase from `hash(instanceIndex)`, along the leaf normal |

The classic leaf draws the same from the same numbers (`LEAF_LOOK`, `leafAppearance()`), all but the
flutter, so the two renderers differ in the transmitted light only: an approximation of its own in
`leafMaterial.ts`, for the directional light alone.

Autumn is per leaf: the material mixes in the instance attributes `leafSeason` (pigment, cover)
and `leafTone` that `PlantLayers` writes, the same two the classic leaf reads (`leafMaterial.ts`).
The sky has a node version too (`tsl/skyNodeMaterial.ts`, same colours as `rendering/sky.ts`).

Inputs come from `leafAppearance()` (pure, unit-tested): `waterStatus` and
`nutrientStatus` → chlorophyll (a continuous version of the old hard switch to a
dry-leaf colour at `waterStatus < 0.35`); `precipitation` / `humidity` → wetness
(smoothed on frame time, quick to wet, slow to dry); `waterStatus` →
translucency; `wind` → flutter. They are written to **uniforms** each frame, so
weather never recompiles a pipeline.

## 4b. The gem material (#15)

`MeshPhysicalNodeMaterial` on the specimen habit (`gem/habitGeometry.ts`). Inputs
come from `gemAppearance()` (`src/simulation/GemOptics.ts`, pure and unit-tested),
shared with the classic `MeshPhysicalMaterial` fallback, so both backends show
the same colour physics; the TSL path adds the inclusion scene.

| Effect | Mechanism | Classic fallback |
| --- | --- | --- |
| IOR, dispersion ("fire"), Beer–Lambert colour | plain physical properties, updated per frame (no recompile) | same |
| Pleochroism | per ray (#75): the eye ray refracted into the stone against the world c-axis (instance matrix or the `axes` attribute) → mix of the along-c / across-c colours | `pleo` attribute = \|n·c\| as vertex colours |
| Asterism (silky cabochon, #75) | three needle directions 60° apart in the basal plane, `gem/asterism.ts` | same, patched into the physical shader |
| Fluorescence (Cr³⁺ ruby, N3 diamond…) | `emissiveNode`, stronger head-on | summed into `emissive` |
| Incandescence (> 600 °C) | blackbody colour from the current T, `emissiveNode` | summed into `emissive` |
| Thermochromism (hot ruby) | in the body / attenuation colour | same |
| Etch frost while dissolving | `roughnessNode` with etch-pit noise, `transmissionNode` drops | roughness / transmission only |
| Inclusions | procedural in `positionGeometry` (habit-local, so under instancing they stay inside each crystal): veils, colour-zoning bands, pinpoints, three-way rutile silk, mossy jardin, basal cleavage cracks with `iridescenceNode` | — |

Walked with `?renderer=webgpu` in headless Chromium (WebGL2 node backend,
SwiftShader): formation / crystal / lattice for all six gems, 0 console errors.
Two gotchas found on the way:

- `<Environment>` **with `<Lightformer>` children** (gem softboxes) logs
  `GL_INVALID_OPERATION: glFramebufferTexture2D` every frame on the node
  renderer's WebGL2 backend (its cube-camera render target). The softboxes are
  only mounted on the classic renderer; the `city` preset alone is fine. Facet
  reflections are therefore plainer under `?renderer=webgpu` — port them to a
  node-built environment later.
- The backdrop glow (`Backlight`, `toneMapped={false}`) reads brighter under
  `WebGPURenderer` — the same output-pass tone-mapping difference as §7.

- Transmission only refracts **opaque** objects. The studio backlight used to be
  a transparent sprite, so gems transmitted black and showed mostly the warm
  environment reflection (emerald read brown). It is now opaque + additive with
  a texture that fades to black, so it is seen through the stone — on both backends.
- three multiplies `thickness` by the mesh's model-matrix scale. The crystal
  view scales a unit-radius habit, so its thickness is local (1 = one radius);
  the formation view's instance scale is not in the model matrix, so it passes
  world units.

Not verified: the look on a native WebGPU device, and frame cost.

Drei's `<Sparkles>` is a `ShaderMaterial`, which `WebGPURenderer` cannot draw;
the formation view's fluid shimmer is now an instanced basic-material mesh.

## 4c. The bark material (#69)

`modes/plant/drawing/tsl/barkNodeMaterial.ts`, loaded by `useBarkMaterial.ts` through a
dynamic `import()`. The classic fallback is `barkMaterial.ts`.

| Effect | TSL | Classic |
| --- | --- | --- |
| Taper | unit cylinder narrowed by the `taper` attribute in `setupPosition`, before instancing | the same, in `onBeforeCompile` |
| Ridges | noise stretched along the stem axis, in plant space; faded out where a ridge is under a pixel | small tiling normal map |
| Age | green twig → bark by the `girth` attribute (`WOOD_GIRTH`) | same ramp |
| Moss | noise patches on old wood facing away from the key light | — |

Gotchas found on the way:

- `positionNode` runs after the instance matrix (§5.4), too late for anything about the
  instance's own axis. Override `setupPosition` and put the assigns in a `Fn(…, 'void')`:
  an assign outside a stack throws "No stack defined for assign operation".
- `bumpMap()` re-samples a *texture* at shifted UVs, so a procedural height has no slope
  for it. The bark derives its normal from screen-space derivatives instead.
- Instances are compacted by the culling, so a per-leaf random number must come from the
  `leafId` attribute, not `instanceIndex`.

Walked with `?renderer=webgpu` in headless Chromium (WebGL2 node backend, SwiftShader):
macro, architecture, cellular and roots, 0 console errors. Not verified: a native WebGPU
device, and frame cost on a real GPU.

## 5. Rules for writing the next TSL material here

1. **Load it with a dynamic `import()` only.** A static import of `three/webgpu`
   or `three/tsl` anywhere on the default path pulls the whole WebGPU build into
   the WebGL-only bundle.
2. **Check `describeRenderer(gl)` first.** Node materials do not compile on
   `WebGLRenderer`. Always keep a classic-material fallback so a load failure
   leaves the scene complete.
3. Drive materials with **uniforms**, not by rebuilding the graph; read sim state
   in `useFrame` via `useSimStore.getState()` (repo convention).
4. `positionNode` runs **after** the instance matrix: `positionLocal` and
   `normalLocal` are already in the parent's space (so offsets are not in
   leaf-local units).
5. Mirror `color` / `roughness` / `metalness` onto the plain properties. (The GLB
   export no longer depends on this: `plantExport.ts` builds the hero plant's
   scene with its own plain `MeshStandardMaterial` from `plantColors`, so a node
   material's look — veins, translucency, tint — is never in the file. The
   mirror is still good practice for anything else that reads the material.)
6. Create the material in a component that **outlives** re-keyed meshes
   (`ArchitectureView`, not `Leaves`), and dispose it yourself — R3F does not
   dispose `<primitive>` objects.
7. Do **not** dispose the renderer from component code. R3F already does, and
   `WebGPURenderer.dispose()` on the WebGL2 backend calls `loseContext()`: under
   React StrictMode the cleanup ran on a live renderer and blanked the canvas
   (this was a bug in `RendererLifecycle`, fixed here).

## 6. Verified, and not

Tested in headless Chromium (SwiftShader) against the dev server and a
production build. **This sandbox has no WebGPU adapter under any flag**, so the
native WebGPU backend was never exercised.

| Claim | Result |
| --- | --- |
| Default path unchanged on WebGL | ✅ renders as before; Cellular frame outline identical to ±1 px; 0 console errors |
| `?renderer=webgpu` renders on the WebGL2 node backend | ✅ Macro, Architecture, Cellular, Roots all render; 0 console errors |
| TSL leaf compiles and shows veins; healthy colour unchanged | ✅ mean leaf RGB 48,131,58 vs 44,127,55 (standard) |
| Water stress yellows the leaf, veins stay greener | ✅ |
| Rain darkens the leaf | ✅ (~14 % in the green channel) |
| Wind: nothing moves at wind 0; motion at wind 8 | ✅ — but the diff also contains the existing whole-plant sway, so **leaf-tip flutter itself was not isolated or eyeballed** |
| Back-scatter translucency | ⚠️ compiled and running, but the measured effect at the test light angle is small (+2…5 per channel). Needs a look on a real GPU and tuning |
| Wet *gloss* (specular) | ⚠️ roughness is lowered, but no highlight was visible at the tested angles |
| Toggle WebGL ⇄ WebGPU, mode round-trips, URL sync | ✅ |
| GLB export with the node leaf material | Superseded: the export is built from the hero plant with a plain `MeshStandardMaterial` (species leaf colour, roughness 0.7) and never sees the live leaf material, so it is the same file under either renderer. The old scene-graph exporter's line-material warning is gone with it. Checked on classic WebGL only; not re-run under `?renderer=webgpu` |
| WebGPU chunk blocked → falls back to `WebGLRenderer` | ✅ renders identically to the default |
| Leaf chunk blocked → standard leaves stay | ✅ warning logged |
| Native WebGPU device: WGSL output, UBO-instancing path, device disposal | ❌ **not tested** |
| Reversed depth on the WebGL2 node backend; log depth without `EXT_clip_control` | ✅ plant and gem views, `e2e/depth.spec.ts` |
| Post pass (three's SSAO and bloom nodes) on the WebGL2 node backend | ✅ runs without warnings, `e2e/post.spec.ts`; strengths matched to the classic pass by eye |
| Parasite views | ⚠️ walked: the cyst wall is not drawn, translucent layers differ (`rendering-pipeline.md` §6) |
| Frame-rate cost | ❌ **not measured** (software rasteriser: ~12 vs ~60 FPS says nothing about real GPUs). `bench/frames.html` times the classic renderer; `rendering-pipeline.md` §5 |

## 7. Known differences and gotchas

- **Scene background is tone-mapped under `WebGPURenderer`.** The tone
  mapping makes three render through an intermediate target, and its output pass
  also tone-maps the clear colour, so `#0a0f0a` shows as ~(1,2,1) instead of
  (10,15,10). Objects and fog are unaffected. If it matters, set a background
  *node* or compensate; not done here.
- `THREE.LineLoop` is not supported by `WebGPURenderer` (it logs an error every
  frame). The Cellular frame was a `LineLoop`; it is now four `lineSegments`.
  Watch the console for other "Objects of type … are not supported" errors
  before flipping another mode.
- `PCFSoftShadowMap` is downgraded to `PCFShadowMap` with a console notice.
- Dev only: `three/tsl` is discovered late, so the first opt-in load after a
  fresh `npm run dev` reloads once.

## 8. Upgrade steps for another mode

1. Walk **every view** of the mode with `?renderer=webgpu` and a console open;
   fix unsupported objects and any `ShaderMaterial` / `onBeforeCompile` (port to
   node materials).
2. Check `<Environment>`, shadows, fog and tone mapping against the WebGL render
   (compare pixels with the sim paused — animated views need a noise floor).
3. Flip `NODE_READY_MODES[mode]` to `true` and add a test case.
4. Write the TSL material(s) per §5, with a classic fallback.
5. Test on a **real WebGPU device** and on a WebGL-only browser before making
   anything the default.

## 9. Follow-ups

- Real-GPU pass: tune translucency (`thickness*` nodes) and wet gloss; measure frame time.
- Better leaf silhouette (alpha-masked from `uv()`) and instanced-leaf meshes (AGENTS.md #2).
- Rain droplets. ~~A stem/bark material~~ done (§4c); next: wet bark.
- ~~Gem optical materials (IOR, dispersion — #15)~~ done (§4b). ~~Per-ray pleochroism, asterism~~ done (#75). Next: a traced cut stone on the node renderer; the classic one uses drei's `MeshRefractionMaterial` (GLSL only), so zoning seen through the stone is classic only.
- The parasite cyst wall is the next TSL consumer: without it the mode cannot pass §8 (`rendering-pipeline.md` §6).
- Default to WebGPU only after §6's unverified rows are verified on hardware.
