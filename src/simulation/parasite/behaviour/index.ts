/**
 * The behavioural layer's public face (research §11A). The arena, the rodents
 * and cats on it, the cat-odour field, and the one function that turns a cyst
 * load into an aversion multiplier.
 *
 * `systems/behaviour.ts` is what steps all of it; nothing here touches a store
 * or Three.js, and the views derive every position they draw from this state.
 */
export * from './arena'
export * from './felid'
export * from './manipulation'
export * from './noise'
export * from './rodent'
export * from './state'
