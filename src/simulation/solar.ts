/**
 * Where the sun is (pure). Spencer's (1971) Fourier fits for the declination and the equation
 * of time, then spherical trigonometry: within a few hundredths of a degree of the NOAA solar
 * calculator's geometric position on the day it is asked for (`solar.test.ts` pins < 1°, which
 * also covers the quarter-day drift of the leap-year cycle that a 365-day year leaves out).
 *
 * A **day** here is a float: 0 is 1 January, 00:00, and the fraction is the *local mean solar
 * time* (UTC + longitude / 15), so there is no longitude and no time zone. Refraction is left
 * out of the position and allowed for in {@link dayLength} (sunrise at −0.833°), as NOAA does.
 */

export const DAYS_PER_YEAR = 365
const RAD = Math.PI / 180
/** Elevation of the sun's centre at sunrise and sunset, degrees: refraction plus its half-width. */
const SUNRISE_ELEVATION = -0.833

/** Day of the year, [0, 365), whole part = days since 1 January. */
export function dayOfYear(day: number): number {
  return ((day % DAYS_PER_YEAR) + DAYS_PER_YEAR) % DAYS_PER_YEAR
}

/** Hour of the day, [0, 24), local mean solar time. */
export const hourOfDay = (day: number) => (((day % 1) + 1) % 1) * 24

/** Year angle for Spencer's series, radians (counted from noon on 1 January). */
const yearAngle = (day: number) => (2 * Math.PI * (dayOfYear(day) - 0.5)) / DAYS_PER_YEAR

/** Declination of the sun, radians: −23.4° at the December solstice, +23.4° at the June one. */
export function solarDeclination(day: number): number {
  const g = yearAngle(day)
  return (
    0.006918 -
    0.399912 * Math.cos(g) +
    0.070257 * Math.sin(g) -
    0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) -
    0.002697 * Math.cos(3 * g) +
    0.00148 * Math.sin(3 * g)
  )
}

/** Sundial minus clock, minutes (−14 in February, +16 in early November). */
export function equationOfTime(day: number): number {
  const g = yearAngle(day)
  return (
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g))
  )
}

export interface SunPosition {
  /** Angle above the horizon, radians (negative at night). */
  elevation: number
  /** Clockwise from north, radians, [0, 2π): east is π/2, south π. */
  azimuth: number
}

export function solarPosition(day: number, latitude: number): SunPosition {
  const phi = latitude * RAD
  const dec = solarDeclination(day)
  const hourAngle = ((hourOfDay(day) * 60 + equationOfTime(day)) / 4 - 180) * RAD
  const sinEl = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(hourAngle)
  // components towards east and north of the unit vector to the sun
  const east = -Math.cos(dec) * Math.sin(hourAngle)
  const north = Math.cos(phi) * Math.sin(dec) - Math.sin(phi) * Math.cos(dec) * Math.cos(hourAngle)
  const azimuth = Math.atan2(east, north)
  return { elevation: Math.asin(Math.max(-1, Math.min(1, sinEl))), azimuth: azimuth < 0 ? azimuth + 2 * Math.PI : azimuth }
}

/** Photoperiod, hours from sunrise to sunset (0 in polar night, 24 under a midnight sun). */
export function dayLength(day: number, latitude: number): number {
  const phi = latitude * RAD
  const dec = solarDeclination(Math.floor(day) + 0.5)
  const cosH = (Math.sin(SUNRISE_ELEVATION * RAD) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec))
  return (Math.acos(Math.max(-1, Math.min(1, cosH))) * 24) / Math.PI
}

/** Unit vector to the sun in the scene's axes: +X east, +Y up, +Z south. */
export function sunVector({ elevation, azimuth }: SunPosition): [number, number, number] {
  const c = Math.cos(elevation)
  return [c * Math.sin(azimuth), Math.sin(elevation), -c * Math.cos(azimuth)]
}
