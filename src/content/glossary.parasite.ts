/** Parasite mode's terms, in the parasite chunk. */
import { PARASITE_REFERENCES } from './references.parasite'
import { defineGlossary } from './types'

export const PARASITE_GLOSSARY = defineGlossary(PARASITE_REFERENCES, {
  tachyzoite: {
    term: 'Tachyzoite',
    definition: 'The fast-dividing, crescent-shaped form, a few micrometres long, that spreads the acute infection.',
    mode: 'parasite',
    source: ['dubey1998'],
  },
  bradyzoite: {
    term: 'Bradyzoite',
    definition: 'The slow-dividing form packed inside tissue cysts, which can last as long as the host does.',
    mode: 'parasite',
    source: ['dubey1998'],
  },
  oocyst: {
    term: 'Oocyst',
    definition: 'The tough stage shed by cats. Once it has sporulated it stays infectious in soil and water.',
    mode: 'parasite',
    source: ['dubey2010'],
  },
  movingJunction: {
    term: 'Moving junction',
    definition: 'A ring where the parasite’s AMA1 grips its own RON2, planted in the host membrane. The parasite pulls itself in through it.',
    mode: 'parasite',
    source: ['besteiro2011'],
  },
  glideosome: {
    term: 'Glideosome',
    definition: 'The actin–myosin motor under the parasite’s surface that draws adhesins backwards, so that it glides forwards.',
    mode: 'parasite',
    source: ['frenal2017'],
  },
  conoid: {
    term: 'Conoid',
    definition: 'A small cone of tubulin at the tip that protrudes during motility and invasion; secretion passes through it.',
    mode: 'parasite',
    source: ['katris2014'],
  },
  bfd1: {
    term: 'BFD1',
    definition: 'The master regulator that turns tachyzoites into bradyzoites. BFD2 boosts its translation and BFD1 boosts BFD2, so the switch holds itself on.',
    mode: 'parasite',
    source: ['waldman2020', 'licon2023'],
  },
  plp1: {
    term: 'TgPLP1',
    definition: 'A perforin-like protein released at egress that punches holes in the vacuole and host-cell membranes.',
    mode: 'parasite',
    source: ['kafsack2009'],
  },
  endodyogeny: {
    term: 'Endodyogeny',
    definition: 'Division by building two daughters inside the mother cell, which is used up as they grow.',
    mode: 'parasite',
    source: ['sheffield1968'],
  },
  irg: {
    term: 'IRG proteins',
    definition: 'Immunity-related GTPases of the host that load onto the vacuole membrane and tear it apart. The parasite’s ROP18 kinase blocks them.',
    mode: 'parasite',
    source: ['steinfeldt2010'],
  },
  rop16: {
    term: 'ROP16',
    definition: 'A parasite kinase injected into the host cell that steers macrophages away from their killing programme.',
    mode: 'parasite',
    source: ['saeij2007'],
  },
  tgist: {
    term: 'TgIST',
    definition: 'A parasite protein that holds down the host genes interferon-γ would switch on.',
    mode: 'parasite',
    source: ['gay2016'],
  },
  catAttraction: {
    term: 'Loss of cat aversion',
    definition: 'Infected rodents lose some of their fear of cat odour. Whether this is specific to cats, and why, is still debated.',
    mode: 'parasite',
    source: ['vyas2007'],
  },
})
