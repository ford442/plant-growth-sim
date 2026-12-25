import { describe, expect, it } from 'vitest'
import { dayLength, hourOfDay, solarPosition, sunVector } from './solar'

const RAD = Math.PI / 180

/**
 * The NOAA solar calculator's algorithm (gml.noaa.gov/grad/solcalc, after Meeus), written out
 * as the reference: Julian centuries, not the day-of-year series the app uses. UTC, longitude 0.
 */
function noaa(utc: Date, latitude: number) {
  const jd = utc.getTime() / 86_400_000 + 2440587.5
  const t = (jd - 2451545) / 36525
  const l0 = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360
  const m = 357.52911 + t * (35999.05029 - 0.0001537 * t)
  const e = 0.016708634 - t * (0.000042037 + 0.0000001267 * t)
  const c =
    Math.sin(m * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t)) +
    Math.sin(2 * m * RAD) * (0.019993 - 0.000101 * t) +
    Math.sin(3 * m * RAD) * 0.000289
  const omega = 125.04 - 1934.136 * t
  const lambda = l0 + c - 0.00569 - 0.00478 * Math.sin(omega * RAD)
  const eps = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * RAD)
  const dec = Math.asin(Math.sin(eps * RAD) * Math.sin(lambda * RAD))
  const y = Math.tan((eps / 2) * RAD) ** 2
  const eot =
    (4 / RAD) *
    (y * Math.sin(2 * l0 * RAD) -
      2 * e * Math.sin(m * RAD) +
      4 * e * y * Math.sin(m * RAD) * Math.cos(2 * l0 * RAD) -
      0.5 * y * y * Math.sin(4 * l0 * RAD) -
      1.25 * e * e * Math.sin(2 * m * RAD))
  const minutes = utc.getUTCHours() * 60 + utc.getUTCMinutes()
  const turn = (minutes + eot + 1440) % 1440 // the true solar time wraps at midnight
  const ha = (turn / 4 - 180) * RAD
  const phi = latitude * RAD
  const zenith = Math.acos(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha))
  const a = Math.acos((Math.sin(phi) * Math.cos(zenith) - Math.sin(dec)) / (Math.cos(phi) * Math.sin(zenith))) / RAD
  return { elevation: Math.PI / 2 - zenith, azimuth: (ha > 0 ? (a + 180) % 360 : (540 - a) % 360) * RAD }
}

const dayOf = (utc: Date) => (utc.getTime() - Date.UTC(utc.getUTCFullYear(), 0, 1)) / 86_400_000

/** Angle on the sky between two positions, degrees. */
function separation(a: { elevation: number; azimuth: number }, b: { elevation: number; azimuth: number }) {
  const u = sunVector(a)
  const v = sunVector(b)
  return Math.acos(Math.min(1, u[0] * v[0] + u[1] * v[1] + u[2] * v[2])) / RAD
}

describe('solarPosition', () => {
  const cases: [string, number][] = [
    ['2023-06-21T09:00:00Z', 49],
    ['2023-03-20T15:00:00Z', 5],
    ['2023-11-05T10:00:00Z', 37],
    ['2024-02-11T14:30:00Z', 45], // a leap year
    ['2026-09-23T06:15:00Z', -34],
  ]
  it.each(cases)('is within 1° of the NOAA algorithm at %s, %d° N', (iso, latitude) => {
    const utc = new Date(iso)
    expect(separation(solarPosition(dayOf(utc), latitude), noaa(utc, latitude))).toBeLessThan(1)
  })

  // looked up independently (Wolfram|Alpha, apparent altitude), so the reference above is checked too
  it.each([
    ['2023-06-21T09:00:00Z', 49, 46.268, 108.992],
    ['2023-03-20T15:00:00Z', 5, 46.625, 264.532],
    ['2023-11-05T10:00:00Z', 37, 31.966, 150.293],
    ['2023-01-15T16:00:00Z', -34, 37.947, 268.602],
  ])('agrees with published positions at %s, %d° N', (iso, latitude, altitude, azimuth) => {
    const utc = new Date(iso)
    const published = { elevation: altitude * RAD, azimuth: azimuth * RAD }
    expect(separation(noaa(utc, latitude), published)).toBeLessThan(0.05)
    expect(separation(solarPosition(dayOf(utc), latitude), published)).toBeLessThan(1)
  })

  it('stays within 1° through the whole year and every hour', () => {
    let worst = 0
    for (let d = 0; d < 365; d += 5) {
      for (let h = 0; h < 24; h += 3) {
        const utc = new Date(Date.UTC(2023, 0, 1) + (d * 24 + h) * 3_600_000 + 60_000)
        for (const lat of [-34, 5, 37, 49]) worst = Math.max(worst, separation(solarPosition(dayOf(utc), lat), noaa(utc, lat)))
      }
    }
    expect(worst).toBeLessThan(1)
  })
})

describe('the scene and the day', () => {
  it('puts sunrise in the east, noon in the south (of a northern place), sunset in the west', () => {
    const at = (hour: number) => sunVector(solarPosition(79 + hour / 24, 49))
    expect(at(7)[0]).toBeGreaterThan(0.9)
    expect(at(12)[2]).toBeGreaterThan(0.6)
    expect(at(12)[1]).toBeGreaterThan(0.6)
    expect(at(17)[0]).toBeLessThan(-0.9)
    expect(at(0)[1]).toBeLessThan(0)
  })

  it('gives long summer days up north, twelve hours at the equinox and near the equator', () => {
    expect(dayLength(172, 49)).toBeCloseTo(16.2, 0)
    expect(dayLength(355, 49)).toBeCloseTo(8.2, 0)
    expect(dayLength(80, 49)).toBeCloseTo(12.2, 0)
    for (let d = 0; d < 365; d += 30) expect(Math.abs(dayLength(d, 5) - 12)).toBeLessThan(0.6)
    expect(dayLength(172, 80)).toBe(24)
    expect(dayLength(355, 80)).toBe(0)
  })

  it('reads the hour of any day', () => {
    expect(hourOfDay(400.25)).toBeCloseTo(6, 9)
  })
})
