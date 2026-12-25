import { describe, expect, it } from 'vitest'
import { createClimate } from '../climate'
import { createPlantSession, stepSession, type PlantSession } from '../plantSession'
import { SPECIES_IDS } from '../species'

/**
 * The golden garden: twenty years of the default bed in its default climate, from one root seed,
 * on the js soil kernel. As for the parasite's golden runs, a failure means the garden now *lives
 * differently*, not necessarily that something is wrong: decide whether that is intended and, if
 * so, re-record with `npx vitest run src/simulation/ecosystem/golden.test.ts -u` and say why in
 * the commit.
 *
 * The soil grid is coarse (1.6 m × 0.3 m cells) and the pictures are left out, or this would take
 * minutes; the rules are the same. Counts and rounded sizes only, so the last bit of a `Math.exp`
 * cannot fail the build.
 */
const YEARS = 20
const DAYS = 365 * YEARS

const settings = {
  species: 'sunflower' as const,
  soilProfile: 'loam' as const,
  weather: { temperature: 22, humidity: 0.6, light: 0.85, precipitation: 0, wind: 1.2 },
  climate: createClimate(),
  ecosystem: true,
}

const chronicle = (s: PlantSession, year: number) => {
  const { births, deaths, shed, census } = s.ecosystem!
  // the last count of August: annuals are standing
  const august = census.filter((c) => c.day % 365 < 150).at(-1)!
  const who = august.counts.map((n, i) => `${SPECIES_IDS[i]} ${n}`).join(', ')
  return `year ${year}: ${who}; ${s.plot.length} standing, ${births} born, ${deaths} died, ${shed} seeds shed`
}

describe('golden garden', () => {
  it(
    'twenty years from one seed',
    { timeout: 300_000 },
    () => {
      let s: PlantSession = createPlantSession(settings, { nx: 8, nz: 8, nk: 8 })
      const story: string[] = []
      for (let i = 1; i <= DAYS * 48; i++) {
        s = stepSession(s, 1 / 48, { portraits: false })
        if (i % (2 * 365 * 48) === 0) story.push(chronicle(s, i / (365 * 48)))
      }
      expect(s.steps).toBe(DAYS * 48)
      expect(story).toMatchSnapshot()
      expect(s.plot.map((p) => `${p.id} ${p.species}, child ${p.eco!.generation} of ${p.eco!.parent ?? 'the first bed'}, ${p.height.toFixed(2)} m`)).toMatchSnapshot()
      // whatever the recorded story, a garden twenty years on is still one: alive, mixed, and not the one planted
      expect(new Set(s.plot.map((p) => p.species)).size).toBeGreaterThanOrEqual(3)
      expect(s.plot.some((p) => p.eco!.generation >= 3)).toBe(true)
    },
  )
})
