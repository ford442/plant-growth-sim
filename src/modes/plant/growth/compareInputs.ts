/** What a comparison can change, and how each is called. */
import { OFFSET_INPUTS, WEATHER_INPUTS, type WeatherInput } from '../../../components/weatherInputs'
import { growthText as t } from '../../../i18n/growth'
import { m } from '../../../i18n'
import { CLIMATE_PRESETS, CLIMATE_PRESET_IDS } from '../../../simulation/climate'
import { SOIL_PROFILES, type SoilProfileId } from '../../../simulation/SoilField'
import { SPECIES_IDS } from '../../../simulation/species'
import type { RunChange } from '../../../simulation/variant'
import type { SimState } from '../../../stores/simStore'

/** One entry of the first picker: either a list to choose from or a slider. */
export type CompareInput = {
  id: string
  label: string
  now: RunChange
} & ({ choices: { name: string; change: RunChange }[] } | { slider: WeatherInput<string>; change: (value: number) => RunChange })

/** Under a climate its preset and its offsets can be changed; under weather set by hand, the sliders. */
export function compareInputs(s: Pick<SimState, 'climate' | 'weather' | 'soilProfile' | 'species'>): CompareInput[] {
  const { climate, weather } = s
  const climates = CLIMATE_PRESET_IDS.map((preset) => ({ name: CLIMATE_PRESETS[preset].name, change: { input: 'climate', preset } as const }))
  const soils = (Object.keys(SOIL_PROFILES) as SoilProfileId[]).map((soilProfile) => ({ name: SOIL_PROFILES[soilProfile].name, change: { input: 'soil', soilProfile } as const }))
  const species = SPECIES_IDS.map((id) => ({ name: m.species[id], change: { input: 'species', species: id } as const }))
  return [
    ...(climate.manual ? [] : [{ id: 'climate', label: t.climate, now: { input: 'climate', preset: climate.preset } as const, choices: climates }]),
    { id: 'soil', label: t.soil, now: { input: 'soil', soilProfile: s.soilProfile }, choices: soils },
    { id: 'species', label: t.species, now: { input: 'species', species: s.species }, choices: species },
    ...(climate.manual
      ? WEATHER_INPUTS.map((slider) => {
          const change = (value: number): RunChange => ({ input: 'weather', key: slider.key, value })
          return { id: slider.key, label: slider.label, now: change(weather[slider.key]), slider, change }
        })
      : OFFSET_INPUTS.map((slider) => {
          const change = (value: number): RunChange => ({ input: 'offset', key: slider.key, value })
          return { id: slider.key, label: slider.label, now: change(climate.offsets[slider.key]), slider, change }
        })),
  ]
}

/** "Soil: Volcanic ash" */
export function changeText(change: RunChange): string {
  switch (change.input) {
    case 'climate':
      return t.other(t.climate, CLIMATE_PRESETS[change.preset].name)
    case 'soil':
      return t.other(t.soil, SOIL_PROFILES[change.soilProfile].name)
    case 'species':
      return t.other(t.species, m.species[change.species])
    case 'weather':
    case 'offset': {
      const inputs: readonly WeatherInput<string>[] = change.input === 'weather' ? WEATHER_INPUTS : OFFSET_INPUTS
      const slider = inputs.find((i) => i.key === change.key)!
      return t.other(slider.label, slider.text(change.value))
    }
  }
}
