/**
 * Drift test for the documents agents and people read: every path they name exists, the three.js
 * version they state is the one `package.json` pins, and the root `AGENTS.md` stays short.
 */
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

const ROOT_LIMIT_BYTES = 12 * 1024

interface Entry {
  name: string
  isDirectory(): boolean
}

/** Typed by hand: there is no @types/node. */
const { process } = globalThis as unknown as {
  process: { getBuiltinModule(id: 'fs'): { readdirSync(path: string, options: { withFileTypes: true }): Entry[] } }
}
const fs = process.getBuiltinModule('fs')

/** Not part of a checkout, so a path in them must not count as existing. */
const UNTRACKED = new Set(['node_modules', '.git', 'dist', 'test-results', 'playwright-report', 'coverage'])

/** Every file and directory of the repository, relative to its root. */
function walk(dir = '', found: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir || '.', { withFileTypes: true })) {
    if (UNTRACKED.has(entry.name)) continue
    const path = dir ? `${dir}/${entry.name}` : entry.name
    found.push(path)
    if (entry.isDirectory()) walk(path, found)
  }
  return found
}

const PATHS = walk()
const EXISTS = new Set(PATHS)
const DIRECTORY_NAMES = new Set(PATHS.flatMap((path) => path.split('/').slice(0, -1)))

const read = (path: string): string => ts.sys.readFile(path)!

const DOCS = PATHS.filter((path) => /(^|\/)AGENTS\.md$|^README\.md$|^docs\/(design|views)\/[^/]+\.md$/.test(path))

/** Names a build writes, which no checkout holds. */
const BUILD_OUTPUT = [/^dist$/, /(^|\/)kernels\/generated$/, /Mode-\*\.js$/]

const EXTENSION = /\.(tsx?|jsx?|mjs|cjs|json|md|css|html|ya?ml|cpp|wgsl|sh|txt|png|jpe?g|gif|svg|glb|csv|wasm|webmanifest)$/

/** Is this inline code a path? Package names, `a/b` field pairs and lint rule names are not. */
function looksLikePath(code: string): boolean {
  if (!/^[\w.\-{},*<>[\]/…@]+$/.test(code) || code.startsWith('@')) return false
  if (EXTENSION.test(code) || code.endsWith('/')) return true
  return code.includes('/') && DIRECTORY_NAMES.has(code.replace(/^\//, '').split('/')[0]!)
}

/** `a/{b,c}.ts` names two files. */
function expandBraces(path: string): string[] {
  const braces = /\{([^{}]*)\}/.exec(path)
  if (!braces) return [path]
  const before = path.slice(0, braces.index)
  const after = path.slice(braces.index + braces[0].length)
  return braces[1]!.split(',').flatMap((choice) => expandBraces(before + choice + after))
}

function normalise(path: string): string {
  const parts: string[] = []
  for (const part of path.split('/')) {
    if (part === '..') parts.pop()
    else if (part !== '.' && part !== '') parts.push(part)
  }
  return parts.join('/')
}

const directoryOf = (doc: string): string => doc.slice(0, doc.lastIndexOf('/') + 1)

/**
 * Does a path written in `doc` name something? It may be written from the root, from the document's
 * own directory, or as the tail of a longer path (`soil/waterFlow.ts`), with or without `.ts`, and
 * with `*` or `<name>` standing for part of one segment.
 */
function exists(written: string, doc: string): boolean {
  if (BUILD_OUTPUT.some((pattern) => pattern.test(written))) return true
  const pattern = written
    .replace(/[.+?^$|()[\]\\{}]/g, '\\$&')
    .replace(/<\w+>/g, '[^/]+')
    .replace(/\*\*|\*/g, (stars) => (stars === '**' ? '.*' : '[^/]*'))
  const tail = new RegExp(`(^|/)${pattern}(\\.tsx?)?$`)
  return EXISTS.has(normalise(directoryOf(doc) + written)) || PATHS.some((path) => tail.test(path))
}

const withoutFences = (text: string): string => text.replace(/^```[\s\S]*?^```/gm, '')

/** The paths `text`, written in `doc`, names in backticks or links to, that are not there. */
function missingPaths(doc: string, text: string): string[] {
  const prose = withoutFences(text)
  const missing: string[] = []
  for (const [, code] of prose.matchAll(/`([^`\n]+)`/g)) {
    if (!looksLikePath(code!)) continue
    const path = code!.replace(/\/…$/, '').replace(/^\.?\//, '').replace(/\/$/, '')
    if (!expandBraces(path).every((one) => exists(one, doc))) missing.push(code!)
  }
  // a link is followed by a reader, so it has to be right from where the document is
  for (const [, target] of prose.replace(/`[^`\n]*`/g, 'code').matchAll(/\]\(([^)\s]+)\)/g)) {
    if (/^(https?:|mailto:|#)/.test(target!)) continue
    if (!EXISTS.has(normalise(directoryOf(doc) + target!.replace(/#.*$/, '')))) missing.push(target!)
  }
  return missing
}

describe('documents', () => {
  it('checks the documents agents and people read', () => {
    expect(DOCS).toEqual(expect.arrayContaining(['AGENTS.md', 'README.md', 'src/simulation/AGENTS.md', 'e2e/AGENTS.md']))
    expect(DOCS.filter((doc) => doc.startsWith('docs/design/')).length).toBeGreaterThan(0)
  })

  it.each(DOCS)('%s names only paths that exist', (doc) => {
    expect(missingPaths(doc, read(doc))).toEqual([])
  })

  it('would catch a path that is gone, however it is written', () => {
    const gone = [
      '`src/components/ParasiteViewer.tsx`',
      '`GrowthEngine.ts`',
      '`hooks/`',
      '`src/components/{PlantViewer,SoilPanel}`',
      '[plan](weekly_plan.md)',
      '![shot](docs/media/none.png)',
    ]
    for (const text of gone) expect(missingPaths('README.md', text), text).toHaveLength(1)
    const fine = '`soil/waterFlow.ts` `src/simulation/**` `three/webgpu` `tMin/tOpt/tMax` `@react-three/*` [docs](docs/design/sim-worker.md)'
    expect(missingPaths('README.md', fine)).toEqual([])
  })

  it('states the three.js version package.json pins', () => {
    const pinned = /(\d+\.\d+)/.exec((JSON.parse(read('package.json')) as { dependencies: { three: string } }).dependencies.three)![1]
    const stated = (doc: string) => [...read(doc).matchAll(/\bthree(?:\.js)? [~^]?(0\.\d+)/gi)].map((match) => match[1])
    expect(stated('AGENTS.md')).toContain(pinned)
    for (const doc of DOCS) for (const version of stated(doc)) expect(version, doc).toBe(pinned)
  })

  it('keeps the root AGENTS.md short, with every other one in its index', () => {
    const root = read('AGENTS.md')
    expect(new TextEncoder().encode(root).length).toBeLessThanOrEqual(ROOT_LIMIT_BYTES)
    const nested = PATHS.filter((path) => path.endsWith('/AGENTS.md'))
    expect(nested.length).toBeGreaterThan(0)
    for (const path of nested) expect(root).toContain(`\`${path}\``)
  })
})
