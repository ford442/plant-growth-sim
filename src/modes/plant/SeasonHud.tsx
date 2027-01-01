import { useEffect, useState } from 'react'
import { CLIMATE_PRESETS, MONTH_STARTS, calendarDate, seasonName, type ClimatePresetId } from '../../simulation/climate'
import type { PhenologyState } from '../../simulation/phenology'
import { nextPhenologyEvent } from '../../simulation/phenologyForecast'
import { focusPhenotype } from '../../simulation/plot'
import { DAYS_PER_YEAR, dayLength, dayOfYear } from '../../simulation/solar'
import type { SpeciesId } from '../../simulation/species'
import { today } from '../../stores/dayWeather'
import { useSimStore } from '../../stores/simStore'
import { STAGE_ICON, STAGE_LABEL, forecastText } from './phenologyText'
import { m } from '../../i18n'

const SAMPLE_MS = 250

interface Reading {
  preset: ClimatePresetId
  day: number
  date: string
  year: number
  season: string
  photoperiod: number
  tMin: number
  tMax: number
  rain: number
  species: SpeciesId
  phenology: PhenologyState
  next: string
}

function read(): Reading | null {
  const s = useSimStore.getState()
  const { climate, species, phenology } = s
  if (climate.manual) return null
  const d = today(climate)
  return {
    preset: climate.preset,
    day: dayOfYear(climate.day),
    date: calendarDate(climate.day),
    year: Math.floor(climate.day / DAYS_PER_YEAR) + 1,
    season: seasonName(climate, climate.day),
    photoperiod: d.photoperiod,
    tMin: d.tMin,
    tMax: d.tMax,
    rain: d.rain,
    species,
    phenology,
    next: forecastText(nextPhenologyEvent(focusPhenotype(s).physiology.phenology, phenology, climate), phenology),
  }
}

/**
 * The date, the season, the day's length and what the focused plant does next. Nothing under
 * manual weather. `compact` is one line, for a view whose subject fills the frame.
 */
export function SeasonHud({ compact = false }: { compact?: boolean }) {
  const [r, setReading] = useState(read)
  useEffect(() => {
    // a few readings a second: the store moves every tick and the forecast runs a year ahead
    let seen = ''
    const id = setInterval(() => {
      const { climate, species, phenology, focusId } = useSimStore.getState()
      const key = [climate.manual, climate.preset, climate.offsets.temperature, climate.offsets.precipitation, Math.floor(climate.day), species, focusId, phenology.stage].join()
      if (key === seen) return
      seen = key
      setReading(read())
    }, SAMPLE_MS)
    return () => clearInterval(id)
  }, [])
  if (!r) return null

  if (compact) {
    return (
      <div className="season-hud compact">
        <b>{r.date}</b> {r.season}, {m.season.year(r.year)} · {STAGE_ICON[r.phenology.stage]} {STAGE_LABEL[r.phenology.stage]}
      </div>
    )
  }
  return (
    <div className="season-hud">
      <SeasonDial preset={r.preset} day={r.day} date={r.date} />
      <div className="season-text">
        <b>
          {r.season} <span className="muted">{m.season.year(r.year)}</span>
        </b>
        <span>{m.season.daylight(r.photoperiod.toFixed(1))}</span>
        <span>
          {m.weather.range(r.tMin.toFixed(0), r.tMax.toFixed(0))}
          {r.rain >= 0.5 ? m.season.rainToday(r.rain.toFixed(0)) : ''}
        </span>
        <span className="season-next">
          {STAGE_ICON[r.phenology.stage]} {STAGE_LABEL[r.phenology.stage]}
          <br />
          {r.next}
        </span>
      </div>
    </div>
  )
}

const SIZE = 92
const C = SIZE / 2
const angle = (day: number) => (day / DAYS_PER_YEAR) * 2 * Math.PI - Math.PI / 2
const at = (day: number, r: number): [number, number] => [C + r * Math.cos(angle(day)), C + r * Math.sin(angle(day))]
/** Winter blue, spring green, summer gold, autumn rust: the middle of each season, mixed between. */
const MONTH_COLOR = ['#5d86ad', '#6590a3', '#5f9c7a', '#64ae5c', '#83b84e', '#b9b740', '#d8b23c', '#d9a23c', '#cf8038', '#bb6438', '#8d6c68', '#63789b']

/** A year as a ring: January at the top. The band inside is the length of the day through the year. */
function SeasonDial({ preset, day, date }: { preset: ClimatePresetId; day: number; date: string }) {
  const { latitude } = CLIMATE_PRESETS[preset]
  const [x, y] = at(day, 39)
  const daylight = Array.from({ length: 37 }, (_, i) => {
    const d = (i * DAYS_PER_YEAR) / 36
    return at(d, 22 + (12 * (dayLength(d, latitude) - 6)) / 12).map((v) => v.toFixed(1)).join(',')
  })
  return (
    <svg className="season-dial" width={SIZE} height={SIZE} viewBox={`0 0 ${SIZE} ${SIZE}`} role="img" aria-label={m.season.dial(date)}>
      <polygon points={daylight.join(' ')} fill="#f5d76e" opacity={0.16} />
      {MONTH_STARTS.map((start, month) => {
        const end = month === 11 ? DAYS_PER_YEAR : MONTH_STARTS[month + 1]
        const [x0, y0] = at(start + 1.5, 39)
        const [x1, y1] = at(end - 1.5, 39)
        const past = day >= start
        return <path key={month} d={`M${x0} ${y0}A39 39 0 0 1 ${x1} ${y1}`} stroke={MONTH_COLOR[month]} strokeWidth={6} fill="none" opacity={past ? 1 : 0.45} />
      })}
      <circle cx={x} cy={y} r={5.5} fill="#f4fbe8" stroke="#0a140c" strokeWidth={2} />
      <text x={C} y={C + 1} textAnchor="middle" className="season-dial-day">
        {date.split(' ')[0]}
      </text>
      <text x={C} y={C + 13} textAnchor="middle" className="season-dial-month">
        {date.split(' ')[1]}
      </text>
    </svg>
  )
}
