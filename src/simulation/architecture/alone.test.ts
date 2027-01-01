import { expect, it } from 'vitest'
import { createClimate } from '../climate'
import { createMember, SPECIES_ECOLOGY } from '../ecosystem/member'
import { createIndividual } from '../individual'
import { applyPlantEvent, createPlantSession, stepSession, type PlantSession } from '../plantSession'

/**
 * A plant's form reaches its growth through one thing only: the shade on its neighbours. These are
 * the numbers of a sunflower alone in the garden from before it had a form of its own (issue #102),
 * so a change here means that growth has begun to read the shape, which it must not.
 */
const BEFORE: Record<number, [height: number, biomass: number, waterStatus: number, lsystemProgress: number]> = {
  20: [0.1855956388746303, 0.3029045997590828, 0.9999999996908272, 2.84543583232951],
  45: [0.3035469707047406, 0.7869122833676773, 0.9999999999999973, 4.862134514031987],
  60: [0.43843375279061325, 1.170245952054898, 0.9999999999999973, 6.459358133562077],
  90: [0.9143044499902512, 2.0571092722376685, 0.9999999999999973, 7],
}

it('a sunflower with no neighbours grows as it did before it had a form', { timeout: 60_000 }, () => {
  const weather = { temperature: 20, humidity: 0.6, light: 0.85, precipitation: 0.1, wind: 1.2 }
  const garden = createPlantSession({ species: 'sunflower', soilProfile: 'loam', weather, climate: createClimate(), ecosystem: true }, { nx: 8, nz: 8, nk: 8 })
  const alone = { ...createIndividual({ id: 'p0', species: 'sunflower', seed: 1000, x: 0, z: 0 }, 'loam'), eco: createMember(SPECIES_ECOLOGY.sunflower, 1000, {}) }
  let s: PlantSession = applyPlantEvent({ ...garden, plot: [alone], focusId: 'nobody' }, { kind: 'focus', id: 'p0' })
  for (let day = 1; day <= 90; day++) {
    for (let i = 0; i < 48; i++) s = stepSession(s, 1 / 48, { portraits: false })
    const was = BEFORE[day]
    if (!was) continue
    expect(s.plot).toHaveLength(1)
    expect(s.plot[0].eco!.lightMean).toBe(1)
    ;[s.height, s.biomass, s.waterStatus, s.lsystemProgress].forEach((v, k) => expect(v, `day ${day}, number ${k}`).toBeCloseTo(was[k], 9))
  }
})
