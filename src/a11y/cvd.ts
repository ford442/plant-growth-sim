/**
 * How colours look to someone with a colour-vision deficiency (pure), to check the palettes by
 * number instead of by eye: the Machado, Oliveira & Fernandes (2009) matrices at full severity on
 * linear RGB, and the distance in CIELAB (ΔE*ab, 1976).
 */

export type Vision = 'normal' | 'protan' | 'deutan' | 'tritan'
export const VISIONS: readonly Vision[] = ['normal', 'protan', 'deutan', 'tritan']

const MATRICES: Record<Vision, readonly number[]> = {
  normal: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
}

const toLinear = (v: number): number => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)

/** CIELAB (D65) of a `#rrggbb` colour as seen with `vision`. */
export function labOf(hex: string, vision: Vision = 'normal'): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  const rgb = [n >> 16, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255))
  const M = MATRICES[vision]
  const [r, g, b] = [0, 3, 6].map((i) => Math.min(1, Math.max(0, M[i] * rgb[0] + M[i + 1] * rgb[1] + M[i + 2] * rgb[2])))
  const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

/** ΔE*ab between two colours as seen with `vision`. About 2 is just visible; 10 is plainly different. */
export function difference(a: string, b: string, vision: Vision = 'normal'): number {
  const p = labOf(a, vision)
  const q = labOf(b, vision)
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
