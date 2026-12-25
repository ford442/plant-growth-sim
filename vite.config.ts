/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Third-party code every mode needs, in three files that change only when a dependency does, so a
 * redeploy of the app leaves them in the browser cache. By package name, not "all of node_modules":
 * a catch-all would also pull `leva` (the lazy `?debug=1` panel) into a chunk the first load waits for.
 *
 * - `three` is the core build. `three.webgpu` / `three.tsl` stay out: they are opt-in
 *   (`?renderer=webgpu`) and already their own lazy chunks. `three/examples` stays with the code
 *   that imports it, because `fflate` lives in `vendor-r3f` and a chunk may not import its importer.
 * - `vendor-react` is React plus `zustand` (the app's stores and R3F's both need it).
 * - `vendor-r3f` is React Three Fiber, drei and what they bring.
 * - `gem-tracing` is lazy: three-mesh-bvh and drei's ray-traced gem material, which only gem mode
 *   imports. Named here because drei's index mentions both, and a manual chunk takes its modules'
 *   dependencies with it: `vendor-r3f` would otherwise carry them into the first load.
 */
const VENDOR_CHUNKS: { chunk: string; test: RegExp }[] = [
  { chunk: 'gem-tracing', test: /\/node_modules\/(three-mesh-bvh\/|@react-three\/drei\/(core|materials)\/MeshRefractionMaterial)/ },
  { chunk: 'vendor-three', test: /\/node_modules\/three\/build\/(?!three\.(webgpu|tsl))/ },
  { chunk: 'vendor-react', test: /\/node_modules\/(react|react-dom|scheduler|use-sync-external-store|zustand)\// },
  {
    chunk: 'vendor-r3f',
    test: /\/node_modules\/(@react-three\/(?!drei\/(core|materials)\/MeshRefractionMaterial)|three-stdlib\/|fflate\/|@monogrid\/|suspend-react\/|its-fine\/|react-use-measure\/|@babel\/runtime\/)/,
  },
]

// https://vite.dev/config/
// Use relative imports: keep TypeScript paths and Vite aliases unset together.
export default defineConfig({
  plugins: [react()],
  base: './', // good for GitHub Pages
  server: {
    port: 5173,
    open: true,
  },
  // the soil kernel's wasm module is loaded inside the sim worker, as its own chunk
  worker: { format: 'es' },
  test: {
    // long simulated runs share the cores (the golden garden alone holds one for ~20 s)
    testTimeout: 20_000,
  },
  build: {
    target: 'esnext', // Intentional bundle target, independent of TypeScript's ES2022 target.
    // Deliberately above Vite's 500 kB default. `vendor-three` (~750 kB) and the opt-in
    // `three.webgpu` (~715 kB) are one three.js build each and cannot be split further; they are
    // cached across deploys (see VENDOR_CHUNKS). Every chunk of our own code is well under 500 kB
    // (entry ~175 kB), so the limit still catches a mode or a dependency that grows into a monolith.
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: {
        manualChunks: (id) => VENDOR_CHUNKS.find((v) => v.test.test(id))?.chunk,
      },
    },
  },
})
