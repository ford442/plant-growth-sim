import { configDefaults, defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    // drei and fiber have no `exports` map; without this they resolve to their CommonJS `main`
    ssr: { resolve: { mainFields: ['module', 'main'] } },
    test: {
      environment: 'node',
      server: {
        deps: {
          // Left to node, drei and fiber load their CommonJS builds, which `require('three')` and give
          // a test run a second copy of three next to the ESM one. Processed by Vite they resolve the
          // ESM builds. `src/testing/threeCopies.test.ts` fails if a second copy comes back.
          inline: [/@react-three\//],
        },
      },
      projects: [
        {
          // The pure simulation reuses workers. Its only module state is memo caches over constant
          // preset tables and the soil kernel's scratch buffers, which every step overwrites before
          // it reads them (`simulation/soil/scratch.test.ts`).
          extends: true,
          test: { name: 'simulation', include: ['src/simulation/**/*.test.ts'], isolate: false },
        },
        {
          extends: true,
          test: {
            name: 'app',
            include: ['src/**/*.test.{ts,tsx}'],
            exclude: [...configDefaults.exclude, 'src/simulation/**'],
          },
        },
      ],
    },
  }),
)
