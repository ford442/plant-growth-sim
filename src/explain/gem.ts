/** Why is the crystal doing what it is doing? Built from its status and `gemAppearance`. Pure. */
import { gm } from '../i18n/gem'
import { growthMode, type CrystalState } from '../simulation/CrystalGrowth'
import { gemAppearance } from '../simulation/GemOptics'
import type { GemstoneDef, GeologyState } from '../simulation/GemstonePresets'

/** Inclusion load above which the cloud is worth a sentence. */
export const CLOUDY = 0.4

export function explainGem(def: GemstoneDef, crystal: CrystalState, env: GeologyState): string[] {
  const t = gm.explain
  const look = gemAppearance(def, crystal, env)
  const s = env.saturation.toFixed(2)
  const out: string[] = []
  switch (crystal.status) {
    case 'unstable':
      out.push(t.unstable(def.name, Math.round(env.temperature), env.pressure.toFixed(env.pressure < 1 ? 2 : 1)))
      break
    case 'resorbing':
      out.push(t.resorbing(def.name))
      break
    case 'dissolving':
      out.push(t.dissolving(s))
      break
    case 'equilibrium':
      out.push(t.equilibrium(s))
      break
    case 'mature':
      out.push(t.mature)
      break
    case 'growing': {
      const mode = growthMode(env.saturation - 1, def.stability(env))
      out.push(mode === 'rough' ? t.rough(s) : mode === 'birth-spread' ? t.islands(s) : t.spiral(s))
      break
    }
  }
  if (look.inclusions >= CLOUDY) out.push(t.clouded(Math.round(look.inclusions * 100)))
  else if (crystal.status === 'growing' && growthMode(env.saturation - 1) === 'spiral') out.push(t.clear)
  const thermo = def.look.thermochromism
  if (thermo && env.temperature > thermo.from) out.push(t.hot)
  else if (look.fluorescence > 0.3) out.push(t.glows)
  return out.slice(0, 3)
}
