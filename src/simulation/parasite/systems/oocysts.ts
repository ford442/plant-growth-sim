/** Oocysts in the environment: weathering, sporulation and death. */

import { createBfdState } from '../bfdSwitch'
import { nextTransition } from '../lifeCycleGraph'
import { clamp01 } from '../math'
import { OOCYST_IDEAL_SHELF_HOURS, type Oocyst } from '../model'
import { OOCYST_AGEING } from '../stages'
import { logEvent, type System } from './draft'

export const oocysts: System = (d, cfg, clocks) => {
  const dtH = clocks.lesion
  const oxygen = clamp01(cfg.moisture * 0.6 + 0.4)
  const dryness = 1 - clamp01(cfg.moisture)
  const heat = clamp01((cfg.temperature - 25) / 30)
  /**
   * Weathering multiplier on the ideal shelf life. Desiccation and heat are
   * what actually kill oocysts, and the terms are squared so that mild
   * deviations cost little while a hot dry summer cuts 18 months to weeks:
   * cool and moist ≈ 1× (540 days), hot and dry ≈ 14× (under 6 weeks).
   */
  const weathering = 1 + 4 * dryness * dryness + 20 * heat * heat
  const out: Oocyst[] = []

  for (const prev of d.world.oocysts) {
    const o = { ...prev }
    o.hoursInStage += dtH
    o.spin += dtH * 0.02

    // Oocysts are metabolically idle and simply weather, sporulated or not —
    // in hot dry soil a cohort can die before it ever matures. The shelf clock
    // runs on the compressed environmental gear so 18 months of viability fits
    // inside a session.
    o.shelfHours += dtH * OOCYST_AGEING
    o.viability = clamp01(
      // a sporont that has not finished its wall is the more fragile of the two
      o.viability - ((weathering * (o.sporulated ? 1 : 1.3)) / OOCYST_IDEAL_SHELF_HOURS) * dtH * OOCYST_AGEING,
    )

    if (!o.sporulated) {
      const t = nextTransition({
        stage: 'unsporulatedOocyst',
        compartment: 'environment',
        hoursInStage: o.hoursInStage,
        bfd: createBfdState(),
        immunity: 0,
        modifiers: cfg.modifiers,
        oxygen,
        temperature: cfg.temperature,
      })
      // Each oocyst draws its own target inside the documented 1–5 day window
      // at creation; poor aeration stretches it.
      if (t && o.hoursInStage >= o.sporulationTarget / Math.max(0.25, oxygen)) {
        o.sporulated = true
        o.hoursInStage = 0
        logEvent(d, 'sporulation', 'An oocyst sporulated: 2 sporocysts × 4 sporozoites, now infectious.')
      }
    }
    if (o.viability > 0) out.push(o)
  }
  d.oocysts = out
}
