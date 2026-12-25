/** Gem mode's terms, in the gem chunk. */
import { GEM_REFERENCES } from './references.gem'
import { defineGlossary } from './types'

export const GEM_GLOSSARY = defineGlossary(GEM_REFERENCES, {
  supersaturation: {
    term: 'Supersaturation',
    definition: 'How much dissolved material the fluid holds compared with the most it can hold at rest (S). Above 1 a crystal grows; below 1 it dissolves.',
    mode: 'gem',
    source: ['burton1951'],
  },
  bcf: {
    term: 'BCF growth',
    definition: 'Burton, Cabrera and Frank: a screw dislocation gives a face a spiral step that never runs out, so it grows layer by layer even when the fluid is barely supersaturated.',
    mode: 'gem',
    source: ['burton1951'],
  },
  wulff: {
    term: 'Wulff habit',
    definition: 'The shape that results when each face advances at its own speed: slow faces end up large and fast ones grow themselves out of existence.',
    mode: 'gem',
    source: ['wulff1901'],
  },
  pleochroism: {
    term: 'Pleochroism',
    definition: 'A colour that depends on the direction light takes through the crystal, because it absorbs differently along different axes.',
    mode: 'gem',
    source: ['nassau2001'],
  },
  fluorescence: {
    term: 'Fluorescence',
    definition: 'Light given off by an impurity after it absorbs light of a shorter wavelength.',
    mode: 'gem',
    source: ['nassau2001'],
  },
  inclusions: {
    term: 'Inclusions',
    definition: 'Droplets of fluid, tiny crystals or cracks sealed inside a gem. They record how it grew.',
    mode: 'gem',
    source: ['gubelin1986'],
  },
})
