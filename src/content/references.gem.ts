/** Gem mode’s references, in the gem chunk. Built from `docs/research/sources.md`. */
import type { Reference } from './types'

export const GEM_REFERENCES = {
  burton1951: {
    authors: 'Burton, W. K., Cabrera, N. & Frank, F. C.',
    year: 1951,
    title: 'The growth of crystals and the equilibrium structure of their surfaces',
    venue: 'Philosophical Transactions of the Royal Society of London A 243, 299–358',
    doi: '10.1098/rsta.1951.0006',
  },
  wulff1901: {
    authors: 'Wulff, G.',
    year: 1901,
    title: 'Zur Frage der Geschwindigkeit des Wachsthums und der Auflösung der Krystallflächen',
    venue: 'Zeitschrift für Kristallographie 34, 449–530',
    doi: '10.1524/zkri.1901.34.1.449',
  },
  nassau2001: {
    authors: 'Nassau, K.',
    year: 2001,
    title: 'The Physics and Chemistry of Color',
    venue: '2nd ed. Wiley',
  },
  gubelin1986: {
    authors: 'Gübelin, E. J. & Koivula, J. I.',
    year: 1986,
    title: 'Photoatlas of Inclusions in Gemstones',
    venue: 'ABC Edition',
  },
} satisfies Record<string, Reference>
