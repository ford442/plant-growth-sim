/** Plant mode's terms (first load). Gem and parasite terms are in their chunks. */
import { PLANT_REFERENCES } from './references'
import { defineGlossary } from './types'

export const GLOSSARY = defineGlossary(PLANT_REFERENCES, {
  limitingFactor: {
    term: 'Limiting factor',
    definition: 'Growth goes only as fast as whatever is scarcest allows (Liebig’s law of the minimum). This simulation multiplies its factors and names the weakest.',
    mode: 'plant',
    source: ['liebig1840'],
  },
  cardinalTemperatures: {
    term: 'Optimum temperature',
    definition: 'A species grows between a coldest and a hottest temperature, fastest at an optimum between them. These three are its cardinal temperatures.',
    mode: 'plant',
    source: ['yanHunt1999'],
  },
  lSystem: {
    term: 'L-system',
    definition: 'Rules that rewrite a string of symbols again and again; a drawing “turtle” reads the result as branches and leaves.',
    mode: 'plant',
    source: ['lindenmayer1968', 'prusinkiewicz1990'],
  },
  metamer: {
    term: 'Metamer',
    definition: 'The unit a shoot is built from: a length of stem, the node at its end, the leaf there and the bud in its axil. The tip lays down one after another.',
    mode: 'plant',
    source: ['barthelemy2007'],
  },
  pipeModel: {
    term: 'Pipe model',
    definition: 'A branch is as thick as it must be to supply all the twigs above it, so cross-section area is roughly kept at every fork.',
    mode: 'plant',
    source: ['shinozaki1964'],
  },
  cambium: {
    term: 'Cambium',
    definition: 'A thin cylinder of dividing cells under the bark. It lays wood (xylem) inwards and phloem outwards, so the stem thickens.',
    mode: 'plant',
    source: ['larson1994'],
  },
  xylem: {
    term: 'Xylem',
    definition: 'The tissue that carries water and minerals up from the roots. Its older layers are wood.',
    mode: 'plant',
    source: ['larson1994', 'dixonJoly1895'],
  },
  phloem: {
    term: 'Phloem',
    definition: 'The tissue that carries sugar from the leaves to where it is used. It lies outside the cambium.',
    mode: 'plant',
    source: ['larson1994'],
  },
  growthRing: {
    term: 'Growth ring',
    definition: 'One season of wood: wide, thin-walled earlywood followed by small, thick-walled latewood.',
    mode: 'plant',
    source: ['larson1994'],
  },
  transpiration: {
    term: 'Transpiration',
    definition: 'Water evaporating from the leaves. It pulls an unbroken column of water up from the roots.',
    mode: 'plant',
    source: ['dixonJoly1895'],
  },
  stomata: {
    term: 'Stomata',
    definition: 'Pores in the skin of a leaf, each between two guard cells. Open, they let carbon dioxide in and water vapour out; a plant short of water closes them, and grows more slowly for it.',
    mode: 'plant',
    source: ['farquharSharkey1982', 'leuning1995'],
  },
  vpd: {
    term: 'Vapour pressure deficit',
    definition: 'How much more water vapour the air could hold: large when it is warm and dry. It is what pulls water out of the leaves, and many plants close their stomata as it rises.',
    mode: 'plant',
    source: ['grossiord2020', 'leuning1995'],
  },
  canopyLight: {
    term: 'Canopy light',
    definition: 'Each layer of leaves passes on only part of the light it gets, so what grows underneath is shaded.',
    mode: 'plant',
    source: ['monsiSaeki1953'],
  },
  rhizolith: {
    term: 'Rhizolith',
    definition: 'A mineral crust or cast around a root: water is drawn to the root and what was dissolved in it is left behind.',
    mode: 'plant',
    source: ['klappa1980'],
  },
})
