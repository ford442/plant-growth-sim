import { useEffect, useState } from 'react'
import { CLIMATE_PRESETS, CLIMATE_PRESET_IDS, NO_OFFSETS, type ClimateOffsets } from '../simulation/climate'
import { GLOSSARY } from '../content/glossary'
import { today } from '../stores/dayWeather'
import { useSimStore } from '../stores/simStore'
import { useTimeStore } from '../stores/timeStore'
import { leafReading } from './leaf/reading'
import { Term } from './learn/Term'
import { m } from '../i18n'

/**
 * The weather. With a climate running: which one, what it is doing today, and how far to push it.
 * With "Manual weather" on: the five sliders, straight onto the plants, and no seasons.
 */
export function WeatherPanel() {
  const manual = useSimStore((s) => s.climate.manual)
  const setClimate = useSimStore((s) => s.setClimate)

  return (
    <div className="panel weather-panel">
      <h3>{m.weather.heading}</h3>
      <label className="toggle weather-mode" data-lesson="manual" title={m.weather.manualTitle}>
        <input type="checkbox" checked={manual} onChange={(e) => setClimate({ manual: e.target.checked })} />
        {m.weather.manual} <span className="muted">{manual ? m.weather.manualOn : m.weather.manualOff}</span>
      </label>
      {manual ? <ManualWeather /> : <Climate />}
      <PlantStatus />
    </div>
  )
}

interface SliderProps {
  /** What a lesson calls this control. */
  anchor?: string
  label: string
  value: number
  min: number
  max: number
  step: number
  text: string
  onChange: (v: number) => void
}

function Slider({ anchor, label, value, min, max, step, text, onChange }: SliderProps) {
  return (
    <div className="control" data-lesson={anchor}>
      <label>
        {label}
        <span className="val">{text}</span>
      </label>
      <input type="range" aria-label={label} min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </div>
  )
}

function ManualWeather() {
  const weather = useSimStore((s) => s.weather)
  const setWeather = useSimStore((s) => s.setWeather)
  return (
    <>
      <Slider anchor="temperature" label={m.weather.temperature} min={-5} max={40} step={0.5} value={weather.temperature} text={`${weather.temperature.toFixed(0)}°C`} onChange={(temperature) => setWeather({ temperature })} />
      <Slider anchor="light" label={m.weather.light} min={0} max={1} step={0.01} value={weather.light} text={`${(weather.light * 100).toFixed(0)}%`} onChange={(light) => setWeather({ light })} />
      <Slider anchor="humidity" label={m.weather.humidity} min={0.1} max={1} step={0.01} value={weather.humidity} text={`${(weather.humidity * 100).toFixed(0)}%`} onChange={(humidity) => setWeather({ humidity })} />
      <Slider anchor="rain" label={m.weather.rain} min={0} max={20} step={0.5} value={weather.precipitation} text={`${weather.precipitation.toFixed(1)} mm/h`} onChange={(precipitation) => setWeather({ precipitation })} />
      <Slider anchor="wind" label={m.weather.wind} min={0} max={15} step={0.2} value={weather.wind} text={`${weather.wind.toFixed(1)} m/s`} onChange={(wind) => setWeather({ wind })} />
    </>
  )
}

const signed = (x: number, digits = 0) => (x === 0 ? '±0' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}`)

function Climate() {
  const preset = useSimStore((s) => s.climate.preset)
  const offsets = useSimStore((s) => s.climate.offsets)
  const setClimate = useSimStore((s) => s.setClimate)
  const push = (o: Partial<ClimateOffsets>) => setClimate({ offsets: { ...offsets, ...o } })
  const pushed = (Object.keys(NO_OFFSETS) as (keyof ClimateOffsets)[]).some((k) => offsets[k] !== NO_OFFSETS[k])

  return (
    <>
      <div className="soil-chips climate-presets">
        {CLIMATE_PRESET_IDS.map((id) => (
          <button key={id} className={`soil-chip small ${id === preset ? 'active' : ''}`} title={CLIMATE_PRESETS[id].note} onClick={() => setClimate({ preset: id })}>
            {CLIMATE_PRESETS[id].name}
          </button>
        ))}
      </div>
      <p className="climate-note">{CLIMATE_PRESETS[preset].note}</p>
      <Today />
      <div className="climate-push">
        <span className="stat-label">{m.weather.push}</span>
        <button className="soil-chip small" disabled={!pushed} onClick={() => setClimate({ offsets: NO_OFFSETS })}>
          {m.weather.asItIs}
        </button>
      </div>
      <Slider label={m.weather.warmer} min={-10} max={10} step={0.5} value={offsets.temperature} text={`${signed(offsets.temperature, 1)} °C`} onChange={(temperature) => push({ temperature })} />
      <Slider label={m.weather.rain} min={0} max={3} step={0.1} value={offsets.precipitation} text={`× ${offsets.precipitation.toFixed(1)}`} onChange={(precipitation) => push({ precipitation })} />
      <Slider label={m.weather.light} min={0} max={1.5} step={0.05} value={offsets.light} text={`× ${offsets.light.toFixed(2)}`} onChange={(light) => push({ light })} />
      <Slider label={m.weather.humidity} min={-0.4} max={0.4} step={0.02} value={offsets.humidity} text={`${signed(offsets.humidity * 100)} %`} onChange={(humidity) => push({ humidity })} />
      <Slider label={m.weather.wind} min={0} max={3} step={0.1} value={offsets.wind} text={`× ${offsets.wind.toFixed(1)}`} onChange={(wind) => push({ wind })} />
    </>
  )
}

/** Today's weather, summed up: at time-lapse speed the hours are too quick to read. */
function Today() {
  const [d, setDay] = useState(() => today(useSimStore.getState().climate))
  useEffect(() => {
    // `today` hands the same object back all day, so this re-renders once a day
    const id = setInterval(() => setDay(today(useSimStore.getState().climate)), 200)
    return () => clearInterval(id)
  }, [])
  return (
    <div className="tissue-kv climate-today">
      <span>{m.weather.today}</span>
      <b>
        {m.weather.range(d.tMin.toFixed(0), d.tMax.toFixed(0))}
      </b>
      <span>{m.weather.noonLight}</span>
      <b>{(d.noon.light * 100).toFixed(0)}%</b>
      <span>{m.weather.rain}</span>
      <b>{d.rain < 0.05 ? m.weather.dry : `${d.rain.toFixed(1)} mm`}</b>
      <span>{m.weather.humidityWind}</span>
      <b>
        {(d.noon.humidity * 100).toFixed(0)}%, {d.noon.wind.toFixed(1)} m/s
      </b>
    </div>
  )
}

function PlantStatus() {
  // rounded so the panel re-renders when a figure changes, not every tick
  const waterStatus = useSimStore((s) => Math.round(s.waterStatus * 100) / 100)
  const nutrientStatus = useSimStore((s) => Math.round(s.nutrientStatus * 100) / 100)
  const speed = useTimeStore((s) => s.speed)
  const stomata = useSimStore((s) => Math.round(leafReading(s, speed).stomata * 100))
  return (
    <div className="status-bar">
      <div className="status-label">{m.weather.waterStatus}</div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${waterStatus * 100}%`, background: waterStatus > 0.6 ? '#4ade80' : waterStatus > 0.3 ? '#fbbf24' : '#f87171' }} />
      </div>
      <div className="status-val">{(waterStatus * 100).toFixed(0)}%</div>
      <div className="status-label">
        <Term term={GLOSSARY.stomata}>{m.weather.stomata}</Term> <span className="muted">{m.weather.stomataOpen}</span>
      </div>
      <div className="bar-track" data-lesson="stomata">
        <div className="bar-fill" style={{ width: `${stomata}%`, background: '#7fd07a' }} />
      </div>
      <div className="status-val">{stomata}%</div>
      <div className="status-label">
        {m.weather.calcium} <span className="muted">{m.weather.fromSoil}</span>
      </div>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${nutrientStatus * 100}%`, background: nutrientStatus > 0.8 ? '#4ade80' : nutrientStatus > 0.5 ? '#fbbf24' : '#f87171' }} />
      </div>
      <div className="status-val">{(nutrientStatus * 100).toFixed(0)}%</div>
    </div>
  )
}
