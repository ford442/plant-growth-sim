import { useEffect, useState } from 'react'
import { CLIMATE_PRESETS, CLIMATE_PRESET_IDS, NO_OFFSETS, type ClimateOffsets } from '../../simulation/climate'
import { GLOSSARY } from '../../content/glossary'
import { today } from '../../stores/dayWeather'
import { useSimStore } from '../../stores/simStore'
import { useTimeStore } from '../../stores/timeStore'
import { leafReading } from './leaf/reading'
import { Term } from '../../components/learn/Term'
import { OFFSET_INPUTS, WEATHER_INPUTS } from './weatherInputs'
import { m } from '../../i18n'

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
  return WEATHER_INPUTS.map(({ key, text, ...slider }) => (
    <Slider key={key} anchor={key === 'precipitation' ? 'rain' : key} {...slider} value={weather[key]} text={text(weather[key])} onChange={(v) => setWeather({ [key]: v })} />
  ))
}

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
      {OFFSET_INPUTS.map(({ key, text, ...slider }) => (
        <Slider key={key} {...slider} value={offsets[key]} text={text(offsets[key])} onChange={(v) => push({ [key]: v })} />
      ))}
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
