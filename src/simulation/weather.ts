/** The weather as the plants read it: set by the sliders, or written each step by the climate (`climate.ts`). */
export interface WeatherState {
  temperature: number // °C
  humidity: number // 0-1
  light: number // PAR relative 0-1
  precipitation: number // mm/h
  wind: number // m/s
}
