/**
 * The reference soil kernel: scalar JavaScript over typed arrays.
 *
 * It is what the tests treat as correct, and what runs where neither WASM nor WebGPU does. The C++
 * kernel (`native/soil/soil_kernel.cpp`) is this file, four cells at a time; **change them
 * together**. To stay bit-identical to it:
 *
 *  - every operation is rounded to f32 on its own (`f(a * b)`, `f(x + y)`), which V8 compiles to
 *    single-precision instructions, so this costs nothing;
 *  - `min` / `max` are compare-and-select in one fixed argument order, like SIMD `pmin` / `pmax`;
 *  - sums are kept in four lanes (`x & 3`) and folded per row in the order SIMD folds them.
 *
 * See `soilKernel.ts` for what the step means.
 */
import {
  C,
  compileStep,
  constantCount,
  createTotals,
  MAX_SOIL_PLANTS,
  soakLayers,
  type SoilFields,
  type SoilGrid,
  type SoilKernel,
  type SoilStepParams,
  type SoilTotals,
} from '../soilKernel'

const f = Math.fround
const EPS = f(1e-9)
const HALF = f(0.5)

export function createJsKernel(grid: SoilGrid): SoilKernel {
  const { nx, nz, nk } = grid
  if (nx % 4 !== 0) throw new RangeError('the grid must be a multiple of 4 cells wide')
  const layer = nx * nz
  const constants = new Float32Array(constantCount(grid))
  const soak = soakLayers(grid)

  // scratch: nothing in it outlives a call
  const carry = new Float32Array(layer)
  let satHere = new Float32Array(layer)
  let satBelow = new Float32Array(layer)
  let concHere = new Float32Array(layer)
  let concBelow = new Float32Array(layer)
  // fluxes: along the row (one more face than cells), from the row before, and from the layer above
  const fluxXw = new Float32Array(nx + 1)
  const fluxXs = new Float32Array(nx + 1)
  const fluxZw = new Float32Array(nx)
  const fluxZs = new Float32Array(nx)
  const fluxKw = new Float32Array(layer)
  const fluxKs = new Float32Array(layer)
  const sink = new Float32Array(layer)
  const share = new Float32Array(layer) // water given per unit of sink
  const reach = new Float32Array(layer) // availability after the step, 0–1
  const conc = new Float32Array(layer)

  function columns(fields: SoilFields, totals: SoilTotals): void {
    const { water, solute, pore } = fields
    const rain = constants[C.RAIN]
    const evaporation = constants[C.EVAPORATION]
    const drain = constants[C.DRAIN]
    const fc = constants[C.FIELD_CAPACITY]
    const exchange = constants[C.EXCHANGE]

    // rain fills the pores of the top layers in turn; what is left over runs off
    let runoff = 0
    if (rain > 0) {
      carry.fill(rain)
      for (let k = 0; k < soak; k++) {
        const o = k * layer
        for (let c = 0; c < layer; c++) {
          const i = o + c
          const w = water[i]
          const free = f(pore[i] - w)
          const room = free > 0 ? free : 0
          const add = carry[c]
          const take = room < add ? room : add
          water[i] = f(w + take)
          carry[c] = f(add - take)
        }
      }
      for (let r = 0; r < layer; r += nx) {
        let a = f(0), b = f(0), c = f(0), d = f(0)
        for (let i = r; i < r + nx; i += 4) {
          a = f(a + carry[i])
          b = f(b + carry[i + 1])
          c = f(c + carry[i + 2])
          d = f(d + carry[i + 3])
        }
        runoff += f(f(a + b) + f(c + d))
      }
    }
    totals.runoff = runoff

    // the surface dries in proportion to how wet it is (solute stays behind)
    let evaporated = 0
    for (let r = 0; r < layer; r += nx) {
      let a = f(0), b = f(0), c = f(0), d = f(0)
      for (let x = 0; x < nx; x++) {
        const i = r + x
        const w = water[i]
        const dry = f(evaporation * f(w / pore[i]))
        const most = f(w * HALF)
        const e = dry < most ? dry : most
        water[i] = f(w - e)
        const lane = x & 3
        if (lane === 0) a = f(a + e)
        else if (lane === 1) b = f(b + e)
        else if (lane === 2) c = f(c + e)
        else d = f(d + e)
      }
      evaporated += f(f(a + b) + f(c + d))
    }
    totals.evaporated = evaporated

    // gravity, from the bottom up so that a layer can move into the room its own water left
    let drained = 0
    for (let r = (nk - 1) * layer; r < nk * layer; r += nx) {
      let a = f(0), b = f(0), c = f(0), d = f(0)
      for (let x = 0; x < nx; x++) {
        const i = r + x
        const w = water[i]
        const s = solute[i]
        const p = pore[i]
        const over = f(w - f(fc * p))
        const excess = over > 0 ? over : 0
        const q = f(f(excess * drain) * p)
        water[i] = f(w - q)
        solute[i] = f(s - f(q * f(s / f(w + exchange))))
        const lane = x & 3
        if (lane === 0) a = f(a + q)
        else if (lane === 1) b = f(b + q)
        else if (lane === 2) c = f(c + q)
        else d = f(d + q)
      }
      drained += f(f(a + b) + f(c + d))
    }
    totals.drained = drained
    for (let k = nk - 2; k >= 0; k--) {
      for (let i = k * layer; i < (k + 1) * layer; i++) {
        const j = i + layer
        const w = water[i]
        const s = solute[i]
        const p = pore[i]
        const below = water[j]
        const over = f(w - f(fc * p))
        const excess = over > 0 ? over : 0
        const free = f(pore[j] - below)
        const room = free > 0 ? free : 0
        const want = f(f(excess * drain) * p)
        const q = want < room ? want : room
        const qs = f(q * f(s / f(w + exchange)))
        water[i] = f(w - q)
        solute[i] = f(s - qs)
        water[j] = f(below + q)
        solute[j] = f(solute[j] + qs)
      }
    }
  }

  /** Relative saturation and solute concentration of layer `k`, into `sat` and `con`. */
  function measure(fields: SoilFields, k: number, sat: Float32Array, con: Float32Array): void {
    const { water, solute, pore } = fields
    const exchange = constants[C.EXCHANGE]
    const o = k * layer
    for (let c = 0; c < layer; c++) {
      const w = water[o + c]
      sat[c] = f(w / pore[o + c])
      con[c] = f(solute[o + c] / f(w + exchange))
    }
  }

  function diffuse(fields: SoilFields): void {
    const { water, solute, pore } = fields
    const kwx = constants[C.WATER_LATERAL]
    const kwk = constants[C.WATER_VERTICAL]
    const ksx = constants[C.SOLUTE_LATERAL]
    const ksk = constants[C.SOLUTE_VERTICAL]
    fluxKw.fill(0)
    fluxKs.fill(0)
    measure(fields, 0, satHere, concHere)
    for (let k = 0; k < nk; k++) {
      const last = k === nk - 1
      if (!last) measure(fields, k + 1, satBelow, concBelow)
      fluxZw.fill(0)
      fluxZs.fill(0)
      for (let z = 0; z < nz; z++) {
        const c0 = z * nx
        const o = k * layer + c0
        // the faces between a cell and the next one along the row
        for (let x = 0; x < nx - 1; x++) {
          const a = c0 + x
          const i = o + x
          const sa = satHere[a]
          const sb = satHere[a + 1]
          const ca = concHere[a]
          const cb = concHere[a + 1]
          const pa = pore[i]
          const pb = pore[i + 1]
          const wa = water[i]
          const wb = water[i + 1]
          const q = f(f(kwx * f(sa - sb)) * (pa < pb ? pa : pb))
          fluxXw[x + 1] = q
          fluxXs[x + 1] = f(f(q * (q > 0 ? ca : cb)) + f(f(ksx * (wa < wb ? wa : wb)) * f(ca - cb)))
        }
        const front = z === nz - 1
        for (let x = 0; x < nx; x++) {
          const c = c0 + x
          const i = o + x
          const sa = satHere[c]
          const ca = concHere[c]
          const pa = pore[i]
          const wa = water[i]
          let zw = f(0)
          let zs = f(0)
          if (!front) {
            const cb = concHere[c + nx]
            const pb = pore[i + nx]
            const wb = water[i + nx]
            zw = f(f(kwx * f(sa - satHere[c + nx])) * (pa < pb ? pa : pb))
            zs = f(f(zw * (zw > 0 ? ca : cb)) + f(f(ksx * (wa < wb ? wa : wb)) * f(ca - cb)))
          }
          let kw = f(0)
          let ks = f(0)
          if (!last) {
            const cb = concBelow[c]
            const pb = pore[i + layer]
            const wb = water[i + layer]
            kw = f(f(kwk * f(sa - satBelow[c])) * (pa < pb ? pa : pb))
            ks = f(f(kw * (kw > 0 ? ca : cb)) + f(f(ksk * (wa < wb ? wa : wb)) * f(ca - cb)))
          }
          const dw = f(f(f(fluxXw[x] - fluxXw[x + 1]) + f(fluxZw[x] - zw)) + f(fluxKw[c] - kw))
          const ds = f(f(f(fluxXs[x] - fluxXs[x + 1]) + f(fluxZs[x] - zs)) + f(fluxKs[c] - ks))
          const w1 = f(wa + dw)
          const s1 = f(solute[i] + ds)
          water[i] = w1 > 0 ? w1 : 0
          solute[i] = s1 > 0 ? s1 : 0
          // …and hand the far faces on to the row and the layer that share them
          fluxZw[x] = zw
          fluxZs[x] = zs
          fluxKw[c] = kw
          fluxKs[c] = ks
        }
      }
      let t = satHere
      satHere = satBelow
      satBelow = t
      t = concHere
      concHere = concBelow
      concBelow = t
    }
  }

  function roots(fields: SoilFields, params: SoilStepParams, totals: SoilTotals): void {
    const { water, solute, pore, uptake } = fields
    const { count, x: rx, z: rz, k: rk, box, pull } = params.roots
    const wilt = constants[C.WILT]
    const invBand = constants[C.INV_BAND]
    const kr = constants[C.ROOT]
    const selectivity = constants[C.SELECTIVITY]
    const exchange = constants[C.EXCHANGE]
    const equilibrium = constants[C.EQUILIBRIUM]
    const perDay = constants[C.ROOT_PER_DAY]
    const density = new Float64Array(MAX_SOIL_PLANTS)
    totals.uptake.fill(0)
    totals.potential.fill(0)
    totals.calcium.fill(0)

    for (let k = 0; k < nk; k++) {
      const o = k * layer
      const weather = constants[C.WEATHERING + k]
      sink.fill(0)
      let rooted = false
      for (let p = 0; p < count; p++) {
        const b = p * 5
        if (k >= box[b + 4]) continue
        rooted = true
        const deep = f(rk[p * nk + k] * pull[p])
        for (let z = box[b + 2]; z < box[b + 3]; z++) {
          const m = f(deep * rz[p * nz + z])
          const c0 = z * nx
          for (let x = box[b]; x < box[b + 1]; x++) sink[c0 + x] = f(sink[c0 + x] + f(m * rx[p * nx + x]))
        }
      }

      for (let c = 0; c < layer; c++) {
        const i = o + c
        const p = pore[i]
        const s0 = solute[i]
        let w = water[i]
        const hold = f(w + exchange)
        const cc = f(s0 / hold)
        let give = f(0)
        if (rooted) {
          const wet = f(f(f(w / p) - wilt) * invBand)
          const x0 = wet > 0 ? wet : 0
          const x1 = x0 < 1 ? x0 : 1
          const avail = f(x1 * f(Math.sqrt(x1)))
          const pulling = sink[c]
          const want = f(f(pulling * avail) * kr)
          const spare = f(w - f(wilt * p))
          const most = spare > 0 ? spare : 0
          give = want < most ? want : most
          share[c] = f(give / (pulling > EPS ? pulling : EPS))
          w = f(w - give)
          const left = f(f(f(w / p) - wilt) * invBand)
          const l0 = left > 0 ? left : 0
          const l1 = l0 < 1 ? l0 : 1
          reach[c] = f(l1 * f(Math.sqrt(l1)))
          conc[c] = cc
          water[i] = w
        }
        uptake[i] = give
        // roots take some calcium with the water; weathering works back towards equilibrium
        const s = f(s0 - f(f(selectivity * give) * cc))
        const lack = f(f(equilibrium * f(w + exchange)) - s)
        solute[i] = f(s + f(weather * (lack > 0 ? lack : 0)))
      }
      if (!rooted) continue

      for (let p = 0; p < count; p++) {
        const b = p * 5
        if (k >= box[b + 4]) continue
        const deep = rk[p * nk + k]
        const x0 = box[b]
        const x1 = box[b + 1]
        let got = 0
        let can = 0
        let ca = 0
        let dens = 0
        for (let z = box[b + 2]; z < box[b + 3]; z++) {
          const m = f(deep * rz[p * nz + z])
          const c0 = z * nx
          let u0 = f(0), u1 = f(0), u2 = f(0), u3 = f(0)
          let p0 = f(0), p1 = f(0), p2 = f(0), p3 = f(0)
          let c1 = f(0), c2 = f(0), c3 = f(0), c4 = f(0)
          let d0 = f(0), d1 = f(0), d2 = f(0), d3 = f(0)
          for (let x = x0; x < x1; x += 4) {
            const g = p * nx + x
            const c = c0 + x
            const r0 = f(m * rx[g])
            const r1 = f(m * rx[g + 1])
            const r2 = f(m * rx[g + 2])
            const r3 = f(m * rx[g + 3])
            u0 = f(u0 + f(r0 * share[c]))
            u1 = f(u1 + f(r1 * share[c + 1]))
            u2 = f(u2 + f(r2 * share[c + 2]))
            u3 = f(u3 + f(r3 * share[c + 3]))
            p0 = f(p0 + f(r0 * reach[c]))
            p1 = f(p1 + f(r1 * reach[c + 1]))
            p2 = f(p2 + f(r2 * reach[c + 2]))
            p3 = f(p3 + f(r3 * reach[c + 3]))
            c1 = f(c1 + f(r0 * conc[c]))
            c2 = f(c2 + f(r1 * conc[c + 1]))
            c3 = f(c3 + f(r2 * conc[c + 2]))
            c4 = f(c4 + f(r3 * conc[c + 3]))
            d0 = f(d0 + r0)
            d1 = f(d1 + r1)
            d2 = f(d2 + r2)
            d3 = f(d3 + r3)
          }
          got += f(f(u0 + u1) + f(u2 + u3))
          can += f(f(p0 + p1) + f(p2 + p3))
          ca += f(f(c1 + c2) + f(c3 + c4))
          dens += f(f(d0 + d1) + f(d2 + d3))
        }
        totals.uptake[p] += got * pull[p]
        totals.potential[p] += can * perDay
        totals.calcium[p] += ca
        density[p] += dens
      }
    }
    for (let p = 0; p < count; p++) totals.calcium[p] = density[p] > 0 ? totals.calcium[p] / density[p] : 0
  }

  return {
    id: 'js',
    grid,
    step(fields, params, days) {
      compileStep(constants, grid, params, days)
      const totals = createTotals()
      columns(fields, totals)
      diffuse(fields)
      roots(fields, params, totals)
      return totals
    },
  }
}
