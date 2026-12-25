/** Soil profiles — the "geology" of plant mode. */

export type SoilProfileId = 'loam' | 'volcanic' | 'limestone'
export type SoilMineral = 'silica' | 'calcite'

export interface SoilProfileDef {
  id: SoilProfileId
  name: string
  parent: string // parent material
  blurb: string // what to try
  porosity: number // pore fraction of the bulk soil
  fieldCapacity: number // relative saturation held against gravity
  conductivity: number // 1/day: drainage rate of water above field capacity
  /** Weatherable fraction in the topsoil (ash fall, limestone gravel). */
  surfaceParent: number
  /** Depth (m) where the weathering parent rock / saprolite begins. */
  parentTop: number
  silicaWeathering: number // dissolution rate constant, 1/day at 20 °C
  calciteWeathering: number
  silica0: number // initial pore-water concentration (relative to c_eq at 20 °C)
  calcium0: number
  /** Exchangeable Ca on clay + humus, in multiples of the solution store. */
  exchange: number
}

export const SOIL_PROFILES: Record<SoilProfileId, SoilProfileDef> = {
  loam: {
    id: 'loam',
    name: 'Meadow loam',
    parent: 'Weathered granite',
    blurb:
      'A deep, fertile loam over slowly weathering granite. Plenty of buffered calcium; minerals stay dissolved, so nodules are rare. The control case.',
    porosity: 0.45,
    fieldCapacity: 0.55,
    conductivity: 1.2,
    surfaceParent: 0.15,
    parentTop: 1.6,
    silicaWeathering: 0.04,
    calciteWeathering: 0.08,
    silica0: 0.5,
    calcium0: 0.6,
    exchange: 14,
  },
  volcanic: {
    id: 'volcanic',
    name: 'Volcanic ash',
    parent: 'Rhyolitic ash + glass',
    blurb:
      'Fresh glassy ash weathers fast and floods the pore water with silica. Let the plant dry the root zone between rains: silica precipitates around the roots as chert nodules and root-channel geodes, and cement builds a silcrete. Calcium is scarce, so heavy rain leaches it away.',
    porosity: 0.55,
    fieldCapacity: 0.6,
    conductivity: 2.4,
    surfaceParent: 0.85,
    parentTop: 0.6,
    silicaWeathering: 1.1,
    calciteWeathering: 0.05,
    silica0: 0.9,
    calcium0: 0.25,
    exchange: 4,
  },
  limestone: {
    id: 'limestone',
    name: 'Limestone rendzina',
    parent: 'Karst limestone',
    blurb:
      'Thin soil over limestone. Root CO₂ dissolves calcite in wet spells; when the plant dries the soil, it re-precipitates on the roots as rhizoliths and, cycle by cycle, as a calcrete hardpan that stops the taproot. Warm, dry weather speeds it up.',
    porosity: 0.42,
    fieldCapacity: 0.5,
    conductivity: 2.0,
    surfaceParent: 0.5,
    parentTop: 0.9,
    silicaWeathering: 0.015,
    calciteWeathering: 0.9,
    silica0: 0.3,
    calcium0: 0.95,
    exchange: 6,
  },
}

export const SOIL_PROFILE_IDS = Object.keys(SOIL_PROFILES) as SoilProfileId[]
