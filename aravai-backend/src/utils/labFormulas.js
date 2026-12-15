// Pure lab calculations. Constants come from settings (defaults = the factory notebook values).
const r2 = (n) => Math.round(Number(n) * 100) / 100;
const r3 = (n) => Math.round(Number(n) * 1000) / 1000;
const num = (x, label) => { const n = Number(x); if (!Number.isFinite(n)) throw new Error(`${label} must be a number`); return n; };
const DEFAULTS = {
  moisture_min_sample_g: null, moisture_max_sample_g: null,   // no default limit; set in Admin settings only if wanted moisture_temp_c: 135, moisture_hours: 2,
  asta_factor: 16.4, asta_sample_g: 0.3,
  heat_factor: 2500, heat_k248: 314, heat_k296: 127, heat_weight_g: 20, heat_divisor: 6.6,
  curcumin_dilution: 250, curcumin_e1: 1658, curcumin_sample_g: 0.3,
  piperine_std_factor: 97,
};
const S = (s) => ({ ...DEFAULTS, ...(s || {}) });

// dish = empty dish, tar = dish + sample before drying, moisture_g = dish + sample after drying
function moisture({ empty_dish_g, tar_g, moisture_g }, s) {
  const c = S(s);
  const d = num(empty_dish_g, 'Empty dish weight'), t = num(tar_g, 'Tar weight'), m = num(moisture_g, 'Moisture weight');
  const sample = r3(t - d);
  if (!(d > 0)) throw new Error('Enter the empty dish weight');
  if (!(sample > 0)) throw new Error('Tar weight must be more than the empty dish weight');
    if (c.moisture_min_sample_g != null && sample < Number(c.moisture_min_sample_g) - 1e-9) throw new Error(`Sample weight (${sample} g) must be at least ${c.moisture_min_sample_g} g`);
  if (c.moisture_max_sample_g != null && sample > Number(c.moisture_max_sample_g) + 1e-9) throw new Error(`Sample weight (${sample} g) must be at most ${c.moisture_max_sample_g} g`);
  if (m > t) throw new Error('Moisture weight (after drying) cannot be more than the tar weight');
  if (m < d) throw new Error('Moisture weight cannot be less than the empty dish weight');
  return { sample_g: sample, moisture_loss_g: r3(t - m), moisture_pct: r2(((t - m) / sample) * 100) };
}

// ASTA colour = absorbance x 16.4 / sample weight
function colour({ absorbance, sample_g }, s) {
  const c = S(s); const w = num(sample_g ?? c.asta_sample_g, 'Sample weight');
  if (!(w > 0)) throw new Error('Sample weight must be more than 0');
  return { asta_colour: trunc2((num(absorbance, 'Absorbance') * c.asta_factor) / w) };   // notebook cuts (not rounds): (1.986 x 16.4) / 0.3 = 108.56
}

// Heat (chilli): two readings (248 / 296 nm), B and D entered by hand
function heat({ b248, d248, b296, d296 }, s) {
  const c = S(s);
  const p248 = (c.heat_factor * (num(b248, 'B (248)') - num(d248, 'D (248)'))) / (c.heat_k248 * c.heat_weight_g);
  const p296 = (c.heat_factor * (num(b296, 'B (296)') - num(d296, 'D (296)'))) / (c.heat_k296 * c.heat_weight_g);
  const avg = (p248 + p296) / 2;
  return { p248: Math.round(p248 * 1e7) / 1e7, p296: Math.round(p296 * 1e7) / 1e7, average: Math.round(avg * 1e7) / 1e7, heat_value: r2((avg * 1000000) / c.heat_divisor) };
}

// Curcumin (turmeric): abs(420nm) x dilution x 100 / (wt x 1 x E1%)
function curcumin({ absorbance, sample_g, dilution, e1 }, s) {
  const c = S(s); const w = num(sample_g ?? c.curcumin_sample_g, 'Sample weight');
  if (!(w > 0)) throw new Error('Sample weight must be more than 0');
  return { curcumin_pct: r2((num(absorbance, 'Absorbance') * num(dilution ?? c.curcumin_dilution, 'Dilution') * 100) / (w * 1 * num(e1 ?? c.curcumin_e1, 'E1%'))) };
}

// Piperine (pepper). standard = [{ ml, absorbance }] -> E1% of each + average. Then the sample.
function piperineStandard(rows, s) {
  const c = S(s);
  const list = rows.map((r) => ({ ml: num(r.ml, 'ml'), absorbance: num(r.absorbance, 'Absorbance') }))
    .map((r) => ({ ...r, e1: r2((r.absorbance * 100 * 100 * 100) / (0.1 * 10 * r.ml * c.piperine_std_factor)) }));
  if (!list.length) throw new Error('Enter the standard readings');
  return { rows: list, e1_avg: r2(list.reduce((a, r) => a + r.e1, 0) / list.length) };
}
function piperine({ absorbance, dilution, sample_g, e1_avg }) {
  const w = num(sample_g, 'Sample weight');
  if (!(w > 0) || !(num(e1_avg, 'E1% of pure piperine') > 0)) throw new Error('Sample weight and E1% must be more than 0');
  return { piperine_pct: r2((num(absorbance, 'Absorbance') * num(dilution, 'Dilution factor')) / (w * e1_avg)) };
}
const trunc2 = (n) => Math.floor(n * 100 + 1e-9) / 100;
const MESH = { 16: [1180, 1.18], 20: [850, 0.85], 25: [710, 0.71], 30: [600, 0.6], 35: [500, 0.5], 40: [425, 0.425], 45: [355, 0.355], 50: [300, 0.3], 60: [250, 0.25] };
const MESH_IDLI = [16, 20, 25, 30, 35, 40, 45, 50];      // no 60 mesh
const MESH_OTHER = [20, 25, 30, 35, 40, 45, 50, 60];     // no 16 mesh

// Arithmetic size d (sheet header "a+b/2"), first row d = its own opening, every value cut (not rounded) to 2 decimals.
//   NEIGHBOUR (default) : d = (opening of the coarser sieve above + this opening) / 2      -> Sambar / Coriander sheets (03-04/12/26): 0.85, 0.78, 0.65, 0.55, 0.46, 0.39, 0.32, 0.27
//   RECURSIVE           : d = (previous d + this opening) / 2                                -> old Idli podi sheet (25/11/26): 1.18, 1.01, 0.86, 0.73, 0.61, 0.51, 0.43, 0.36
// Set SIEVE_D_RULE=RECURSIVE in the backend .env to go back to the old rule.
const D_RULE = String(process.env.SIEVE_D_RULE || 'NEIGHBOUR').toUpperCase() === 'RECURSIVE' ? 'RECURSIVE' : 'NEIGHBOUR';
function sieveRows(meshes, rule = D_RULE) {
  let prevD = null; let prevOpening = null;
  return meshes.map((m) => {
    const [micron, opening] = MESH[m];
    const d = prevD == null ? opening : trunc2(((rule === 'RECURSIVE' ? prevD : prevOpening) + opening) / 2);
    prevD = d; prevOpening = opening;
    return { mesh: m, sieve_micron: micron, opening_mm: opening, d_mm: d };
  });
}

// rows: [{ mesh, opening_mm, d_mm, retained_g }]. % = g / sample x 100, n x d = % x d, average = sum(n x d) / number of rows
function sieveCore(rows, sampleG) {
  if (!rows.length) throw new Error('Enter the sieve readings');
  let cum = 0, cumG = 0;
  const out = rows.map((r) => {
    const g = num(r.retained_g, 'Retained g');
    if (g < 0) throw new Error('Retained weight cannot be negative');
    const pct = r2((g / sampleG) * 100); cumG += g; cum += pct;
    return { ...r, retained_g: g, retained_pct: pct, nxd: r2(pct * num(r.d_mm, 'Arithmetic size')),
      passing_g: r2(sampleG - cumG), passing_pct: r2(100 - (cumG / sampleG) * 100), cum_retained_g: r2(cumG), cum_retained_pct: r2((cumG / sampleG) * 100) };
  });
  if (cumG > sampleG + 0.5) throw new Error(`Total retained (${r2(cumG)} g) is more than the sample (${sampleG} g)`);
  const sum = r2(out.reduce((a, r) => a + r.nxd, 0));
  return { rows: out, total_g: r2(cumG), sum_nxd: sum, average: r2(sum / rows.length) };
}
// Sieve sheet: retained g is typed directly (Idli sheet) OR taken as pan gross - pan tare (Sambar / Coriander sheet: 404.9 - 383.3 = 21.6)
const blank = (x) => x === undefined || x === null || String(x).trim() === '';
const retainedOf = (r) => (!blank(r.gross_g) && !blank(r.tare_g) ? r2(num(r.gross_g, 'Gross') - num(r.tare_g, 'Tare')) : num(r.retained_g, 'Retained g'));
const sieve = (rows, sampleG = 500) => sieveCore(rows.map((r) => ({ ...r, retained_g: retainedOf(r) })), sampleG);
// BD sheet: retained g = tube gross - tube tare
const bulkDensity = (rows, sampleG = 500) =>
  sieveCore(rows.map((r) => ({ ...r, retained_g: r2(num(r.gross_g, 'Gross') - num(r.tare_g, 'Tare')) })), sampleG);

module.exports = { DEFAULTS, moisture, colour, heat, curcumin, piperineStandard, piperine, sieve, bulkDensity, sieveRows, MESH_IDLI, MESH_OTHER};