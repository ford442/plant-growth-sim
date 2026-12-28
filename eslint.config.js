import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'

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
      // its deprecation warning is filtered out (rendering/threeConsole.ts), so lint has to say it
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Clock'], NewExpression[callee.property.name='Clock']",
          message: 'THREE.Clock is deprecated: use THREE.Timer.',
        },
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
