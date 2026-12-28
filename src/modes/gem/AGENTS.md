# AGENTS.md — gem mode (`src/modes/gem/`)

Gem views and panels (epic #1). The crystal and the cutting bench are modelled in `src/simulation/`. The root `AGENTS.md` applies too.

- `src/components/CrystalViewer.tsx` (formation / crystal views; `useSpecimen` is the per-frame driver: ease → re-mesh → appearance → material) + `LatticeView.tsx` (atomic lattice; its `latticeDepth` is in `CrystalLattice.ts`). The gem views read `useGemStore`, never `useSimStore`
- `src/components/gem/habitGeometry.ts` (`HabitGeometry`: unit-radius habit mesh rewritten in place, `pleo` = |n·c| attribute, vertex colours = face-indexing colours or the pleochroic tint), `gem/useGemMaterial.ts` (classic `MeshPhysicalMaterial` driven per frame; swaps in the TSL one on a node renderer), `gem/tsl/gemNodeMaterial.ts` (`MeshPhysicalNodeMaterial` + procedural inclusions in `positionGeometry`, fluorescence / glow emissive, frost roughness, cleavage iridescence; **dynamic `import()` only**)
- `src/components/GeologyPanel.tsx` + `PhaseDiagram.tsx` + `GemInfoPanel.tsx` — gem UI
- `src/components/gem/cut/` — `CutView.tsx` (ghosted rough + stone, or the finished stone, turntable and lamp), `cutGeometry.ts` (the mesh is in the **crystal's** frame, so +Y is the c-axis for every material), `pose.ts`, `tracedMaterial.ts` (drei's `MeshRefractionMaterial` with its shader patched for log depth, zoned pleochroic absorption, cloud and the lamp; `patchShader` throws when a drei upgrade moves an anchor), `cutExport.ts` (GLB at true size in metres; shares `components/glb.ts` with the plant export), `CutPanel.tsx`. Traced only on the classic renderer, for faceted stones, above low quality; everything else uses `useGemMaterial`. `gem/asterism.ts` is the star of a silky cabochon (`starLight` is the tested reference for the GLSL and TSL versions)

## Notes

- Gem looks: put optical identity in `GemstoneDef.look` and derive from it in `gemAppearance()` (pure), never in the material. The classic and TSL materials must both read the same `GemAppearance`; only the inclusion scene is TSL-only. The displayed specimen is eased (`easeHabit`), the sim's `crystal.h` is not — do not ease inside `stepCrystal`
