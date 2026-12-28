# Follow-ups noted while building

Ideas left over from finished work, moved here from `AGENTS.md`. GitHub issues are the task board: open one before starting on any of these.

1. ~~Replace lineSegments with proper tube / instanced cylinder branches~~ (done: one instanced cylinder per L-system segment, `branchMatrix.ts`; ~~taper, pipe-model thickening, TSL bark~~ done, #69. Next: root flare, branch collars at a fork)
2. ~~Better leaf meshes (or simple instanced planes with better orientation)~~ (done: per-species shaped blades, `leafGeometry.ts`; leaves open off the twig and turn their upper face toward the sun. Next: compound leaves / several leaves per node, light direction from a time-of-day sun, per-leaf colour variation that survives a generation step)
3. ~~Smooth growth interpolation (lerp between L-system generations)~~ (done: `LSystemMorph.ts`; the sim exposes a continuous `lsystemProgress`, the view blends generation `floor(progress)` into the next by its fractional part)
4. ~~Real cellular cross-section with animated division~~ (done, #13: `TissueGrowth.ts` + cellular view; ~~stomata / leaf tissue~~ done, the Leaf view; next: anticlinal divisions to widen the cambium)
5. ~~Soil moisture field~~ (done with the soil mineral field, `SoilField.ts`) + ~~animated water particles into roots~~ (done: `uptakeField` + `soil/waterFlow.ts`; ~~leaf-side handoff, transpiration out of the stomata~~ done, `stomata.ts` + `shootPath.ts`; next: per-species flow tuning, xylem cavitation, stomata that differ between sun and shade leaves)
6. ~~WebGPU / TSL upgrade path~~ (path documented and prototyped, #19: opt-in `?renderer=webgpu`, TSL leaf material; next: verify on a native WebGPU device, tune translucency/gloss, TSL stems once tube branches land, port gem/parasite modes — see `docs/design/webgpu-tsl.md` §8–9)
7. ~~Seasons~~ (done, #70: climate, phenology, sun and sky, autumn, flowers, rain). Next: snow and frost, compound flowers seen close up, seed dispersal (#71), leaf litter feeding the soil
8. ~~Export current plant as GLB~~ (done: the focused plant's current pose, instanced cylinders + blades, no sway, same file from every view, round-trip tested. ~~animation tracks / time-lapse~~ (done: sampled-frame time-lapse from the day history). Next: a viewer that does not need `EXT_mesh_gpu_instancing`)

9. ~~Ecosystem: worker, soil kernels, shared soil, canopy light, reproduction~~ (done, #71). Next: time the WebGPU kernel on a real GPU; draw the soil straight from its buffers (needs renderer and kernel on one device, `docs/design/sim-worker.md` §4); merge the garden's draws; parasite oocysts and gem geodes in the shared soil

## Gem

- ~~TSL optical materials (IOR/dispersion/colour vs T)~~ (done, #15: `GemOptics.ts` + `gem/tsl/gemNodeMaterial.ts`; gem mode is in `NODE_READY_MODES`). ~~Per-ray pleochroism, zoning seen through the stone, asterism~~ (done, #75; zoning through the stone only in the traced Cut view). Next: tune on a real WebGPU device, trace cut stones on the node renderer
- ~~Mineral–root co-evolution~~ (done: `SoilField.ts` + Roots view). Next: share the substrate with the parasite oocyst field; ~~carry a soil geode's own conditions into the gem crystal~~ (done, #75)

## Parasite

- The felid gut deserves its own view scale (enterocytes + endopolygeny); it currently reuses the tissue scene
- Congenital / vertical transmission route (research §1, path 4)
- TSL materials for the pellicle and cyst wall (the WebGPU path, #19, has landed; parasite is not node-ready yet)
- Share the soil mineral field (#12 Phase 4, `SoilField.ts`) with the oocyst field: oocysts and geodes in one substrate

## Open questions

- A single repo with several modes for good, or an eventual package split (`@lab/plant`, `@lab/parasite`)?
