/** Every reference is in `docs/research/`, and every term points at real ones. */
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { GLOSSARY } from './glossary'
import { GEM_GLOSSARY } from './glossary.gem'
import { PARASITE_GLOSSARY } from './glossary.parasite'
import { PLANT_REFERENCES } from './references'
import { GEM_REFERENCES } from './references.gem'
import { PARASITE_REFERENCES } from './references.parasite'
import type { Reference, Term } from './types'

const root = ts.sys.getCurrentDirectory().split('\\').join('/')
const research = ts.sys
  .readDirectory(`${root}/docs/research`, ['.md'])
  .map((f) => ts.sys.readFile(f) ?? '')
  .join('\n')
  .replaceAll('*', '')

describe('the glossary', () => {
  const references: [string, Reference][] = Object.entries({ ...PLANT_REFERENCES, ...GEM_REFERENCES, ...PARASITE_REFERENCES })
  const terms: [Term, string][] = [
    ...Object.values(GLOSSARY).map((t): [Term, string] => [t, 'plant']),
    ...Object.values(GEM_GLOSSARY).map((t): [Term, string] => [t, 'gem']),
    ...Object.values(PARASITE_GLOSSARY).map((t): [Term, string] => [t, 'parasite']),
  ]

  it.each(references)('%s is written down in docs/research', (_key, ref) => {
    expect(research).toContain(ref.title)
    if (ref.doi) expect(research).toContain(ref.doi)
  })

  it('gives every term a definition, its own mode and at least one source', () => {
    expect(new Set(terms.map(([t]) => t.id)).size).toBe(terms.length)
    for (const [t, mode] of terms) {
      expect(t.mode, t.id).toBe(mode)
      expect(t.definition.length, t.id).toBeGreaterThan(20)
      expect(t.refs.length, t.id).toBeGreaterThan(0)
      for (const ref of t.refs) expect(ref, t.id).toBeDefined()
    }
  })
})
