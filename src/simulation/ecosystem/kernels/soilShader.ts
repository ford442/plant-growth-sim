/**
 * The soil kernel in WGSL: the four passes of `soilKernel.ts`, one compute pipeline each.
 *
 * A row of the grid (`nx` ≤ 64 cells) is one workgroup, so a row's sums need no atomics: each
 * invocation leaves its term in workgroup memory and the first one adds them up. The column and
 * root passes work in place; the diffusion pass reads `src` and writes `dst`, and the host swaps
 * the two between steps.
 *
 * Raw WGSL rather than TSL `compute()` nodes: this runs in the simulation worker, which has no
 * three.js renderer (and should not load one).
 */
import { C, MAX_SOIL_PLANTS, soakLayers, type SoilGrid } from '../soilKernel'

export const ROW = 64
/** Floats in the per-row sums: runoff, evaporated, drained, unused. */
export const COLUMN_SUMS = 4

export function soilShader(grid: SoilGrid): string {
  const { nx, nz, nk } = grid
  return /* wgsl */ `
const NX = ${nx}u;
const NZ = ${nz}u;
const NK = ${nk}u;
const LAYER = ${nx * nz}u;
const SOAK = ${soakLayers(grid)}u;
const PLANTS = ${MAX_SOIL_PLANTS}u;

struct Roots {
  count: vec4<u32>,
  pull: array<vec4f, ${MAX_SOIL_PLANTS / 4}>,
  // x from, x to, z from, z to; the layers are in layers[]
  box: array<vec4<u32>, ${MAX_SOIL_PLANTS}>,
  layers: array<vec4<u32>, ${MAX_SOIL_PLANTS / 4}>,
  // x, z and k profiles, one plant after another
  profile: array<f32>,
}

@group(0) @binding(0) var<storage, read_write> src: array<vec2f>;   // water, solute
@group(0) @binding(1) var<storage, read_write> dst: array<vec2f>;
@group(0) @binding(2) var<storage, read> pore: array<f32>;
@group(0) @binding(3) var<storage, read_write> uptake: array<f32>;
@group(0) @binding(4) var<storage, read> k: array<f32>;             // the constant block
@group(0) @binding(5) var<storage, read> roots: Roots;
@group(0) @binding(6) var<storage, read_write> rows: array<vec4f>;  // per row and plant: taken, reachable, calcium, density
@group(0) @binding(7) var<storage, read_write> totals: array<vec4f>; // per plant, then per row of columns

var<workgroup> term: array<vec4f, ${ROW}>;

fn total() -> vec4f {
  var sum = vec4f(0.0);
  for (var i = 0u; i < ${ROW}u; i++) { sum += term[i]; }
  return sum;
}

// --- 1. rain in, evaporation off the top, gravity: one column per invocation, in place ---
@compute @workgroup_size(${ROW})
fn columns(@builtin(local_invocation_index) x: u32, @builtin(workgroup_id) group: vec3<u32>) {
  let z = group.x;
  term[x] = vec4f(0.0);
  if (x < NX) {
    let c = z * NX + x;
    var left = k[${C.RAIN}];
    if (left > 0.0) {
      for (var i = 0u; i < SOAK; i++) {
        let at = i * LAYER + c;
        let take = min(max(pore[at] - src[at].x, 0.0), left);
        src[at].x += take;
        left -= take;
      }
    }
    let w0 = src[c].x;
    let e = min(k[${C.EVAPORATION}] * (w0 / pore[c]), w0 * 0.5);
    src[c].x = w0 - e;

    let drain = k[${C.DRAIN}];
    let fc = k[${C.FIELD_CAPACITY}];
    let exchange = k[${C.EXCHANGE}];
    let bottom = (NK - 1u) * LAYER + c;
    let b = src[bottom];
    let out = max(b.x - fc * pore[bottom], 0.0) * drain * pore[bottom];
    src[bottom] = vec2f(b.x - out, b.y - out * (b.y / (b.x + exchange)));
    for (var i = NK - 1u; i > 0u; i--) {
      let a = (i - 1u) * LAYER + c;
      let u = a + LAYER;
      let here = src[a];
      let below = src[u];
      let q = min(max(here.x - fc * pore[a], 0.0) * drain * pore[a], max(pore[u] - below.x, 0.0));
      let qs = q * (here.y / (here.x + exchange));
      src[a] = here - vec2f(q, qs);
      src[u] = below + vec2f(q, qs);
    }
    term[x] = vec4f(left, e, out, 0.0);
  }
  workgroupBarrier();
  if (x == 0u) { totals[PLANTS + z] = total(); }
}

// --- 2. capillary flow and solute transport between the six neighbours ---
// what crosses the face from cell a to cell b
fn across(a: vec2f, b: vec2f, pa: f32, pb: f32, kw: f32, ks: f32) -> vec2f {
  let exchange = k[${C.EXCHANGE}];
  let ca = a.y / (a.x + exchange);
  let cb = b.y / (b.x + exchange);
  let q = kw * (a.x / pa - b.x / pb) * min(pa, pb);
  return vec2f(q, q * select(cb, ca, q > 0.0) + ks * min(a.x, b.x) * (ca - cb));
}

@compute @workgroup_size(${ROW})
fn diffuse(@builtin(local_invocation_index) x: u32, @builtin(workgroup_id) group: vec3<u32>) {
  if (x >= NX) { return; }
  let z = group.x;
  let i = group.y;
  let at = i * LAYER + z * NX + x;
  let a = src[at];
  let p = pore[at];
  let kw = k[${C.WATER_LATERAL}];
  let ks = k[${C.SOLUTE_LATERAL}];
  let vw = k[${C.WATER_VERTICAL}];
  let vs = k[${C.SOLUTE_VERTICAL}];
  var lost = vec2f(0.0);
  if (x > 0u) { lost += across(a, src[at - 1u], p, pore[at - 1u], kw, ks); }
  if (x + 1u < NX) { lost += across(a, src[at + 1u], p, pore[at + 1u], kw, ks); }
  if (z > 0u) { lost += across(a, src[at - NX], p, pore[at - NX], kw, ks); }
  if (z + 1u < NZ) { lost += across(a, src[at + NX], p, pore[at + NX], kw, ks); }
  if (i > 0u) { lost += across(a, src[at - LAYER], p, pore[at - LAYER], vw, vs); }
  if (i + 1u < NK) { lost += across(a, src[at + LAYER], p, pore[at + LAYER], vw, vs); }
  dst[at] = max(a - lost, vec2f(0.0));
}

// --- 3. roots and weathering, in place on what diffusion wrote ---
fn available(w: f32, p: f32) -> f32 {
  let x = clamp((w / p - k[${C.WILT}]) * k[${C.INV_BAND}], 0.0, 1.0);
  return x * sqrt(x);
}

@compute @workgroup_size(${ROW})
fn drink(@builtin(local_invocation_index) x: u32, @builtin(workgroup_id) group: vec3<u32>) {
  let z = group.x;
  let i = group.y;
  let row = i * NZ + z;
  let at = row * NX + x;
  let count = roots.count.x;
  let inside = x < NX;

  var density: array<f32, ${MAX_SOIL_PLANTS}>;
  var sink = 0.0;
  if (inside) {
    for (var p = 0u; p < count; p++) {
      let b = roots.box[p];
      var r = 0.0;
      if (i < roots.layers[p / 4u][p % 4u] && z >= b.z && z < b.w && x >= b.x && x < b.y) {
        r = roots.profile[p * NX + x] * roots.profile[PLANTS * NX + p * NZ + z] * roots.profile[PLANTS * (NX + NZ) + p * NK + i];
      }
      density[p] = r;
      sink += r * roots.pull[p / 4u][p % 4u];
    }
  }

  var share = 0.0;
  var reach = 0.0;
  var conc = 0.0;
  if (inside) {
    let cell = dst[at];
    let p = pore[at];
    conc = cell.y / (cell.x + k[${C.EXCHANGE}]);
    let give = min(sink * available(cell.x, p) * k[${C.ROOT}], max(cell.x - k[${C.WILT}] * p, 0.0));
    share = give / max(sink, 1e-9);
    let w = cell.x - give;
    reach = available(w, p);
    let s = cell.y - k[${C.SELECTIVITY}] * give * conc;
    let lack = max(k[${C.EQUILIBRIUM}] * (w + k[${C.EXCHANGE}]) - s, 0.0);
    dst[at] = vec2f(w, s + k[${C.WEATHERING}u + i] * lack);
    uptake[at] = give;
  }

  // the row's sum for each plant in turn
  for (var p = 0u; p < PLANTS; p++) {
    let r = select(0.0, density[p], inside && p < count);
    term[x] = r * vec4f(share, reach, conc, 1.0);
    workgroupBarrier();
    if (x == 0u) { rows[row * PLANTS + p] = total(); }
    workgroupBarrier();
  }
}

// --- 4. the rows of each plant, added up: one workgroup per plant ---
@compute @workgroup_size(${ROW})
fn gather(@builtin(local_invocation_index) x: u32, @builtin(workgroup_id) group: vec3<u32>) {
  let p = group.x;
  var sum = vec4f(0.0);
  for (var row = x; row < NZ * NK; row += ${ROW}u) { sum += rows[row * PLANTS + p]; }
  term[x] = sum;
  workgroupBarrier();
  if (x == 0u) { totals[p] = total(); }
}
`
}
