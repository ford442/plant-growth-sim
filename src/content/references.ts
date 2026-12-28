/** Plant mode’s references (first load). Built from `docs/research/sources.md`. */
import type { Reference } from './types'

export const PLANT_REFERENCES = {
  liebig1840: {
    authors: 'Liebig, J. von',
    year: 1840,
    title: 'Die organische Chemie in ihrer Anwendung auf Agricultur und Physiologie',
    venue: 'Braunschweig: Vieweg',
  },
  yanHunt1999: {
    authors: 'Yan, W. & Hunt, L. A.',
    year: 1999,
    title: 'An equation for modelling the temperature response of plants using only the cardinal temperatures',
    venue: 'Annals of Botany 84, 607–614',
    doi: '10.1006/anbo.1999.0955',
  },
  lindenmayer1968: {
    authors: 'Lindenmayer, A.',
    year: 1968,
    title: 'Mathematical models for cellular interactions in development I',
    venue: 'Journal of Theoretical Biology 18, 280–299',
    doi: '10.1016/0022-5193(68)90079-9',
  },
  prusinkiewicz1990: {
    authors: 'Prusinkiewicz, P. & Lindenmayer, A.',
    year: 1990,
    title: 'The Algorithmic Beauty of Plants',
    venue: 'Springer',
    doi: '10.1007/978-1-4613-8476-2',
  },
  shinozaki1964: {
    authors: 'Shinozaki, K., Yoda, K., Hozumi, K. & Kira, T.',
    year: 1964,
    title: 'A quantitative analysis of plant form: the pipe model theory',
    venue: 'Japanese Journal of Ecology 14, 97',
    doi: '10.18960/seitai.14.3_97',
  },
  monsiSaeki1953: {
    authors: 'Monsi, M. & Saeki, T.',
    year: 1953,
    title: 'On the factor light in plant communities and its importance for matter production',
    venue: 'Annals of Botany 95, 549–567',
    doi: '10.1093/aob/mci052',
  },
  larson1994: {
    authors: 'Larson, P. R.',
    year: 1994,
    title: 'The Vascular Cambium: Development and Structure',
    venue: 'Springer',
    doi: '10.1007/978-3-642-78466-8',
  },
  dixonJoly1895: {
    authors: 'Dixon, H. H. & Joly, J.',
    year: 1895,
    title: 'On the ascent of sap',
    venue: 'Philosophical Transactions of the Royal Society of London B 186, 563–576',
    doi: '10.1098/rstb.1895.0012',
  },
  farquharSharkey1982: {
    authors: 'Farquhar, G. D. & Sharkey, T. D.',
    year: 1982,
    title: 'Stomatal conductance and photosynthesis',
    venue: 'Annual Review of Plant Physiology 33, 317–345',
    doi: '10.1146/annurev.pp.33.060182.001533',
  },
  leuning1995: {
    authors: 'Leuning, R.',
    year: 1995,
    title: 'A critical appraisal of a combined stomatal-photosynthesis model for C3 plants',
    venue: 'Plant, Cell & Environment 18, 339–355',
    doi: '10.1111/j.1365-3040.1995.tb00370.x',
  },
  grossiord2020: {
    authors: 'Grossiord, C. et al.',
    year: 2020,
    title: 'Plant responses to rising vapor pressure deficit',
    venue: 'New Phytologist 226, 1550–1566',
    doi: '10.1111/nph.16485',
  },
  klappa1980: {
    authors: 'Klappa, C. F.',
    year: 1980,
    title: 'Rhizoliths in terrestrial carbonates: classification, recognition, genesis and significance',
    venue: 'Sedimentology 27, 613–629',
    doi: '10.1111/j.1365-3091.1980.tb01651.x',
  },
} satisfies Record<string, Reference>
