import { ESLint } from 'eslint'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const root = ts.sys.getCurrentDirectory()

function readConfig(name: string) {
  const result = ts.readConfigFile(ts.sys.resolvePath(name), ts.sys.readFile)
  expect(result.error).toBeUndefined()
  return result.config
}

function parseConfig(name: string) {
  const result = ts.parseJsonConfigFileContent(readConfig(name), ts.sys, root)
  expect(result.errors).toEqual([])
  return result
}

describe('project toolchain', () => {
  it('builds the app and tooling through a reference-only solution', () => {
    expect(readConfig('tsconfig.json')).toEqual({
      files: [],
      references: [
        { path: './tsconfig.app.json' },
        { path: './tsconfig.node.json' },
        { path: './tsconfig.e2e.json' },
      ],
    })
    expect(parseConfig('tsconfig.app.json').fileNames).toContain(ts.sys.resolvePath('src/App.tsx'))
    const node = parseConfig('tsconfig.node.json')
    expect(node.fileNames).toEqual(expect.arrayContaining([
      ts.sys.resolvePath('vite.config.ts'),
      ts.sys.resolvePath('vitest.config.ts'),
      ts.sys.resolvePath('eslint.config.js'),
    ]))
    expect(parseConfig('tsconfig.e2e.json').fileNames).toEqual(expect.arrayContaining([
      ts.sys.resolvePath('playwright.config.ts'),
      ts.sys.resolvePath('e2e/smoke.spec.ts'),
    ]))
    expect(node.options.allowJs).toBe(true)
    expect(node.options.checkJs).toBe(true)
  })

  it('shares strict, unused, and ES2022 settings without a TypeScript-only alias', () => {
    for (const name of ['tsconfig.app.json', 'tsconfig.node.json', 'tsconfig.e2e.json']) {
      expect(readConfig(name).extends).toBe('./tsconfig.base.json')
      expect(parseConfig(name).options).toMatchObject({
        target: ts.ScriptTarget.ES2022,
        strict: true,
        noUnusedLocals: true,
        noUnusedParameters: true,
        exactOptionalPropertyTypes: true,
        noPropertyAccessFromIndexSignature: true,
        noEmit: true,
      })
      expect(parseConfig(name).options.paths).toBeUndefined()
    }
  })

  it('enables TypeScript, React hooks, and refresh lint rules for source and configs', async () => {
    const eslint = new ESLint({ cwd: root })
    for (const file of ['src/App.tsx', 'src/simulation/LSystem.ts', 'e2e/smoke.spec.ts', 'playwright.config.ts', 'vite.config.ts', 'eslint.config.js']) {
      const rules = (await eslint.calculateConfigForFile(ts.sys.resolvePath(file)))!.rules!
      expect(rules['@typescript-eslint/no-unused-vars'][0]).toBe(2)
      expect(rules['react-hooks/rules-of-hooks'][0]).toBe(2)
      expect(rules['react-hooks/exhaustive-deps'][0]).toBe(1)
      expect(rules['react-refresh/only-export-components'][0]).toBe(1)
    }
  })

  it('keeps src/simulation from importing the layers above it, by any kind of import', async () => {
    const eslint = new ESLint({ cwd: root })
    const forbidden = [
      "import type { SimMode } from '../stores/modeStore'\nexport type M = SimMode\n",
      "export { wake } from '../rendering/renderDemand'\n",
      "export type A = import('../stores/simStore').SimState\n",
      "export const load = () => import('../components/glb')\n",
      "export { MODES } from '../modes/registry'\n",
    ]
    for (const code of forbidden) {
      const [result] = await eslint.lintText(code, { filePath: ts.sys.resolvePath('src/simulation/clock.ts') })
      expect(result!.messages.map((message) => message.message).join(), code).toContain('src/simulation/ is pure')
    }
    // the same line is fine a layer up
    const [outside] = await eslint.lintText(forbidden[1]!, { filePath: ts.sys.resolvePath('src/worker/start.ts') })
    expect(outside!.messages).toEqual([])
  })
})
