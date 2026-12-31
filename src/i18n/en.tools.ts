import type { SowProblem } from '../simulation/ecosystem/gardening'
import type { ToolId } from '../stores/toolStore'

/** The garden tools and the lesson that uses them (their own chunk, `modes/plant/tools`). */
export const toolsEn = {
  palette: 'Garden tools',
  tool: {
    look: { name: 'Look', title: 'Look: point at a plant to see how it is, pick it to follow it' },
    plant: { name: 'Plant', title: 'Plant: sow a seed where you point' },
    water: { name: 'Water', title: 'Water: hold to wet the ground where you point' },
    fell: { name: 'Fell', title: 'Fell: take out the plant you point at' },
  } satisfies Record<ToolId, { name: string; title: string }>,
  undo: 'Undo',
  undoTitle: {
    none: 'Nothing to undo',
    sow: (day: number) => `Undo the sowing: back to day ${day}, with everything since`,
    water: (day: number) => `Undo the watering: back to day ${day}, with everything since`,
    remove: (day: number) => `Undo the felling: back to day ${day}, with everything since`,
  },
  toDay: (day: number) => `to day ${day}`,
  sows: 'What to sow',
  hint: {
    plant: 'Pick a spot on the ground.',
    water: 'Hold on the ground to pour.',
    fell: 'Pick a plant to take it out.',
  },
  apart: 'These plants never meet. To sow, water or fell, let them share their soil and light.',
  share: 'Share soil and light',
  problem: {
    outside: 'Outside the bed',
    close: 'Too close to a stem',
    full: 'The bed is full',
  } satisfies Record<SowProblem, string>,
  reach: (roots: string, crown: string) => `Grown: roots ${roots} m, crown ${crown} m from the stem`,
  noRoom: 'There is no room left to sow.',
  lastOne: 'The last plant stays.',
  sowed: (species: string) => `Sowed: ${species}.`,
  watered: 'Watered.',
  felled: (species: string) => `Felled: ${species}.`,
  following: (species: string) => `Following: ${species}.`,
  undone: (day: number) => `Back to day ${day}.`,
  card: {
    age: (days: string, height: string) => `${days} d · ${height} m`,
    limit: (factor: string) => `Held back by: ${factor}`,
    free: 'Nothing holds it back',
    dead: 'Dead',
    fell: (species: string) => `Fell this ${species}?`,
  },
  bed: {
    label: (species: string) => `By hand, at the ${species}`,
    sow: 'Sow beside it',
    water: 'Water it',
    fell: 'Fell it',
    fellTitle: 'Take this plant out: its neighbours get its light and water',
  },
  lesson: {
    dry: 'It has not rained, and the air is hot and dry. All six plants drink from one block of soil. Wait until the sunflower no longer gets the water it needs.',
    water: 'Help it out. Take 💧 Water and hold on the ground at its foot, or press “Water it” under the bed list. The water fills the topsoil and sinks from there to the roots.',
    sow: 'Now give it a neighbour. Take 🌱 Plant and pick a spot: the inner ring is how far the crown will reach, the outer one the roots. It turns red where a stem is too close.',
    fell: 'Every neighbour drinks from the same ground. Take 🪓 Fell and pick one, or use “Fell it” in the bed list.',
    undo: 'Changed your mind? ↶ Undo goes back to just before the last thing you did by hand, and the days since then are gone too. Bring the plant you felled back.',
    end: 'Whatever you sow, water and fell is written down with its moment. A share link carries that list, and grows the same garden again on another screen.',
  },
}
