# Environment maps

Self-hosted image-based lighting for the 3D views. They are served from the app's
own origin, so the deployed site (GitHub Pages) and an offline copy keep their
lighting; nothing is fetched from a CDN at runtime.

| File | Used by | Poly Haven asset | Author |
| --- | --- | --- | --- |
| `forest_slope_256.hdr` | plant mode | [Forest Slope](https://polyhaven.com/a/forest_slope) | Andreas Mischok |
| `potsdamer_platz_1k.hdr` | gem mode | [Potsdamer Platz](https://polyhaven.com/a/potsdamer_platz) | Greg Zaal |

Parasite mode has no environment map (its lights are in `ParasiteViewer.tsx`).

## Source and licence

Both are equirectangular Radiance RGBE `.hdr` files made from the 1k (1024 × 512) ones of
[Poly Haven](https://polyhaven.com) (formerly HDRI Haven), published under
**CC0 1.0 Universal** (public domain; no attribution required, credit given here
anyway): <https://polyhaven.com/license>.

The originals (md5 as published by the Poly Haven API, `https://api.polyhaven.com/files/<asset>`)
are the files `@react-three/drei`'s `forest` and `city` presets used to download from a CDN on
every page load:

```
d7676fa11b7a6c4cc3333ac6505e08d2  https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/forest_slope_1k.hdr
d568c71e3cf00329f3ca32582f99338b  https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/potsdamer_platz_1k.hdr
```

- `potsdamer_platz_1k.hdr` is the original, byte for byte: polished stones reflect it, so its detail
  shows.
- `forest_slope_256.hdr` (md5 `d5f00a21bfcaa60ce699632a682b2884`) is the original at 256 × 128: each
  pixel is the mean linear radiance of a 4 × 4 block, rounded to RGBE and stored without run lengths.
  It is 131 kB where the original is 1.9 MB, and every plant session downloads it. Leaves (roughness
  0.7) and bark (0.9) blur the surroundings far below that resolution: on an oak at day 60, in every
  plant view (and on the node renderer in the three that are lit), dry and in rain, the pictures lit
  by the two maps differ by a mean of at most 0.03 out of 255.

## Changing them

The mapping from mode to file is in `src/modes/<mode>/index.ts` (`environment`), through
`envUrl()` in `src/modes/environment.ts`, which resolves the path against Vite's
`BASE_URL` so it works under `base: './'`. To swap a map, drop the new file here and
change that one string. Do not point `<Environment preset=…>` back at a drei preset: drei's
docs say presets "are not meant to be used in production" because they load from a CDN
(`modes/modes.test.ts` fails if a mode names a file that is not in this folder).

If gem mode's 1.5 MB (fetched when the mode is first opened, then cached) ever matters, an HDR →
gain-map `.webp` conversion would cut it to well under 1 MB at the cost of a slight change to the
reflections; that is a visual decision, so it was not made here.
