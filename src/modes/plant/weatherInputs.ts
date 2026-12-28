/** The weather sliders: what each is called, its range and how its value reads. The weather panel and the comparison share them. */
import type { ClimateOffsets } from '../../simulation/climate'
import type { WeatherState } from '../../simulation/weather'
import { m } from '../../i18n'

export interface WeatherInput<K extends string> {
  key: K
  label: string
  min: number
  max: number
  step: number
  text: (v: number) => string
}

const signed = (x: number, digits = 0) => (x === 0 ? '±0' : `${x > 0 ? '+' : '−'}${Math.abs(x).toFixed(digits)}`)
const percent = (v: number) => `${(v * 100).toFixed(0)}%`

/** Weather set by hand. */
export const WEATHER_INPUTS: readonly WeatherInput<keyof WeatherState>[] = [
  { key: 'temperature', label: m.weather.temperature, min: -5, max: 40, step: 0.5, text: (v) => `${v.toFixed(0)}°C` },
  { key: 'light', label: m.weather.light, min: 0, max: 1, step: 0.01, text: percent },
  { key: 'humidity', label: m.weather.humidity, min: 0.1, max: 1, step: 0.01, text: percent },
  { key: 'precipitation', label: m.weather.rain, min: 0, max: 20, step: 0.5, text: (v) => `${v.toFixed(1)} mm/h` },
  { key: 'wind', label: m.weather.wind, min: 0, max: 15, step: 0.2, text: (v) => `${v.toFixed(1)} m/s` },
]

/** How far the climate is pushed. */
export const OFFSET_INPUTS: readonly WeatherInput<keyof ClimateOffsets>[] = [
  { key: 'temperature', label: m.weather.warmer, min: -10, max: 10, step: 0.5, text: (v) => `${signed(v, 1)} °C` },
  { key: 'precipitation', label: m.weather.rain, min: 0, max: 3, step: 0.1, text: (v) => `× ${v.toFixed(1)}` },
  { key: 'light', label: m.weather.light, min: 0, max: 1.5, step: 0.05, text: (v) => `× ${v.toFixed(2)}` },
  { key: 'humidity', label: m.weather.humidity, min: -0.4, max: 0.4, step: 0.02, text: (v) => `${signed(v * 100)} %` },
  { key: 'wind', label: m.weather.wind, min: 0, max: 3, step: 0.1, text: (v) => `× ${v.toFixed(1)}` },
]
