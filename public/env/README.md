# Environment maps

Self-hosted image-based lighting for the 3D views. They are served from the app's
own origin, so the deployed site (GitHub Pages) and an offline copy keep their
lighting; nothing is fetched from a CDN at runtime.

| File | Used by | Poly Haven asset | Author |
| --- | --- | --- | --- |
| `forest_slope_1k.hdr` | plant mode | [Forest Slope](https://polyhaven.com/a/forest_slope) | Andreas Mischok |
| `potsdamer_platz_1k.hdr` | gem mode | [Potsdamer Platz](https://polyhaven.com/a/potsdamer_platz) | Greg Zaal |

Parasite mode has no environment map (its lights are in `ParasiteViewer.tsx`).

## Source and licence

Both are 1k (1024 × 512) equirectangular Radiance RGBE `.hdr` files from
[Poly Haven](https://polyhaven.com) (formerly HDRI Haven), published under
**CC0 1.0 Universal** (public domain; no attribution required, credit given here
anyway): <https://polyhaven.com/license>.

They are byte-for-byte the files `@react-three/drei`'s `forest` and `city`
presets used to download from a CDN on every page load, so lighting is unchanged:

```
d7676fa11b7a6c4cc3333ac6505e08d2  forest_slope_1k.hdr      https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/forest_slope_1k.hdr
d568c71e3cf00329f3ca32582f99338b  potsdamer_platz_1k.hdr   https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/1k/potsdamer_platz_1k.hdr
```

(md5 as published by the Poly Haven API, `https://api.polyhaven.com/files/<asset>`.)

## Changing them

The mapping from mode to file is in `src/modes/<mode>/index.ts` (`environment`), through
`envUrl()` in `src/modes/environment.ts`, which resolves the path against Vite's
`BASE_URL` so it works under `base: './'`. To swap a map, drop the new file here and
change that one string. Do not point `<Environment preset=…>` back at a drei preset: drei's
docs say presets "are not meant to be used in production" because they load from a CDN
(`modes/modes.test.ts` fails if a mode names a file that is not in this folder).

If the payload (3.4 MB, fetched once per mode and then cached) ever matters, an HDR → gain-map
`.webp` conversion would cut it to well under 1 MB at the cost of a slight change to the
lighting; that is a visual decision, so it was not made here.
