import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
// Use relative imports: keep TypeScript paths and Vite aliases unset together.
export default defineConfig({
  plugins: [react()],
  base: './', // good for GitHub Pages
  server: {
    port: 5173,
    open: true,
  },
  build: {
    target: 'esnext', // Intentional bundle target, independent of TypeScript's ES2022 target.
  },
})
