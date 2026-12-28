import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { NODE_READY_MODES } from '../rendering/rendererPreference'
import { lostTies, parseCss, specificity } from '../testing/cssRules'
import { MODE_LIST, MODES } from './registry'

// `ts.sys` is the file system here, as in toolchain.test.ts: the project has no @types/node
const root = ts.sys.getCurrentDirectory().split('\\').join('/')
const at = (path: string) => `${root}/${path}`
const exists = (file: string) => ts.sys.fileExists(file)
const read = (file: string): string => {
  const text = ts.sys.readFile(file)
  if (text === undefined) throw new Error(`cannot read ${file}`)
  return text
}
const rel = (file: string) => file.slice(root.length + 1)

describe('the mode registry', () => {
  it('has exactly one definition per SimMode, under its own id', () => {
    expect(Object.keys(MODES).sort()).toEqual(Object.keys(NODE_READY_MODES).sort())
    for (const [key, def] of Object.entries(MODES)) expect(def.id).toBe(key)
    expect(MODE_LIST.map((m) => m.id)).toEqual(['plant', 'gem', 'parasite']) // the mode switch order
  })

  it.each(MODE_LIST.map((m) => [m.id, m] as const))('%s: tabs, default scale and chrome are coherent', (_id, def) => {
    const ids = def.tabs.map((t) => t.id)
    expect(ids.length).toBeGreaterThan(0)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toContain(def.defaultScale)
    for (const text of [def.switchLabel, def.icon, def.title, def.subtitle, def.footer]) expect(text.trim()).not.toBe('')
    expect(def.background).toMatch(/^#[0-9a-f]{6}$/i)
    expect(def.preload).toBeTypeOf('function') // not called: for a lazy mode it starts the real chunk download
  })

  it.each(MODE_LIST.map((m) => [m.id, m] as const))('%s: every tab has a usable camera envelope', (_id, def) => {
    for (const tab of def.tabs) {
      const c = def.cameraFor(tab.id)
      expect(c.target).toHaveLength(3)
      for (const v of [...c.target, c.minDistance, c.maxDistance, c.maxPolarAngle]) expect(Number.isFinite(v)).toBe(true)
      expect(c.minDistance).toBeGreaterThan(0)
      expect(c.maxDistance).toBeGreaterThan(c.minDistance)
      expect(c.maxPolarAngle).toBeGreaterThan(Math.PI / 2)
      expect(c.maxPolarAngle).toBeLessThanOrEqual(Math.PI)
      // OrbitControls would re-apply a fresh array every render; the same view must give the same one
      expect(def.cameraFor(tab.id).target).toBe(c.target)
    }
  })

  it('keeps the fog and the clear colour of the old shell (plant and gem fog, parasite none)', () => {
    expect(MODES.plant).toMatchObject({ background: '#0a0f0a', fog: { near: 12, far: 35 } })
    expect(MODES.gem).toMatchObject({ background: '#08070d', fog: { near: 12, far: 35 } })
    expect(MODES.parasite).toMatchObject({ background: '#05080c', fog: null })
  })

  it('every environment is a file we ship in public/env, never a CDN preset', () => {
    const envs = MODE_LIST.map((m) => m.environment).filter((e) => e !== null)
    expect(envs.length).toBeGreaterThan(0)
    for (const env of envs) {
      expect(env.file).toMatch(/^[\w.-]+\.hdr$/) // a bare file name: no URL, no path, no query
      expect(exists(at(`public/env/${env.file}`))).toBe(true)
    }
    // the gem softboxes are classic-renderer only (the node renderer's cube camera rejects them)
    expect(MODES.gem.environment).toMatchObject({ extrasClassicOnly: true })
    expect(MODES.gem.environment?.Extras).toBeTypeOf('function')
  })

  it('documents every file in public/env/README.md with its licence', () => {
    const readme = read(at('public/env/README.md'))
    for (const env of MODE_LIST.map((m) => m.environment)) {
      if (env) expect(readme).toContain(env.file)
    }
    expect(readme).toMatch(/CC0/)
    expect(readme).toMatch(/polyhaven/i)
  })
})

// ---------------------------------------------------------------------------
// What the first load can reach
// ---------------------------------------------------------------------------

const EXTENSIONS = ['.ts', '.tsx', '/index.ts', '/index.tsx']

const besides = (from: string, specifier: string) =>
  ts.sys.resolvePath(`${from.slice(0, from.lastIndexOf('/'))}/${specifier}`).split('\\').join('/')

function resolveLocal(from: string, specifier: string): string | null {
  if (!specifier.startsWith('.')) return null // a package
  const base = besides(from, specifier)
  for (const ext of ['', ...EXTENSIONS]) {
    const candidate = base + ext
    if (/\.(ts|tsx)$/.test(candidate) && exists(candidate)) return candidate
  }
  return null // a stylesheet, an asset…
}

/** The files `file` loads as soon as it is loaded: static imports and re-exports, not `import()` and not types. */
const staticImports = (file: string): string[] => specifiers(file).flatMap((s) => resolveLocal(file, s) ?? [])

function specifiers(file: string): string[] {
  const source = ts.createSourceFile(file, read(file), ts.ScriptTarget.ES2022, true)
  const out: string[] = []
  for (const st of source.statements) {
    let specifier: ts.Expression | undefined
    if (ts.isImportDeclaration(st)) {
      const clause = st.importClause
      if (clause?.isTypeOnly) continue
      const named = clause?.namedBindings
      const onlyInlineTypes =
        clause && !clause.name && named && ts.isNamedImports(named) && named.elements.every((e) => e.isTypeOnly)
      if (onlyInlineTypes) continue
      specifier = st.moduleSpecifier
    } else if (ts.isExportDeclaration(st) && st.moduleSpecifier && !st.isTypeOnly) {
      specifier = st.moduleSpecifier
    }
    if (specifier && ts.isStringLiteral(specifier)) out.push(specifier.text)
  }
  return out
}

/** The stylesheets `file` imports, from the root of the repository. */
const stylesheets = (file: string): string[] =>
  specifiers(file).filter((s) => s.endsWith('.css') && s.startsWith('.')).map((s) => rel(besides(file, s)))

function reachable(entry: string): Set<string> {
  const seen = new Set<string>()
  const queue = [entry]
  while (queue.length) {
    const file = queue.pop()!
    if (seen.has(file)) continue
    seen.add(file)
    queue.push(...staticImports(file))
  }
  return seen
}

describe('the first load (static imports from main.tsx)', () => {
  const first = reachable(at('src/main.tsx'))
  const firstLoad = [...first].map(rel)
  const has = (prefix: string) => firstLoad.some((f) => f === prefix || f.startsWith(prefix))

  it('reaches plant mode, the shell and the stores', () => {
    for (const f of [
      'src/App.tsx',
      'src/modes/registry.ts',
      'src/modes/plant/PlantMode.tsx',
      'src/modes/plant/PlantViewer.tsx',
      'src/components/SimClock.tsx',
      'src/stores/clockDriver.ts',
      'src/stores/gemStore.ts', // the crystal ticks on the shared clock in every mode
    ]) {
      expect(firstLoad, f).toContain(f)
    }
  })

  /** A file that is not there is not reached either, and would prove nothing. */
  const notReached = (f: string) => {
    expect(exists(at(f)), `${f} exists`).toBe(true)
    expect(firstLoad, f).not.toContain(f)
  }

  it('does not reach gem mode’s views', () => {
    for (const f of [
      'src/modes/gem/GemMode.tsx',
      'src/modes/gem/CrystalViewer.tsx',
      'src/modes/gem/LatticeView.tsx',
      'src/modes/gem/GemInfoPanel.tsx',
      'src/modes/gem/GeologyPanel.tsx',
    ]) {
      notReached(f)
    }
    // of its folder: the definition, the tab list, and the studio lights its environment bakes in
    expect(firstLoad.filter((f) => f.startsWith('src/modes/gem/')).sort()).toEqual([
      'src/modes/gem/GemLightformers.tsx',
      'src/modes/gem/gemGlow.ts',
      'src/modes/gem/index.ts',
      'src/modes/gem/tabs.ts',
    ])
  })

  it('does not reach the lapidary: its simulation, its store, its view, or three-mesh-bvh', () => {
    expect(has('src/simulation/lapidary/')).toBe(false)
    expect(has('src/modes/gem/cut/')).toBe(false)
    expect(firstLoad).not.toContain('src/stores/lapidaryStore.ts')
    const tracing = (file: string) => specifiers(file).filter((s) => /three-mesh-bvh|MeshRefractionMaterial/.test(s))
    for (const file of first) expect(tracing(file), rel(file)).toEqual([])
    // but gem mode does, and brings both with it
    const gem = [...reachable(at('src/modes/gem/GemMode.tsx'))]
    expect(gem.map(rel)).toContain('src/modes/gem/cut/CutView.tsx')
    expect(gem.map(rel)).toContain('src/simulation/lapidary/fit.ts')
    expect(gem.flatMap(tracing)).toContain('three-mesh-bvh')
  })

  it('does not reach parasite mode: its views, its stores or its simulation', () => {
    for (const f of [
      'src/modes/parasite/ParasiteMode.tsx',
      'src/modes/parasite/runtime.ts',
      'src/modes/parasite/ParasiteViewer.tsx',
      'src/modes/parasite/HostPanel.tsx',
      'src/modes/parasite/ObjectivePanel.tsx',
      'src/modes/parasite/ParasiteInfoPanel.tsx',
      'src/modes/parasite/ViewportHint.tsx',
      'src/stores/parasiteStore.ts',
      'src/stores/lyticStore.ts',
      // the behavioural layer and the Field view (issue #76)
      'src/modes/parasite/FieldView.tsx',
      'src/modes/parasite/FieldHud.tsx',
      'src/modes/parasite/FieldPanel.tsx',
      'src/modes/parasite/CampaignPanel.tsx',
      'src/stores/fieldViewStore.ts',
      'src/simulation/parasite/campaign.ts',
      'src/simulation/parasite/systems/behaviour.ts',
    ]) {
      notReached(f)
    }
    expect(has('src/simulation/parasite/')).toBe(false)
    expect(has('src/simulation/parasite/behaviour/')).toBe(false)
    // of its folder, only the definition and the tab list are in the first load
    expect(firstLoad.filter((f) => f.startsWith('src/modes/parasite/')).sort()).toEqual(['src/modes/parasite/index.ts', 'src/modes/parasite/tabs.ts'])
    expect(has('src/modes/parasite/field/')).toBe(false)
  })

  it.each([
    ['gem', () => import('./gem/GemMode')],
    ['parasite', () => import('./parasite/ParasiteMode')],
  ] as const)('the %s entry module (what its dynamic import loads) exports the four per-mode components', async (_mode, load) => {
    const views = await load()
    for (const name of ['Selector', 'Scene', 'Sidebar', 'ViewportOverlay'] as const) expect(views[name]).toBeTypeOf('function')
  }, 60_000)

  it('reaches each lazy mode only through its one dynamic import, which has the mode’s views behind it', () => {
    for (const [mode, entry, mustHave] of [
      ['gem', 'src/modes/gem/GemMode.tsx', 'src/modes/gem/CrystalViewer.tsx'],
      ['parasite', 'src/modes/parasite/ParasiteMode.tsx', 'src/modes/parasite/ParasiteViewer.tsx'],
    ] as const) {
      const index = read(at(`src/modes/${mode}/index.ts`))
      expect(index).toMatch(new RegExp(`import\\('\\./${entry.split('/').pop()!.replace('.tsx', '')}'\\)`))
      expect(exists(at(entry))).toBe(true)
      expect([...reachable(at(entry))].map(rel)).toContain(mustHave)
    }
  })

  it('App.tsx has no mode branches: it reads the active definition', () => {
    const app = read(at('src/App.tsx'))
    expect(app).not.toMatch(/\bisGem\b|\bisParasite\b|\bisPlant\b/)
    expect(app).not.toMatch(/mode\s*[!=]==?\s*['"]/) // no `mode === 'gem'`
    expect(app).not.toMatch(/['"](plant|gem|parasite)['"]/) // no mode id named at all
    expect(app).not.toMatch(/modes\/(plant|gem|parasite|shared)\//)
  })
})

// ---------------------------------------------------------------------------
// Stylesheets
// ---------------------------------------------------------------------------

describe('stylesheets', () => {
  const sources = ts.sys.readDirectory(at('src'), ['.ts', '.tsx']).map((f) => f.split('\\').join('/'))
  const importers = (css: string) => sources.filter((f) => stylesheets(f).includes(css)).map(rel)
  const sheet = (path: string) => parseCss(read(at(path)))
  const MODE_SHEETS = [
    ['src/modes/gem/gem.css', 'src/modes/gem/GemMode.tsx'],
    ['src/modes/parasite/parasite.css', 'src/modes/parasite/ParasiteMode.tsx'],
  ] as const

  it('the first load has the shell’s sheets and no mode’s', () => {
    const first = [...reachable(at('src/main.tsx'))].flatMap(stylesheets)
    expect([...new Set(first)].sort()).toEqual(['src/App.css', 'src/components/learn/term.css', 'src/index.css', 'src/layout.css'])
  })

  it.each(MODE_SHEETS)('%s arrives with its mode’s chunk: only the lazy entry imports it', (css, entry) => {
    expect(importers(css)).toEqual([entry])
  })

  // a lazy sheet is appended after layout.css, so on a tie it would win: see the head of layout.css
  it.each(MODE_SHEETS)('layout.css still wins over %s, which loads after it', (css) => {
    const layout = sheet('src/layout.css')
    const mode = sheet(css)
    expect(layout.length).toBeGreaterThan(50)
    expect(mode.length).toBeGreaterThan(20)
    expect(lostTies(layout, mode)).toEqual([])
  })

  it('the cascade check sees a tie, a shorthand’s reset and a heavier rule that settles it', () => {
    expect(specificity(".app .control input[type='range']")).toBe(301)
    expect(specificity('.app .viewport:has(.game-hud) .slice-scalebar')).toBe(400)
    const later = parseCss('.mode-x .track { background: red }')
    expect(lostTies(parseCss('@media (pointer: coarse) { .app .track { background-clip: padding-box } }'), later)).toHaveLength(1)
    expect(lostTies(parseCss('.app .main .track { background-clip: padding-box }'), later)).toEqual([])
    expect(lostTies(parseCss('.lytic-step { flex: 0 0 25% }'), parseCss('.lytic-step { flex: 1 }'))).toHaveLength(1)
    const heavier = '.app .hud-item { min-width: 0 } .app .field-hud .hud-item { min-width: 8rem }'
    expect(lostTies(parseCss(heavier), parseCss('.field-hud .hud-item { min-width: 11rem }'))).toEqual([])
  })
})
