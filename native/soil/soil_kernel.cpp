// The shared soil's field kernel in WebAssembly SIMD: `src/simulation/ecosystem/kernels/js.ts`,
// four cells at a time. That file is the reference and this one must be changed with it.
//
// Bit-identical to the reference by construction: every operation below is one correctly rounded
// f32 operation in the order the reference does it (no fast-math, no fused multiply-add: the
// build must not pass -ffast-math or -mrelaxed-simd), min / max are compare-and-select in the
// reference's argument order, and sums keep the reference's four lanes. What a step means is
// described in `src/simulation/ecosystem/soilKernel.ts`.
//
// The module owns its memory: the fields, the constants and the root profiles are static arrays
// the host writes through the pointers below and reads back in place.
#include <cstdint>
#include <cstring>
#include <utility>
#include <wasm_simd128.h>

#define EXPORT extern "C" __attribute__((used, visibility("default")))

namespace {

constexpr int MAX_NX = 64, MAX_NZ = 64, MAX_NK = 32, MAX_PLANTS = 32;
constexpr int MAX_LAYER = MAX_NX * MAX_NZ;
constexpr int MAX_CELLS = MAX_LAYER * MAX_NK;

// the constant block (offsets: `C` in soilKernel.ts)
enum { RAIN, EVAPORATION, DRAIN, FIELD_CAPACITY, WILT, INV_BAND, WATER_LATERAL, WATER_VERTICAL,
       SOLUTE_LATERAL, SOLUTE_VERTICAL, ROOT, SELECTIVITY, EXCHANGE, EQUILIBRIUM, ROOT_PER_DAY, WEATHERING = 16 };

alignas(16) float water[MAX_CELLS], solute[MAX_CELLS], pore[MAX_CELLS], uptake[MAX_CELLS];
alignas(16) float constants[WEATHERING + MAX_NK];
alignas(16) float root_x[MAX_PLANTS * MAX_NX], root_z[MAX_PLANTS * MAX_NZ], root_k[MAX_PLANTS * MAX_NK];
int32_t root_box[MAX_PLANTS * 5];
float root_pull[MAX_PLANTS];
// totals: uptake, potential, calcium per plant, then runoff, evaporated, drained
double totals[MAX_PLANTS * 3 + 3];

alignas(16) float carry[MAX_LAYER], sat_a[MAX_LAYER], sat_b[MAX_LAYER], conc_a[MAX_LAYER], conc_b[MAX_LAYER];
alignas(16) float flux_xw[MAX_NX + 4], flux_xs[MAX_NX + 4], flux_zw[MAX_NX], flux_zs[MAX_NX];
alignas(16) float flux_kw[MAX_LAYER], flux_ks[MAX_LAYER];
alignas(16) float sink[MAX_LAYER], share[MAX_LAYER], reach[MAX_LAYER], conc[MAX_LAYER];

using v4 = v128_t;
inline v4 ld(const float* p) { return wasm_v128_load(p); }
inline void st(float* p, v4 v) { wasm_v128_store(p, v); }
inline v4 sp(float x) { return wasm_f32x4_splat(x); }
inline v4 add(v4 a, v4 b) { return wasm_f32x4_add(a, b); }
inline v4 sub(v4 a, v4 b) { return wasm_f32x4_sub(a, b); }
inline v4 mul(v4 a, v4 b) { return wasm_f32x4_mul(a, b); }
inline v4 dvd(v4 a, v4 b) { return wasm_f32x4_div(a, b); }
/** a < b ? a : b */
inline v4 least(v4 a, v4 b) { return wasm_f32x4_pmin(b, a); }
/** x > 0 ? x : 0 */
inline v4 pos(v4 x) { return wasm_f32x4_pmax(wasm_f32x4_const_splat(0.f), x); }
/** q > 0 ? a : b */
inline v4 upwind(v4 q, v4 a, v4 b) { return wasm_v128_bitselect(a, b, wasm_f32x4_gt(q, wasm_f32x4_const_splat(0.f))); }
/** (l0 + l1) + (l2 + l3) */
inline float fold(v4 v) {
  return (wasm_f32x4_extract_lane(v, 0) + wasm_f32x4_extract_lane(v, 1)) +
         (wasm_f32x4_extract_lane(v, 2) + wasm_f32x4_extract_lane(v, 3));
}

void columns(int nx, int layer, int nk, int soak) {
  const float rain = constants[RAIN];
  const v4 evaporation = sp(constants[EVAPORATION]), drain = sp(constants[DRAIN]);
  const v4 fc = sp(constants[FIELD_CAPACITY]), exchange = sp(constants[EXCHANGE]), half = sp(0.5f);

  double runoff = 0;
  if (rain > 0) {
    for (int c = 0; c < layer; c++) carry[c] = rain;
    for (int k = 0; k < soak; k++) {
      float* w_ = water + k * layer;
      const float* p_ = pore + k * layer;
      for (int c = 0; c < layer; c += 4) {
        const v4 w = ld(w_ + c), left = ld(carry + c);
        const v4 take = least(pos(sub(ld(p_ + c), w)), left);
        st(w_ + c, add(w, take));
        st(carry + c, sub(left, take));
      }
    }
    for (int r = 0; r < layer; r += nx) {
      v4 sum = sp(0);
      for (int x = 0; x < nx; x += 4) sum = add(sum, ld(carry + r + x));
      runoff += fold(sum);
    }
  }
  totals[MAX_PLANTS * 3] = runoff;

  double evaporated = 0;
  for (int r = 0; r < layer; r += nx) {
    v4 sum = sp(0);
    for (int x = 0; x < nx; x += 4) {
      const v4 w = ld(water + r + x);
      const v4 e = least(mul(evaporation, dvd(w, ld(pore + r + x))), mul(w, half));
      st(water + r + x, sub(w, e));
      sum = add(sum, e);
    }
    evaporated += fold(sum);
  }
  totals[MAX_PLANTS * 3 + 1] = evaporated;

  double drained = 0;
  for (int r = (nk - 1) * layer; r < nk * layer; r += nx) {
    v4 sum = sp(0);
    for (int x = 0; x < nx; x += 4) {
      const int i = r + x;
      const v4 w = ld(water + i), s = ld(solute + i), p = ld(pore + i);
      const v4 q = mul(mul(pos(sub(w, mul(fc, p))), drain), p);
      st(water + i, sub(w, q));
      st(solute + i, sub(s, mul(q, dvd(s, add(w, exchange)))));
      sum = add(sum, q);
    }
    drained += fold(sum);
  }
  totals[MAX_PLANTS * 3 + 2] = drained;

  for (int k = nk - 2; k >= 0; k--) {
    for (int i = k * layer; i < (k + 1) * layer; i += 4) {
      const int j = i + layer;
      const v4 w = ld(water + i), s = ld(solute + i), p = ld(pore + i), below = ld(water + j);
      const v4 room = pos(sub(ld(pore + j), below));
      const v4 q = least(mul(mul(pos(sub(w, mul(fc, p))), drain), p), room);
      const v4 qs = mul(q, dvd(s, add(w, exchange)));
      st(water + i, sub(w, q));
      st(solute + i, sub(s, qs));
      st(water + j, add(below, q));
      st(solute + j, add(ld(solute + j), qs));
    }
  }
}

void measure(int layer, int k, float* sat, float* con) {
  const v4 exchange = sp(constants[EXCHANGE]);
  const int o = k * layer;
  for (int c = 0; c < layer; c += 4) {
    const v4 w = ld(water + o + c);
    st(sat + c, dvd(w, ld(pore + o + c)));
    st(con + c, dvd(ld(solute + o + c), add(w, exchange)));
  }
}

struct Flux { v4 water, solute; };

/** Capillary flow and solute transport across one face, from a to b. */
inline Flux across(v4 kw, v4 ks, v4 sa, v4 sb, v4 ca, v4 cb, v4 pa, v4 pb, v4 wa, v4 wb) {
  const v4 q = mul(mul(kw, sub(sa, sb)), least(pa, pb));
  return {q, add(mul(q, upwind(q, ca, cb)), mul(mul(ks, least(wa, wb)), sub(ca, cb)))};
}

void diffuse(int nx, int nz, int nk) {
  const int layer = nx * nz;
  const v4 kwx = sp(constants[WATER_LATERAL]), kwk = sp(constants[WATER_VERTICAL]);
  const v4 ksx = sp(constants[SOLUTE_LATERAL]), ksk = sp(constants[SOLUTE_VERTICAL]);
  const v4 zero = sp(0);
  float *sat_here = sat_a, *sat_below = sat_b, *conc_here = conc_a, *conc_below = conc_b;
  std::memset(flux_kw, 0, layer * sizeof(float));
  std::memset(flux_ks, 0, layer * sizeof(float));
  // the outer faces of a row are closed
  flux_xw[0] = flux_xs[0] = 0;
  measure(layer, 0, sat_here, conc_here);
  for (int k = 0; k < nk; k++) {
    const bool last = k == nk - 1;
    if (!last) measure(layer, k + 1, sat_below, conc_below);
    std::memset(flux_zw, 0, nx * sizeof(float));
    std::memset(flux_zs, 0, nx * sizeof(float));
    for (int z = 0; z < nz; z++) {
      const int c0 = z * nx, o = k * layer + c0;
      const float *sat = sat_here + c0, *con = conc_here + c0, *w_ = water + o, *p_ = pore + o;
      // face x + 1 lies between cells x and x + 1; the last block also reads the next row and is overwritten below
      for (int x = 0; x < nx; x += 4) {
        const int n = x + 4 < nx ? 0 : 1;  // the last block stops one cell short
        v4 sb, cb, pb, wb;
        if (!n) {
          sb = ld(sat + x + 1), cb = ld(con + x + 1), pb = ld(p_ + x + 1), wb = ld(w_ + x + 1);
        } else {
          // shift in a copy of the last cell: the face it makes is replaced by zero
          sb = wasm_i32x4_shuffle(ld(sat + x), ld(sat + x), 1, 2, 3, 3);
          cb = wasm_i32x4_shuffle(ld(con + x), ld(con + x), 1, 2, 3, 3);
          pb = wasm_i32x4_shuffle(ld(p_ + x), ld(p_ + x), 1, 2, 3, 3);
          wb = wasm_i32x4_shuffle(ld(w_ + x), ld(w_ + x), 1, 2, 3, 3);
        }
        const Flux q = across(kwx, ksx, ld(sat + x), sb, ld(con + x), cb, ld(p_ + x), pb, ld(w_ + x), wb);
        st(flux_xw + x + 1, q.water);
        st(flux_xs + x + 1, q.solute);
      }
      flux_xw[nx] = flux_xs[nx] = 0;

      const bool front = z == nz - 1;
      for (int x = 0; x < nx; x += 4) {
        const int c = c0 + x, i = o + x;
        const v4 sa = ld(sat_here + c), ca = ld(conc_here + c), pa = ld(pore + i), wa = ld(water + i);
        const Flux fz = front ? Flux{zero, zero}
                              : across(kwx, ksx, sa, ld(sat_here + c + nx), ca, ld(conc_here + c + nx), pa, ld(pore + i + nx), wa, ld(water + i + nx));
        const Flux fk = last ? Flux{zero, zero}
                             : across(kwk, ksk, sa, ld(sat_below + c), ca, ld(conc_below + c), pa, ld(pore + i + layer), wa, ld(water + i + layer));
        const v4 dw = add(add(sub(ld(flux_xw + x), ld(flux_xw + x + 1)), sub(ld(flux_zw + x), fz.water)), sub(ld(flux_kw + c), fk.water));
        const v4 ds = add(add(sub(ld(flux_xs + x), ld(flux_xs + x + 1)), sub(ld(flux_zs + x), fz.solute)), sub(ld(flux_ks + c), fk.solute));
        st(water + i, pos(add(wa, dw)));
        st(solute + i, pos(add(ld(solute + i), ds)));
        st(flux_zw + x, fz.water);
        st(flux_zs + x, fz.solute);
        st(flux_kw + c, fk.water);
        st(flux_ks + c, fk.solute);
      }
    }
    std::swap(sat_here, sat_below);
    std::swap(conc_here, conc_below);
  }
}

void roots(int nx, int nz, int nk, int count) {
  const int layer = nx * nz;
  const v4 wilt = sp(constants[WILT]), inv_band = sp(constants[INV_BAND]), kr = sp(constants[ROOT]);
  const v4 selectivity = sp(constants[SELECTIVITY]), exchange = sp(constants[EXCHANGE]), equilibrium = sp(constants[EQUILIBRIUM]);
  const v4 one = sp(1), eps = sp(1e-9f);
  const double per_day = constants[ROOT_PER_DAY];
  double density[MAX_PLANTS] = {};
  std::memset(totals, 0, MAX_PLANTS * 3 * sizeof(double));
  double *t_uptake = totals, *t_potential = totals + MAX_PLANTS, *t_calcium = totals + 2 * MAX_PLANTS;

  // 0 at the wilting point, 1 at field capacity, collapsing faster than the water content (x^1.5)
  const auto available = [&](v4 w, v4 p) {
    const v4 x = least(pos(mul(sub(dvd(w, p), wilt), inv_band)), one);
    return mul(x, wasm_f32x4_sqrt(x));
  };

  for (int k = 0; k < nk; k++) {
    const int o = k * layer;
    const v4 weather = sp(constants[WEATHERING + k]);
    std::memset(sink, 0, layer * sizeof(float));
    bool rooted = false;
    for (int p = 0; p < count; p++) {
      const int32_t* b = root_box + p * 5;
      if (k >= b[4]) continue;
      rooted = true;
      const float deep = root_k[p * nk + k] * root_pull[p];
      const float* rx = root_x + p * nx;
      for (int z = b[2]; z < b[3]; z++) {
        const v4 m = sp(deep * root_z[p * nz + z]);
        float* row = sink + z * nx;
        for (int x = b[0]; x < b[1]; x += 4) st(row + x, add(ld(row + x), mul(m, ld(rx + x))));
      }
    }

    if (rooted) {
      for (int c = 0; c < layer; c += 4) {
        const int i = o + c;
        const v4 p = ld(pore + i), s0 = ld(solute + i), w0 = ld(water + i);
        const v4 cc = dvd(s0, add(w0, exchange));
        const v4 pulling = ld(sink + c);
        const v4 want = mul(mul(pulling, available(w0, p)), kr);
        const v4 give = least(want, pos(sub(w0, mul(wilt, p))));
        st(share + c, dvd(give, wasm_v128_bitselect(pulling, eps, wasm_f32x4_gt(pulling, eps))));
        const v4 w = sub(w0, give);
        st(reach + c, available(w, p));
        st(conc + c, cc);
        st(water + i, w);
        st(uptake + i, give);
        const v4 s = sub(s0, mul(mul(selectivity, give), cc));
        st(solute + i, add(s, mul(weather, pos(sub(mul(equilibrium, add(w, exchange)), s)))));
      }
    } else {
      for (int c = 0; c < layer; c += 4) {
        const int i = o + c;
        const v4 s = ld(solute + i);
        st(solute + i, add(s, mul(weather, pos(sub(mul(equilibrium, add(ld(water + i), exchange)), s)))));
      }
      std::memset(uptake + o, 0, layer * sizeof(float));
      continue;
    }

    for (int p = 0; p < count; p++) {
      const int32_t* b = root_box + p * 5;
      if (k >= b[4]) continue;
      const float deep = root_k[p * nk + k];
      const float* rx = root_x + p * nx;
      double got = 0, can = 0, ca = 0, dens = 0;
      for (int z = b[2]; z < b[3]; z++) {
        const v4 m = sp(deep * root_z[p * nz + z]);
        const int c0 = z * nx;
        v4 su = sp(0), sp_ = sp(0), sc = sp(0), sd = sp(0);
        for (int x = b[0]; x < b[1]; x += 4) {
          const v4 r = mul(m, ld(rx + x));
          su = add(su, mul(r, ld(share + c0 + x)));
          sp_ = add(sp_, mul(r, ld(reach + c0 + x)));
          sc = add(sc, mul(r, ld(conc + c0 + x)));
          sd = add(sd, r);
        }
        got += fold(su);
        can += fold(sp_);
        ca += fold(sc);
        dens += fold(sd);
      }
      t_uptake[p] += got * root_pull[p];
      t_potential[p] += can * per_day;
      t_calcium[p] += ca;
      density[p] += dens;
    }
  }
  for (int p = 0; p < count; p++) t_calcium[p] = density[p] > 0 ? t_calcium[p] / density[p] : 0;
}

}  // namespace

EXPORT float* soil_water() { return water; }
EXPORT float* soil_solute() { return solute; }
EXPORT float* soil_pore() { return pore; }
EXPORT float* soil_uptake() { return uptake; }
EXPORT float* soil_constants() { return constants; }
EXPORT float* soil_root_x() { return root_x; }
EXPORT float* soil_root_z() { return root_z; }
EXPORT float* soil_root_k() { return root_k; }
EXPORT int32_t* soil_root_box() { return root_box; }
EXPORT float* soil_root_pull() { return root_pull; }
EXPORT double* soil_totals() { return totals; }
/** Cells the static fields hold; the host refuses a grid with a larger side. */
EXPORT int soil_max(int axis) { return axis == 0 ? MAX_NX : axis == 1 ? MAX_NZ : axis == 2 ? MAX_NK : MAX_PLANTS; }

EXPORT void soil_step(int nx, int nz, int nk, int soak, int plants) {
  columns(nx, nx * nz, nk, soak);
  diffuse(nx, nz, nk);
  roots(nx, nz, nk, plants);
}
