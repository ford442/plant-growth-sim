import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

// its deprecation warning is filtered out (rendering/threeConsole.ts), so lint has to say it
const NO_THREE_CLOCK = {
  selector: "NewExpression[callee.name='Clock'], NewExpression[callee.property.name='Clock']",
  message: 'THREE.Clock is deprecated: use THREE.Timer.',
}

// the layers above the simulation: it takes their state as arguments, never the other way round
const ABOVE_SIMULATION = ['stores', 'components', 'modes', 'rendering']
const ABOVE_SIMULATION_PATH = `/(^|[/])(${ABOVE_SIMULATION.join('|')})([/]|$)/`
const PURE_SIMULATION = 'src/simulation/ is pure: it may not import from stores/, components/, modes/ or rendering/.'

export default tseslint.config(
  // `kernels/generated` holds the emsdk build output (git-ignored, absent unless `npm run build:wasm` ran)
  { ignores: ['dist', 'playwright-report', 'test-results', 'src/simulation/ecosystem/kernels/generated'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['src/**/*.{ts,tsx}', 'bench/**/*.ts', 'e2e/**/*.ts', 'vite.config.ts', 'vitest.config.ts', 'playwright.config.ts', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      // Named one by one rather than spread from `recommended`, which since v7 also holds the React
      // Compiler's rules. The app is not built with the compiler, and any one of those rules costs a
      // compiler pass over every component (lint goes from 6 s to 10 s).
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      'no-restricted-syntax': ['error', NO_THREE_CLOCK],
    },
  },
  {
    files: ['src/simulation/**/*.{ts,tsx}'],
    rules: {
      // static imports and re-exports, types included: a type-only one still points the wrong way
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ABOVE_SIMULATION.map((dir) => `**/${dir}/**`), message: PURE_SIMULATION }] },
      ],
      // …and the two ways in that rule does not see. The options replace the ones above, so the
      // Clock ban is repeated
      'no-restricted-syntax': [
        'error',
        NO_THREE_CLOCK,
        { selector: `ImportExpression[source.value=${ABOVE_SIMULATION_PATH}]`, message: PURE_SIMULATION },
        { selector: `TSImportType[source.value=${ABOVE_SIMULATION_PATH}]`, message: PURE_SIMULATION },
      ],
    },
  },
  {
    files: ['e2e/**/*.ts', 'vite.config.ts', 'vitest.config.ts', 'playwright.config.ts', 'eslint.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
)
