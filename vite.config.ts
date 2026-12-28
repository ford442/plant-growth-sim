/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * Third-party code every mode needs, in three files that change only when a dependency does, so a
 * redeploy of the app leaves them in the browser cache. By package name, not "all of node_modules":
 * a catch-all would also pull `leva` (the lazy `?debug=1` panel) into a chunk the first load waits for.
 *
 * - `three` is the core build. `three.webgpu`, `three.tsl` and `three.nodes` (what those two share)
 *   stay out: they are opt-in (`?renderer=webgpu`) and end up in lazy chunks. A three upgrade may add
 *   another such file: `e2e/network.spec.ts` weighs the first load, so it fails if one gets in here. `three/examples` stays with the code
 *   that imports it, because `fflate` lives in `vendor-r3f` and a chunk may not import its importer.
 * - `vendor-react` is React plus `zustand` (the app's stores and R3F's both need it).
 * - `vendor-r3f` is React Three Fiber, drei and what they bring.
 * - `gem-tracing` is lazy: three-mesh-bvh and drei's ray-traced gem material, which only gem mode
 *   imports. Named here because drei's index mentions both: without a group of their own they would
 *   go into `vendor-r3f`, and so into the first load.
 *
 * These are Rolldown `codeSplitting` groups. A group takes only the modules its test matches
 * (`includeDependenciesRecursively: false` below): with the default, `gem-tracing` takes the three
 * build it imports along with it, and `vendor-three` disappears into a chunk the first load needs.
 */
const VENDOR_CHUNKS: { chunk: string; test: RegExp }[] = [
  { chunk: 'gem-tracing', test: /\/node_modules\/(three-mesh-bvh\/|@react-three\/drei\/(core|materials)\/MeshRefractionMaterial)/ },
  { chunk: 'vendor-three', test: /\/node_modules\/three\/build\/(?!three\.(webgpu|tsl|nodes))/ },
  { chunk: 'vendor-react', test: /\/node_modules\/(react|react-dom|scheduler|use-sync-external-store|zustand)\// },
  {
    chunk: 'vendor-r3f',
    test: /\/node_modules\/(@react-three\/(?!drei\/(core|materials)\/MeshRefractionMaterial)|three-stdlib\/|fflate\/|@monogrid\/|suspend-react\/|its-fine\/|react-use-measure\/|@babel\/runtime\/)/,
  },
]

/**
 * Installable and offline. One service worker (Workbox, `generateSW`) precaches what plant mode
 * needs, the environment maps and the icons; a mode's lazy chunks and the opt-in renderer are
 * cached when first fetched. Everything is same-origin. A new build takes over once every tab of
 * the old one has closed: nothing reloads under a running simulation.
 */
const ON_DEMAND = ['GemMode', 'ParasiteMode', 'gem-tracing', 'three.webgpu', 'three.tsl', 'TuningPanel', 'nodePost']

const pwa = VitePWA({
  registerType: 'prompt', // no `skipWaiting`, so no forced reload
  manifest: {
    name: 'Plant Growth Simulator',
    short_name: 'PlantLab',
    description: 'Interactive multi-scale simulation of plants, crystals and a parasite, with guided lessons.',
    lang: 'en',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#0a0f0a',
    theme_color: '#0f1a12',
    icons: [
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      // the art keeps to the middle 80 %, so the same file survives a round mask
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  },
  workbox: {
    globPatterns: ['**/*.{html,js,css,wasm,svg,png,hdr,webmanifest}'],
    globIgnores: ON_DEMAND.map((name) => `assets/${name}-*`),
    maximumFileSizeToCacheInBytes: 3 * 1024 * 1024, // gem mode's environment map is 1.5 MB
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        // hashed file names never change their contents, so the cached copy is always right
        urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.includes('/assets/'),
        handler: 'CacheFirst',
        options: { cacheName: 'on-demand-assets', expiration: { maxEntries: 60 } },
      },
    ],
  },
})

// https://vite.dev/config/
// Use relative imports: keep TypeScript paths and Vite aliases unset together.
export default defineConfig({
  plugins: [react(), pwa],
  base: './', // good for GitHub Pages
  server: {
    port: 5173,
    open: true,
  },
  // the soil kernel's wasm module is loaded inside the sim worker, as its own chunk. Vite 8 leaves
  // `/* @__PURE__ */` notes in a worker's output but not in the page's; dropping them keeps the
  // kernel chunk the two builds share byte for byte the same file, fetched and precached once
  worker: { format: 'es', rolldownOptions: { output: { comments: { annotation: false } } } },
  test: {
    // long simulated runs share the cores (the golden garden alone holds one for ~20 s)
    testTimeout: 20_000,
  },
  build: {
    target: 'esnext', // Intentional bundle target, independent of TypeScript's ES2022 target.
    // Deliberately above Vite's 500 kB default. `vendor-three` (~755 kB) and the opt-in
    // `three.webgpu` (~655 kB) are one three.js build each and cannot be split further; they are
    // cached across deploys (see VENDOR_CHUNKS). Every other chunk is well under 500 kB (entry
    // ~405 kB), so the limit still catches a mode or a dependency that grows into a monolith.
    chunkSizeWarningLimit: 800,
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            // a module goes to the first group of the highest priority that matches it
            ...VENDOR_CHUNKS.map(({ chunk, test }) => ({ name: chunk, test, priority: 1 })),
            // everything else the page starts with, in the entry chunk. Left alone, Rolldown puts each
            // module that a lazy mode also imports into a small file of its own
            { name: 'index', tags: ['$initial'] },
          ],
        },
      },
    },
  },
})
