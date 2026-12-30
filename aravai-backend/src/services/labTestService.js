// Lab Testing engine. Two stages share one set of tables:
//   RAW_MATERIAL     PO line -> test (only materials configured as required) -> PASS -> GRN (Phase 2)
//   FINISHED_PRODUCT every blended batch -> test -> PASS -> QC approval -> Packing -> Finished Goods
// Every attempt is its own row (lab_tests). A retest adds a new row and never edits the old one.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const labMods = require('../utils/labModules');
const approvals = () => require('./labApprovalService');   // lazy: avoids a circular import
const S = require('../utils/labSpecial');
const orders = require('./purchaseOrderService');
const F = require('../utils/labFormulas');
const { coverIds } = require('../utils/materialKind');
const STAGES = ['RAW_MATERIAL', 'FINISHED_PRODUCT'];
const RESULTS = ['PENDING', 'PASS', 'FAIL', 'HOLD', 'RETEST_REQUIRED'];
const RETESTABLE = ['FAIL', 'HOLD', 'RETEST_REQUIRED'];
const FP_STATUS = { PENDING: 'PENDING', PASS: 'PENDING', FAIL: 'REJECTED', HOLD: 'HOLD', RETEST_REQUIRED: 'HOLD' };

const optNum = (x, label, opts) => (x === undefined || x === null || x === '' ? null : v.num(x, label, opts));
const txt = (x) => (x == null ? '' : String(x).trim());
const toNum = (x) => (x == null ? null : Number(x));

function dt(x, label) {
  const s = txt(x);
  if (!s) return null;
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(?::(\d{2}))?/.exec(s);
  if (!m) throw new AppError(`${label} must look like 2026-12-08 10:30`);
  return `${m[1]} ${m[2]}:${m[3] || '00'}`;
}
const ms = (s) => Date.parse(String(s).replace(' ', 'T'));
const judge = (actual, min, max) => {
  if (actual == null) return null;
  const a = Number(actual);
  return (min == null || a >= Number(min)) && (max == null || a <= Number(max)) ? 1 : 0;
};
const dupMsg = (e, text) => { if (e && e.code === 'ER_DUP_ENTRY') throw new AppError(text, 409); throw e; };
/* =============================== Purchase test selection =============================== */
const PURCHASE_TESTS = [['MOISTURE', 'Moisture'], ['SIEVE', 'Sieve'], ['BULK_DENSITY', 'Bulk Density'], ['COLOUR', 'ASTA Colour'],
  ['HEAT', 'Heat'], ['CURCUMIN', 'Curcumin'], ['PIPERINE', 'Piperine']];
const PT_LABEL = Object.fromEntries(PURCHASE_TESTS);
// Material Master purchase tests (checkboxes). Bulk Density is NOT one of them: it is a section of the Sieve Test form.
// (BULK_DENSITY stays in PT_LABEL only so older tests that had it as a separate test still show.)
const PT_CODES = PURCHASE_TESTS.map(([c]) => c).filter((c) => c !== 'BULK_DENSITY');
const cleanMatCode = (x) => {
  const s = String(x == null ? '' : x).trim();
  if (s.length > 30) throw new AppError('Material code can be at most 30 characters');
  return s || null;
};
// Sieve becomes available when the Moisture Test of the same attempt is complete (readings in and PASS / FAIL). No Moisture selected = available at once.
const moistureDone = (sel, comps) => {
  if (!(sel || []).includes('MOISTURE')) return true;
  const mc = (comps || []).find((x) => x.test_code === 'MOISTURE');
  return !!(mc && mc.results_json && ['PASS', 'FAIL'].includes(mc.result));
};
// SIEVE inputs: { sieve: { sample_g, rows }, bulk_density: { sample_g, rows } }. Older tests saved { sample_g, rows } = the sieve part.
// Sieve inputs: { sieve: { sample_g, rows }, bd: <manual Bulk Density, the BD column> }.
// bulk_density = the OLD mesh-wise Bulk Density worksheet: kept untouched on older tests (history), never shown as a form any more.
const sieveParts = (x) => {
  const j = x || {};
  const bd = j.bd === undefined || j.bd === null ? '' : j.bd;
  if (j.sieve || j.bulk_density) return { sieve: j.sieve || {}, bulk_density: j.bulk_density || {}, bd };
  return { sieve: Array.isArray(j.rows) ? { sample_g: j.sample_g, rows: j.rows } : {}, bulk_density: {}, bd };
};
const filled = (x) => x !== undefined && x !== null && String(x).trim() !== '';
const jsonOf = (x) => { if (x == null) return null; if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } } return x; };
const selOf = (x) => { const j = jsonOf(x); return Array.isArray(j) ? j : null; };

// tests an admin made available for a material (Lab Test Configuration)
async function availableTests(db, materialId) {
  if (!materialId) return [];
  const [rows] = await db.query('SELECT test_code, is_default FROM lab_material_tests WHERE material_id = ? AND is_available = 1', [materialId]);
  const by = new Map(rows.map((r) => [r.test_code, Number(r.is_default) === 1]));
  return PT_CODES.filter((c) => by.has(c)).map((c) => ({ code: c, label: PT_LABEL[c], default: by.get(c) }));
}
const enabledPurchaseTests = async (db, materialId) =>
  (await availableTests(db, materialId)).map((a) => a.code);

// The Material Master configuration decides the tests of a new purchase test.
// Selection is saved as a snapshot for this attempt.
async function applyMode(conn, testId, materialId) {
  const codes = await enabledPurchaseTests(conn, materialId);

  if (codes.length) {
    await conn.query(
      "UPDATE lab_tests SET test_mode = 'SELECT', selected_tests = ? WHERE id = ?",
      [JSON.stringify(codes), testId]
    );

  }
}


// one selected test: same formulas as before (labFormulas.js / labSpecial.js), nothing re-implemented
function calcComponent(code, x) {
  x = x || {};
  try {
    if (code === 'MOISTURE') {
      const mi = F.moistureInput(x);   // standard three weights (old saved keys are read too)
      const ok = ['tare_g', 'raw_g', 'dried_g'].every((k) => filled(mi[k]));
      return ok ? { complete: true, results: F.moisture(mi) } : { complete: false };
    }
    if (code === 'SIEVE') {
      // the Sieve worksheet (its own sample weight, typed by the user) + ONE manual BD value. Older tests: BD from their old worksheet.
      const { sieve: sv, bulk_density: bd, bd: bdManual } = sieveParts(x);
      const part = (p, isBd) => {
        const rows = Array.isArray(p.rows) ? p.rows : [];
        if (!rows.length) return { complete: false };
        const ok = rows.every((r) => (isBd ? (filled(r.gross_g) && filled(r.tare_g)) : (filled(r.retained_g) || (filled(r.gross_g) && filled(r.tare_g)))));
        if (!ok) return { complete: false };
        if (!filled(p.sample_g)) throw new Error(`Enter the ${isBd ? 'Bulk Density' : 'Sieve'} sample weight`);
        const sampleG = Number(p.sample_g);
        if (!(sampleG > 0)) throw new Error(`${isBd ? 'Bulk Density' : 'Sieve'} sample weight must be more than 0`);
        return { complete: true, results: isBd ? F.bulkDensity(rows, sampleG) : F.sieve(rows, sampleG) };
      };
      const a = part(sv, false);
      const legacy = bd && Array.isArray(bd.rows) && bd.rows.length ? part(bd, true) : { complete: false };
      let bdValue = null; let bdSource = null;
      if (filled(bdManual)) {
        bdValue = Number(bdManual);
        if (!(bdValue > 0) || bdValue > 100000) throw new Error('BD (Bulk Density) must be a number more than 0');
        bdSource = 'MANUAL';
      } else if (legacy.complete) { bdValue = legacy.results.average; bdSource = 'OLD_WORKSHEET'; }
      return { complete: a.complete && bdValue != null,
        results: { sieve: a.results || null, bd: bdValue, bd_source: bdSource, bulk_density: legacy.complete ? legacy.results : null } };
    }
        if (code === 'BULK_DENSITY') {
      const rows = Array.isArray(x.rows) ? x.rows : [];
      const ok = rows.length > 0 && rows.every((r) => filled(r.gross_g) && filled(r.tare_g));
      const sampleG = filled(x.sample_g) ? Number(x.sample_g) : 500;
      if (!(sampleG > 0)) throw new Error('Sample weight must be more than 0');
      return ok ? { complete: true, results: F.bulkDensity(rows, sampleG) } : { complete: false };
    }

    const out = S.evaluate([code], { [code]: x });      // CURCUMIN / COLOUR / HEAT / PIPERINE
    return out.missing.length ? { complete: false } : { complete: true, results: out.results[code] };
  } catch (e) { throw new AppError(`${PT_LABEL[code]}: ${e.message}`); }
}

async function getMaterialTests(materialIdRaw, db = pool) {
  const materialId = v.toId(materialIdRaw, 'material');
  const name = await refName(db, 'RAW_MATERIAL', materialId);
  const [rows] = await db.query('SELECT test_code, is_available, is_default FROM lab_material_tests WHERE material_id = ?', [materialId]);
  const by = new Map(rows.map((r) => [r.test_code, r]));
  return {
    material_id: materialId, name,
    tests: PT_CODES.map((code) => { const r = by.get(code); return { code, label: PT_LABEL[code], available: !!r && Number(r.is_available) === 1, default: !!r && Number(r.is_available) === 1 && Number(r.is_default) === 1 }; }),
  };
}

async function setMaterialTests(materialIdRaw, body, userId, ip) {
  const materialId = v.toId(materialIdRaw, 'material');
  const input = body && body.tests;
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) throw new AppError('Send the tests to change');
  const changes = Object.entries(input).map(([k, val]) => {
    const code = String(k).toUpperCase();
    if (!PT_CODES.includes(code)) throw new AppError(`${k} is not a purchase lab test`);
    const available = flag(val && val.available, `${code} available`);
    const def = val && val.default !== undefined ? flag(val.default, `${code} default`) : 0;
  return [code, available, available ? def : 0];     // not available = never a default
  });
  return withTransaction(async (conn) => {
    const before = await getMaterialTests(materialId, conn);
    for (const [code, available, def] of changes) {
      await conn.query(
        `INSERT INTO lab_material_tests (material_id, test_code, is_available, is_default, updated_by) VALUES (?,?,?,?,?)
         ON DUPLICATE KEY UPDATE is_available = VALUES(is_available), is_default = VALUES(is_default), updated_by = VALUES(updated_by)`,
        [materialId, code, available, def, userId]);
    }
    const after = await getMaterialTests(materialId, conn);
    await audit({ userId, action: 'UPDATE', table: 'lab_material_tests', recordId: materialId, oldValues: before.tests, newValues: after.tests, ip }, conn);
    return after;
  });
}
// the tester ticks the tests, then presses Start testing. Locked after the first Save (Retest chooses again).
async function setSelection() {
  throw new AppError('The lab tests of a purchase test are decided by the Material Master configuration', 409);
}


// Save the readings of the SELECTED tests. Parent result: any FAIL = FAIL, all selected PASS = PASS, otherwise PENDING.
async function saveSelected(conn, t, body, userId, ip) {
    const codeGiven = body.material_code !== undefined;
  if (codeGiven) {   // the one Material Code of this test record, shared by every tab
    const code = cleanMatCode(body.material_code);
    await conn.query('UPDATE lab_tests SET actual_material_code = ? WHERE id = ?', [code, t.id]);
    t.actual_material_code = code;
  }
  const hasComps = body.components && typeof body.components === 'object' && !Array.isArray(body.components) && Object.keys(body.components).length;
  if (codeGiven && !hasComps) return get(t.id, conn);   // Save Material Code only: no reading changes
  const sel = selOf(t.selected_tests);
  if (!sel || !sel.length) throw new AppError('Select the required lab tests and press Start testing first', 409);
 
  const input = body.components && typeof body.components === 'object' && !Array.isArray(body.components) ? body.components : null;
  if (!input || !Object.keys(input).length) throw new AppError('Enter the readings of the selected tests');
  const entries = Object.entries(input).map(([k, x]) => [String(k).toUpperCase(), x || {}]);
  for (const [code] of entries) if (!sel.includes(code)) throw new AppError(`${PT_LABEL[code] || code} was not selected for this test`, 409);
  if (
  entries.some(([, x]) =>
    ['PASS', 'FAIL'].includes(String(x.result || '').toUpperCase())
  ) &&
  !t.actual_material_code
) {
  throw new AppError(
    'Enter the Material Code before marking a test PASS or FAIL',
    409
  );
}

  const [cur] = await conn.query('SELECT * FROM lab_test_results WHERE test_id = ?', [t.id]);
  const [comps0] = await conn.query('SELECT * FROM lab_test_components WHERE test_id = ? FOR UPDATE', [t.id]);
  const savedOf = (code) => comps0.find((c) => c.test_code === code);
  for (const [code, x] of entries) {
    const label = PT_LABEL[code];
    const prev = savedOf(code);
    // a save without a result / observations (e.g. one Sieve section) keeps what was saved before
    const result = P.enumOf(x.result || (prev && prev.result) || 'PENDING', ['PENDING', 'PASS', 'FAIL'], `${label} result`);
    if (x.observations === undefined && prev) x.observations = prev.observations;
    let inputs = x.inputs && typeof x.inputs === 'object' ? x.inputs : {};
    if (code === 'SIEVE') {
      const moistNow = entries.find(([c]) => c === 'MOISTURE');
      if (!moistureDone(sel, comps0) && !(moistNow && ['PASS', 'FAIL'].includes(moistNow[1].result))) {
        throw new AppError('Complete the Moisture Test first. The Sieve Test opens after it', 409);
      }
      // a section save (x.section = 'SIEVE' | 'BULK_DENSITY') keeps the other section exactly as it was saved
      const old = sieveParts(jsonOf(savedOf('SIEVE') && savedOf('SIEVE').inputs_json));
      const sec = x.section ? String(x.section).toUpperCase() : null;
      if (sec === 'SIEVE') inputs = { ...old, sieve: inputs.sieve || inputs, ...(inputs.bd !== undefined ? { bd: inputs.bd } : {}) };   // worksheet + its BD column
      else if (sec === 'BULK_DENSITY') inputs = { ...old, bulk_density: inputs.bulk_density || inputs };   // older app builds only
      else if (sec) throw new AppError('Section must be SIEVE or BULK_DENSITY');
      else {   // only the parts that were sent change
        const np = {};
        if (inputs.sieve) np.sieve = inputs.sieve;
        if (inputs.bd !== undefined) np.bd = inputs.bd;
        if (inputs.bulk_density) np.bulk_density = inputs.bulk_density;
        if (Array.isArray(inputs.rows)) np.sieve = { sample_g: inputs.sample_g, rows: inputs.rows };   // older app: sieve part only
        inputs = { ...old, ...np };
      }
    }
    const obs = v.optStr(x.observations, `${label} observations`, 500);
    const c = calcComponent(code, inputs);
    if (['PASS', 'FAIL'].includes(result) && !c.complete) {
      throw new AppError(code === 'SIEVE' ? 'Enter every mesh reading, the sample weight and the BD (Bulk Density) value before marking the Sieve Test ' + result
        : `Enter all the readings of the ${label} before marking ${result}`);
    }
    if (code === 'MOISTURE' && c.complete && result === 'PASS') {
      const lim = await moistureLimit(conn, t);
      if (lim != null && c.results.moisture_pct > lim + 1e-9) throw new AppError(`Moisture ${c.results.moisture_pct}% is above the allowed ${lim}%. It cannot be marked PASS`);
    }
    if (code === 'MOISTURE' && c.complete) {                // existing configured limits still apply
      for (const row of cur.filter((r) => /moisture/i.test(r.name))) {
        const ok = judge(c.results.moisture_pct, row.min_value, row.max_value);
        await conn.query('UPDATE lab_test_results SET actual_value = ?, is_ok = ? WHERE id = ?', [c.results.moisture_pct, ok, row.id]);
        if (ok === 0 && result === 'PASS') throw new AppError(`Moisture ${c.results.moisture_pct} % is outside its limit. It cannot be marked PASS`);
      }
    }
    await conn.query(
      `INSERT INTO lab_test_components (test_id, test_code, result, inputs_json, results_json, observations, tested_by) VALUES (?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE result = VALUES(result), inputs_json = VALUES(inputs_json), results_json = VALUES(results_json),
         observations = VALUES(observations), tested_by = VALUES(tested_by)`,
      [t.id, code, result, JSON.stringify(inputs), c.results ? JSON.stringify(c.results) : null, obs, userId]);

  }

  const [all] = await conn.query('SELECT * FROM lab_test_components WHERE test_id = ?', [t.id]);
  const by = new Map(all.map((r) => [r.test_code, r]));
  const result = purchaseParentResult(sel, all);
  // a change after Submit for Approval takes the test back to draft (it must be submitted again)
  if (t.submit_state != null) await conn.query("UPDATE lab_tests SET submit_state = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ?", [t.id]);
  const states = sel.map((c) => (by.get(c) ? by.get(c).result : 'PENDING'));

  // keep the old columns filled from the moisture test (existing reports read them)
  let tare = null; let total = null; let finalW = null; let sampleG = null; let moisture = null; let temp = null; let started = null; let ended = null; let duration = null;
  const mc = by.get('MOISTURE');
  if (mc) {
    const mi = jsonOf(mc.inputs_json) || {}; const mr = jsonOf(mc.results_json);
    const std = F.moistureInput(mi);   // old columns: tare_weight_g = empty dish, total_weight_g = dish + sample, final_weight_g = after drying
    total = optNum(std.tare_g, 'Tare weight', { max: 100000 });
    finalW = optNum(std.dried_g, 'After drying tare weight', { max: 100000 });
    tare = total != null && filled(std.raw_g) ? P.r3(total - Number(std.raw_g)) : null;
    temp = optNum(mi.temperature_c, 'Temperature', { max: 5000 });
    started = dt(mi.started_at, 'Drying start time'); ended = dt(mi.ended_at, 'Drying end time');
    if (started && ended && ms(ended) < ms(started)) throw new AppError('Drying end time cannot be before the start time');
    if (started && ended) duration = Math.round(((ms(ended) - ms(started)) / 60000) * 100) / 100;
    if (mr) { sampleG = mr.sample_g; moisture = mr.moisture_pct; }
  }
  const observations = body.observations !== undefined ? v.optStr(body.observations, 'Observations', 500) : t.observations;
  const key = ['PASS', 'FAIL'].includes(result) ? null : t.active_key;     // same rule as before: a finished test frees the PO line key
  await conn.query(
    `UPDATE lab_tests SET sample_weight_g = COALESCE(?, sample_weight_g), tare_weight_g = COALESCE(?, tare_weight_g), total_weight_g = COALESCE(?, total_weight_g),
       final_weight_g = COALESCE(?, final_weight_g), moisture_pct = COALESCE(?, moisture_pct), temperature_c = COALESCE(?, temperature_c),
       started_at = COALESCE(?, started_at), ended_at = COALESCE(?, ended_at), duration_min = COALESCE(?, duration_min),
       observations = ?, result = ?, tested_by = ?, active_key = ? WHERE id = ?`,
    [sampleG, tare, total, finalW, moisture, temp, started, ended, duration, observations, result, userId, key, t.id]);
  await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { result: t.result },
    newValues: { result, tests: Object.fromEntries(sel.map((c, i) => [c, states[i]])) }, ip }, conn);
  return get(t.id, conn);
}
/* =============================== Configuration =============================== */
async function refName(db, stage, refId) {
  if (stage === 'RAW_MATERIAL') {
    const [[m]] = await db.query('SELECT material_name AS n FROM materials WHERE id = ?', [refId]);
    if (!m) throw new AppError('Selected material does not exist', 404);
    return m.n;
  }
  const [[p]] = await db.query('SELECT product_name AS n FROM product_master WHERE id = ?', [refId]);
  if (!p) throw new AppError('Selected product does not exist', 404);
  return p.n;
}

// Highest moisture % that may still PASS: the "Moisture" parameter of the lab configuration (material for raw / pre-batch tests,
// product for finished product), else LAB_MOISTURE_MAX_PCT in .env. null = no limit configured.
async function moistureLimit(db, t) {
  const stage = t.stage === 'FINISHED_PRODUCT' ? 'FINISHED_PRODUCT' : 'RAW_MATERIAL';
  const ref = stage === 'FINISHED_PRODUCT' ? t.product_id : t.material_id;
  if (ref) {
    const conf = await loadConfig(db, stage, ref);
    const p = conf && conf.params.find((x) => /moisture/i.test(x.name) && x.max_value != null);
    if (p) return Number(p.max_value);
  }
  const env = Number(process.env.LAB_MOISTURE_MAX_PCT);
  return Number.isFinite(env) && env > 0 ? env : null;
}

async function loadConfig(db, stage, refId) {
  const [[cfg]] = await db.query('SELECT * FROM lab_test_configs WHERE stage = ? AND ref_id = ? AND is_active = 1', [stage, refId]);
  if (!cfg) return null;
  const [params] = await db.query('SELECT * FROM lab_test_parameters WHERE config_id = ? AND is_active = 1 ORDER BY sort_order, id', [cfg.id]);
  return { cfg, params };
}

// Raw material needs a pre-GRN test only when its Material Master id is configured (stage RAW_MATERIAL, required, active).
async function requiresRawTest(db, materialId) {
  if (!materialId) return false;
  const [[r]] = await db.query(
    `SELECT (SELECT COUNT(*) FROM lab_material_tests WHERE material_id = ? AND is_available = 1)
          + (SELECT COUNT(*) FROM lab_test_configs WHERE stage = 'RAW_MATERIAL' AND ref_id = ? AND is_required = 1 AND is_active = 1) AS n`, [materialId, materialId]);
  return Number(r.n) > 0;
}

function cleanConfig(body, stage) {
  const params = Array.isArray(body.parameters) ? body.parameters : [];
  if (params.length > 50) throw new AppError('Too many parameters (maximum 50)');
  const list = params.map((p, i) => {
    const name = v.reqStr(p.name, `Parameter ${i + 1}: name`, 100);
    const min = optNum(p.min_value, `${name}: minimum`, { max: 99999999 });
    const max = optNum(p.max_value, `${name}: maximum`, { max: 99999999 });
    if (min != null && max != null && min > max) throw new AppError(`${name}: minimum cannot be more than maximum`);
    return { name, unit: v.optStr(p.unit, `${name}: unit`, 20), target: optNum(p.target_value, `${name}: target`, { max: 99999999 }), min, max, sort: i + 1 };
  });
  return {
    is_required: stage === 'FINISHED_PRODUCT' ? 1 : (body.is_required === false || body.is_required === 0 || body.is_required === '0' ? 0 : 1),
    sample_weight_g: optNum(body.sample_weight_g, 'Sample weight', { max: 100000 }),
    temperature_c: optNum(body.temperature_c, 'Temperature', { max: 5000 }),
    duration_min: optNum(body.duration_min, 'Test duration', { max: 100000 }),
    notes: v.optStr(body.notes, 'Notes', 255),
    is_active: body.is_active === false || body.is_active === 0 || body.is_active === '0' ? 0 : 1,
    list,
  };
}

async function writeParams(conn, configId, list) {
  // results keep their own copy of target / limits, so the master list can be replaced safely
  await conn.query('DELETE FROM lab_test_parameters WHERE config_id = ?', [configId]);
  for (const p of list) {
    await conn.query('INSERT INTO lab_test_parameters (config_id, name, unit, target_value, min_value, max_value, sort_order) VALUES (?,?,?,?,?,?,?)',
      [configId, p.name, p.unit, p.target, p.min, p.max, p.sort]);
  }
}

async function getConfig(idRaw, db = pool) {
  const id = v.toId(idRaw, 'configuration');
  const [[c]] = await db.query(
    `SELECT c.*, CASE c.stage WHEN 'RAW_MATERIAL' THEN m.material_name ELSE p.product_name END AS ref_name, m.material_code
       FROM lab_test_configs c
       LEFT JOIN materials m ON c.stage = 'RAW_MATERIAL' AND m.id = c.ref_id
       LEFT JOIN product_master p ON c.stage = 'FINISHED_PRODUCT' AND p.id = c.ref_id
      WHERE c.id = ?`, [id]);
  if (!c) throw new AppError('Configuration not found', 404);
  const [params] = await db.query('SELECT * FROM lab_test_parameters WHERE config_id = ? ORDER BY sort_order, id', [id]);
  return { ...c, parameters: params };
}

async function listConfigs(q) {
  const args = [];
  const where = [];
  if (q.stage) {
    where.push('c.stage = ?');
    args.push(P.enumOf(q.stage, STAGES, 'Stage'));
  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT c.*,
            CASE c.stage WHEN 'RAW_MATERIAL' THEN m.material_name ELSE p.product_name END AS ref_name,
            m.material_code,
            (SELECT COUNT(*) FROM lab_test_parameters x WHERE x.config_id = c.id AND x.is_active = 1) AS parameter_count
       FROM lab_test_configs c
       LEFT JOIN materials m ON c.stage = 'RAW_MATERIAL' AND m.id = c.ref_id
       LEFT JOIN product_master p ON c.stage = 'FINISHED_PRODUCT' AND p.id = c.ref_id
       ${w}
      ORDER BY c.stage, ref_name`, args);
  return { items: rows };
}

async function createConfig(body, userId, ip) {
  const stage = P.enumOf(body.stage, STAGES, 'Stage');
  const refId = v.toId(body.ref_id, stage === 'RAW_MATERIAL' ? 'material' : 'product');
  const d = cleanConfig(body, stage);
  return withTransaction(async (conn) => {
    const name = await refName(conn, stage, refId);
    let id;
    try {
      const [r] = await conn.query(
        `INSERT INTO lab_test_configs (stage, ref_id, is_required, sample_weight_g, temperature_c, duration_min, notes, is_active, created_by)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [stage, refId, d.is_required, d.sample_weight_g, d.temperature_c, d.duration_min, d.notes, d.is_active, userId]);
      id = r.insertId;
    } catch (e) { dupMsg(e, `${name} already has a lab test configuration. Edit it instead`); }
    await writeParams(conn, id, d.list);
    await audit({ userId, action: 'CREATE', table: 'lab_test_configs', recordId: id, newValues: { stage, ref_id: refId, name, parameters: d.list.length }, ip }, conn);
    return getConfig(id, conn);
  });
}

async function updateConfig(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'configuration');
  return withTransaction(async (conn) => {
    const [[c]] = await conn.query('SELECT * FROM lab_test_configs WHERE id = ? FOR UPDATE', [id]);
    if (!c) throw new AppError('Configuration not found', 404);
    const d = cleanConfig(body, c.stage); // stage / material / product cannot be changed
    await conn.query(
      `UPDATE lab_test_configs SET is_required = ?, sample_weight_g = ?, temperature_c = ?, duration_min = ?, notes = ?, is_active = ? WHERE id = ?`,
      [d.is_required, d.sample_weight_g, d.temperature_c, d.duration_min, d.notes, d.is_active, id]);
    if (Array.isArray(body.parameters)) await writeParams(conn, id, d.list);
    await audit({ userId, action: 'UPDATE', table: 'lab_test_configs', recordId: id, newValues: { is_required: d.is_required, is_active: d.is_active, parameters: d.list.length }, ip }, conn);
    return getConfig(id, conn);
  });
}

/* =============================== Test requirements (admin toggles) =============================== */
// RAW_MATERIAL     PURCHASE_MOISTURE  -> lab_test_configs.is_required (existing config stays the single source)
//                  POST_BATCH_MOISTURE, PRE_SENSORY -> lab_test_requirements
// FINISHED_PRODUCT all flags -> lab_test_requirements
// No row = NOT required, so a material such as Salt is never blocked unless an admin switches a test on.
const REQ_TYPES = {
  RAW_MATERIAL: ['PURCHASE_MOISTURE', 'POST_BATCH_MOISTURE', 'PRE_SENSORY'],
  FINISHED_PRODUCT: ['MOISTURE', 'POST_SENSORY', 'SIEVE', 'BULK_DENSITY', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'],
};
const flag = (x, label) => {
  if ([true, 1, '1', 'true'].includes(x)) return 1;
  if ([false, 0, '0', 'false'].includes(x)) return 0;
  throw new AppError(`${label} must be true or false`);
};

async function requirementsOf(db, stage, refId) {
  const types = REQ_TYPES[stage];
  if (!types) throw new AppError('Unknown stage');
  const out = Object.fromEntries(types.map((t) => [t, false]));
  if (!refId) return out;
  const [rows] = await db.query('SELECT test_type, is_required FROM lab_test_requirements WHERE stage = ? AND ref_id = ?', [stage, refId]);
  rows.forEach((r) => { if (r.test_type in out) out[r.test_type] = Number(r.is_required) === 1; });
  if (stage === 'RAW_MATERIAL') out.PURCHASE_MOISTURE = await requiresRawTest(db, refId);   // config table wins over any seeded row
  return out;
}

async function getRequirements(stageRaw, refIdRaw, db = pool) {
  const stage = P.enumOf(stageRaw, STAGES, 'Stage');
  const refId = v.toId(refIdRaw, stage === 'RAW_MATERIAL' ? 'material' : 'product');
  const name = await refName(db, stage, refId);
  return { stage, ref_id: refId, name, requirements: await requirementsOf(db, stage, refId) };
}

async function setRequirements(stageRaw, refIdRaw, body, userId, ip) {
  const stage = P.enumOf(stageRaw, STAGES, 'Stage');
  const refId = v.toId(refIdRaw, stage === 'RAW_MATERIAL' ? 'material' : 'product');
  const input = body && body.requirements;
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) throw new AppError('Send the requirements to change');
  const changes = Object.entries(input).map(([k, val]) => {
    const type = String(k).toUpperCase();
    if (!REQ_TYPES[stage].includes(type)) throw new AppError(`${k} is not a ${stage === 'RAW_MATERIAL' ? 'material' : 'product'} test requirement`);
    return [type, flag(val, type)];
  });
  return withTransaction(async (conn) => {
    await refName(conn, stage, refId);                                  // 404 when the material / product does not exist
    const before = await requirementsOf(conn, stage, refId);
    for (const [type, on] of changes) {
      if (stage === 'RAW_MATERIAL' && type === 'PURCHASE_MOISTURE') {
        if (on) {
          await conn.query(
            `INSERT INTO lab_test_configs (stage, ref_id, is_required, is_active, created_by) VALUES ('RAW_MATERIAL', ?, 1, 1, ?)
             ON DUPLICATE KEY UPDATE is_required = 1, is_active = 1`, [refId, userId]);
        } else {
          await conn.query("UPDATE lab_test_configs SET is_required = 0 WHERE stage = 'RAW_MATERIAL' AND ref_id = ?", [refId]);
        }
      } else {
        await conn.query(
          `INSERT INTO lab_test_requirements (stage, ref_id, test_type, is_required, updated_by) VALUES (?,?,?,?,?)
           ON DUPLICATE KEY UPDATE is_required = VALUES(is_required), updated_by = VALUES(updated_by)`, [stage, refId, type, on, userId]);
      }
    }
    const after = await requirementsOf(conn, stage, refId);
    await audit({ userId, action: 'UPDATE', table: 'lab_test_requirements', recordId: refId, oldValues: { stage, ...before }, newValues: { stage, ...after }, ip }, conn);
    return getRequirements(stage, refId, conn);
  });
}

async function lookups() {
  const [materials] = await pool.query('SELECT id, material_code, material_name, unit FROM materials WHERE is_active = 1 ORDER BY material_name');
  const [products] = await pool.query('SELECT id, product_name FROM product_master ORDER BY product_name');
  return { materials, products, stages: STAGES, results: RESULTS };
}

/* =============================== Test requests =============================== */
const HEAD = `
  SELECT t.*, DATE_FORMAT(t.started_at, '%Y-%m-%d %H:%i:%s') AS started_s, DATE_FORMAT(t.ended_at, '%Y-%m-%d %H:%i:%s') AS ended_s,
         m.material_code,  m.sku AS material_sku,m.material_name, p.product_name, b.batch_no, b.fp_qc_status, b.current_stage AS batch_stage,
         po.po_number, DATE_FORMAT(po.po_date, '%Y-%m-%d') AS po_date, po.vendor_id, vn.vendor_name, pd.ordered_qty AS po_ordered_qty,
           po.indent_id, im.indent_no, DATE_FORMAT(im.indent_date, '%Y-%m-%d') AS indent_date, im.department AS indent_department, im.purpose AS indent_purpose,

         pd.material_description, pd.unit AS po_unit, tu.full_name AS tested_by_name, au.full_name AS approved_by_name
    FROM lab_tests t
    LEFT JOIN materials m ON m.id = t.material_id
    LEFT JOIN product_master p ON p.id = t.product_id
    LEFT JOIN batch_master b ON b.id = t.batch_id
    LEFT JOIN purchase_order_master po ON po.id = t.po_id
      LEFT JOIN indent_master im ON im.id = po.indent_id

    LEFT JOIN purchase_order_details pd ON pd.id = t.po_detail_id
    LEFT JOIN vendors vn ON vn.id = po.vendor_id
    LEFT JOIN users tu ON tu.id = t.tested_by
    LEFT JOIN users au ON au.id = t.approved_by`;

const shape = (r) => {
  const o = { ...r };
  ['tested_qty', 'consumed_qty', 'sample_weight_g', 'tare_weight_g', 'total_weight_g', 'final_weight_g', 'moisture_pct', 'temperature_c', 'duration_min', 'output_weight', 'qc_approved_qty'].forEach((k) => { o[k] = toNum(r[k]); });
  o.started_at = r.started_s || null;
  o.ended_at = r.ended_s || null;
  delete o.started_s; delete o.ended_s;
  return o;
};


// the lab sample of a received raw material leaves that GRN's own stock lot, once per attempt
const sampleTaken = async (db, t) => Number((await db.query(
  "SELECT COALESCE(SUM(despatch_qty), 0) AS q FROM material_stock_transactions WHERE material_id = ? AND reference_type = 'LAB_SAMPLE' AND reference_no = ?",
  [t.material_id, t.test_no]))[0][0].q);
async function stockLine(db, t) {
  if (t.stage !== 'RAW_MATERIAL' || !t.grn_detail_id) return null;
  const [[l]] = await db.query(
    'SELECT d.id, d.stock_txn_id, g.grn_no, g.po_id, g.vendor_id, m.unit FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN materials m ON m.id = d.material_id WHERE d.id = ?',
    [t.grn_detail_id]);
  return l && l.stock_txn_id ? l : null;
}
// No separate sample entry: the sample weights typed in the tests are deducted from that GRN's stock when the test becomes PASS / FAIL.
async function typedSampleGrams(conn, t) {
  let list;
  if (t.test_mode === 'SELECT') {
    const [comps] = await conn.query('SELECT test_code, inputs_json FROM lab_test_components WHERE test_id = ?', [t.id]);
    list = comps.map((c) => {
      const x = jsonOf(c.inputs_json) || {};
      if (c.test_code === 'MOISTURE') return F.moistureInput(x).raw_g;
      if (c.test_code === 'SIEVE') return sieveParts(x).sieve.sample_g;
      return x.sample_g;
    });
  } else {
    const special = (jsonOf(t.inputs_json) || {}).special || {};
    list = [t.sample_weight_g, ...Object.values(special).map((x) => x && x.sample_g)];
  }
  return list.reduce((sum, g) => sum + (Number(g) > 0 ? Number(g) : 0), 0);
}
async function takeTypedSample(conn, testId, userId) {
  const [[t]] = await conn.query('SELECT * FROM lab_tests WHERE id = ?', [testId]);
  if (!t || !['PASS', 'FAIL'].includes(t.result)) return;
  const l = await stockLine(conn, t);
  if (!l) return;
  const factor = { KG: 0.001, GRAM: 1 }[String(l.unit || '').toUpperCase()];
  if (!factor) return;   // stock not kept by weight: nothing to deduct
  // only what is not deducted yet (saving again never deducts twice)
  const qty = P.r3(P.r3((await typedSampleGrams(conn, t)) * factor) - (await sampleTaken(conn, t)));
  if (!(qty > 0)) return;
  const lots = require('./stockLotService');
  const lot = await lots.lotOfGrnLine(conn, t.grn_detail_id);
  if (!lot) throw new AppError('Stock lot of this GRN was not found', 409);
  await lots.consumeSample(conn, lot.id, qty);
  await require('./stockService').postTxn(conn, {
    material_id: t.material_id, direction: 'OUT', txn_type: 'LAB_SAMPLE_CONSUMPTION', qty, txn_date: v.date(null), issue_type: 'SAMPLE',
    purpose: `Lab sample ${t.test_no} (${l.grn_no})`, reference_type: 'LAB_SAMPLE', reference_no: t.test_no,
    po_id: l.po_id, vendor_id: l.vendor_id, grn_no: l.grn_no, grn_detail_id: l.id, entered_by: userId, skip_lot_sync: true,
  });
}
async function takeSample(idRaw, body, userId, ip, user) {
  const id = v.toId(idRaw, 'lab test');
  const grams = v.num(body.grams, 'Sample quantity (g)', { max: 100000 });
  if (!(grams >= 1)) throw new AppError('Sample quantity must be at least 1 g');
  await withTransaction(async (conn) => {
    const [[t]] = await conn.query('SELECT * FROM lab_tests WHERE id = ? FOR UPDATE', [id]);
    if (!t) throw new AppError('Lab test not found', 404);
    await require('./grnQcService').assertLabOpen(conn, t);
    await approvals().assertCanSave(user, await labMods.loadTest(conn, id, true));
    if (!t.is_current || t.approved_at) throw new AppError('This attempt is already closed', 409);
    const l = await stockLine(conn, t);
    if (!l) throw new AppError('This test has no stock entry yet. Approve the Quality Check first', 409);
    if (await sampleTaken(conn, t)) throw new AppError('The sample of this attempt is already taken', 409);
    const factor = { KG: 0.001, GRAM: 1 }[String(l.unit || '').toUpperCase()];
    if (!factor) throw new AppError(`Stock is kept in ${l.unit}; a gram sample cannot be deducted from it`, 409);
    const qty = P.r3(grams * factor);
    const lots = require('./stockLotService');
    const lot = await lots.lotOfGrnLine(conn, t.grn_detail_id);
    if (!lot) throw new AppError('Stock lot of this GRN was not found', 409);
    await lots.consumeSample(conn, lot.id, qty);
    await require('./stockService').postTxn(conn, {
      material_id: t.material_id, direction: 'OUT', txn_type: 'LAB_SAMPLE_CONSUMPTION', qty, txn_date: v.date(null), issue_type: 'SAMPLE',
      purpose: `Lab sample ${t.test_no} (${l.grn_no})`, reference_type: 'LAB_SAMPLE', reference_no: t.test_no,
      po_id: l.po_id, vendor_id: l.vendor_id, grn_no: l.grn_no, grn_detail_id: l.id, entered_by: userId, skip_lot_sync: true,
    });
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: id, newValues: { sample_from_stock_g: grams }, ip }, conn);
  });
  return get(id);
}

async function get(idRaw, db = pool) {
  const id = v.toId(idRaw, 'lab test');
  const [rows] = await db.query(`${HEAD} WHERE t.id = ?`, [id]);
  if (!rows.length) throw new AppError('Lab test not found', 404);
  const t = shape(rows[0]);
  const [results] = await db.query('SELECT * FROM lab_test_results WHERE test_id = ? ORDER BY id', [id]);
  t.results = results.map((r) => ({ ...r, target_value: toNum(r.target_value), min_value: toNum(r.min_value), max_value: toNum(r.max_value), actual_value: toNum(r.actual_value) }));
  const [hist] = await db.query(
    `SELECT t.id, t.test_no, t.attempt_no, t.result, t.is_current, t.qc_approved_qty, t.created_at,
            DATE_FORMAT(t.started_at, '%Y-%m-%d %H:%i:%s') AS started_at, DATE_FORMAT(t.ended_at, '%Y-%m-%d %H:%i:%s') AS ended_at,
            t.observations, t.selected_tests, tu.full_name AS tested_by_name
       FROM lab_tests t LEFT JOIN users tu ON tu.id = t.tested_by
      WHERE t.root_test_id = ? ORDER BY t.attempt_no`, [t.root_test_id || t.id]);
  t.history = hist.map((h) => ({
  ...h,
  selected_tests: selOf(h.selected_tests),
}));
  if (t.stage === 'FINISHED_PRODUCT' && t.blending_id) {
    const [ing] = await db.query(
      'SELECT ingredient_name, ingredient_weight FROM blending_ingredients WHERE blending_id = ? ORDER BY id', [t.blending_id]);
    t.input_materials = ing.map((i) => ({ name: i.ingredient_name, weight: Number(i.ingredient_weight) }));
  }
    const line = await stockLine(db, t);
    if (line) t.stock_sample = { unit: line.unit, qty: await sampleTaken(db, t) };
    if (t.stage === 'RAW_MATERIAL') {
      t.default_material_code = t.material_sku || t.material_code || null;
    t.selected_tests = selOf(t.selected_tests);
        if (t.test_mode === 'SELECT') {
      const [comps] = await db.query('SELECT * FROM lab_test_components WHERE test_id = ? ORDER BY id', [id]);
      t.components = comps;
      let sel = t.selected_tests;
      if (t.is_current && ['PENDING', 'HOLD'].includes(t.result) && comps.length === 0) {   // not saved yet: show the latest configuration
        const live = await enabledPurchaseTests(db, t.material_id);
        if (live.length) sel = live;
      }
      t.selected_tests = sel;
      t.test_states = (sel || []).map((c) => ({ code: c, label: PT_LABEL[c], state: (comps.find((x) => x.test_code === c) || {}).result || 'PENDING' }));
      t.computed_result = purchaseParentResult(sel, comps);
      t.sieve_rows = (sel || []).some((c) => c === 'SIEVE' || c === 'BULK_DENSITY') ? F.sieveRows(F.MESH_OTHER) : [];
      const sc = comps.find((x) => x.test_code === 'SIEVE');
    t.sieve = (sel || []).includes('SIEVE') ? {
  available: moistureDone(sel, comps),
  ...sieveParts(jsonOf(sc && sc.inputs_json)),
  results: jsonOf(sc && sc.results_json),
} : null;
    }
  }
  return t;
}


async function list(q) {
  const byIndent = q.by_indent === '1' || q.by_indent === 1;   // the tests of one indent come together (newest indent first), 100 at a time
  const { page, limit, offset } = v.paging(byIndent ? { ...q, limit: 100 } : q);

  const where = [];
  const args = [];
  if (q.stage) {
    where.push('t.stage = ?');
    args.push(P.enumOf(q.stage, [...STAGES, 'PRE_BATCH', 'POST_BATCH', 'SAMPLE'], 'Stage'));
  }
  if (q.result) { where.push('t.result = ?'); args.push(P.enumOf(q.result, RESULTS, 'Result')); }
  // approval=WAITING : the Quality Engineer's queue inside the test screens (submitted, not decided)
  if (q.approval === 'WAITING') where.push("t.submit_state = 'SUBMITTED' AND t.approved_at IS NULL");
  if (q.approval === 'DECIDED') where.push('t.submit_state IS NOT NULL AND t.approved_at IS NOT NULL');
  if (q.approval === 'DRAFT') where.push("t.submit_state = 'DRAFT' AND t.approved_at IS NULL");
  if (q.batch_id) { where.push('t.batch_id = ?'); args.push(v.toId(q.batch_id, 'batch')); }
  if (q.po_id) { where.push('t.po_id = ?'); args.push(v.toId(q.po_id, 'PO')); }
  if (!q.history) where.push('t.is_current = 1'); // history=1 lists every attempt
  const s = v.clean(q.search);
  if (s) {
    where.push('(t.test_no LIKE ? OR b.batch_no LIKE ? OR p.product_name LIKE ? OR m.material_name LIKE ? OR po.po_number LIKE ? OR im.indent_no LIKE ?)');
    args.push(...Array(6).fill(`%${s}%`));

  }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM lab_tests t LEFT JOIN materials m ON m.id = t.material_id LEFT JOIN product_master p ON p.id = t.product_id
   LEFT JOIN batch_master b ON b.id = t.batch_id LEFT JOIN purchase_order_master po ON po.id = t.po_id
    LEFT JOIN indent_master im ON im.id = po.indent_id`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(`${HEAD} ${w} ORDER BY ${byIndent ? 'po.indent_id DESC, t.id' : 't.id DESC'} LIMIT ? OFFSET ?`, [...args, limit, offset]);

  const [counts] = await pool.query('SELECT stage, result, COUNT(*) AS n FROM lab_tests WHERE is_current = 1 GROUP BY stage, result');
  const summary = {};
  counts.forEach((c) => { summary[`${c.stage}_${c.result}`] = Number(c.n); });
  const [[wq]] = await pool.query("SELECT stage, COUNT(*) AS n FROM lab_tests WHERE is_current = 1 AND submit_state = 'SUBMITTED' AND approved_at IS NULL AND stage = ? GROUP BY stage",
    [q.stage || 'RAW_MATERIAL']);
  summary.waiting_approval = wq ? Number(wq.n) : 0;
  const S = approvals();
  return { items: rows.map((r) => ({ ...shape(r), approval_status: S.statusOf(r), approval_text: S.STATUS_TEXT[S.statusOf(r)] })), page, limit, total,
    total_pages: Math.max(Math.ceil(total / limit), 1), summary };
}

async function copyParams(conn, testId, params) {
  for (const p of params) {
    await conn.query(
      'INSERT INTO lab_test_results (test_id, parameter_id, name, unit, target_value, min_value, max_value) VALUES (?,?,?,?,?,?,?)',
      [testId, p.parameter_id || p.id || null, p.name, p.unit, p.target_value, p.min_value, p.max_value]);
  }
}

// Called from Blending (same transaction). One current test per batch: a second call returns the existing one.
async function createForBlending(conn, { batch_id, blending_id, user_id }) {
  const key = `FP-${batch_id}`;
  const [ex] = await conn.query('SELECT id FROM lab_tests WHERE active_key = ? FOR UPDATE', [key]);
  if (ex.length) return { id: ex[0].id, existing: true };
  const [[b]] = await conn.query('SELECT id, batch_no, product_id FROM batch_master WHERE id = ? FOR UPDATE', [batch_id]);
  if (!b) throw new AppError('Batch not found', 404);
  const [[bd]] = await conn.query('SELECT output_weight, recipe_id FROM blending_details WHERE id = ?', [blending_id]);
  if (!bd) throw new AppError('Blending entry not found', 404);
  const [[rc]] = await conn.query('SELECT recipe_no, version_no FROM recipe_master WHERE id = ?', [bd.recipe_id]);
  const recipeName = rc ? `${rc.recipe_no}${rc.version_no ? ` v${rc.version_no}` : ''}` : null;
  const conf = await loadConfig(conn, 'FINISHED_PRODUCT', b.product_id); // no configuration = test still happens, parameters are added by the tester
  const no = await nextNumber(conn, 'LABTEST');
  let id;
  try {
    const [r] = await conn.query(
      `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, product_id, batch_id, blending_id, recipe_name, output_weight, tested_qty,
         sample_weight_g, temperature_c, result, active_key, created_by)
       VALUES (?, 'FINISHED_PRODUCT', 1, 1, ?,?,?,?,?,?,?,?, 'PENDING', ?, ?)`,
      [no, b.product_id, b.id, blending_id, recipeName, bd.output_weight, bd.output_weight,
        conf ? conf.cfg.sample_weight_g : null, conf ? conf.cfg.temperature_c : null, key, user_id]);
    id = r.insertId;
  } catch (e) { dupMsg(e, 'A lab test already exists for this batch'); }
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [id, id]);
  if (conf) await copyParams(conn, id, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
  await conn.query("UPDATE batch_master SET fp_qc_status = 'PENDING', fp_qc_approved_kg = NULL WHERE id = ?", [b.id]);
  return { id, test_no: no, existing: false };
}

// A batch that reaches Packing WITHOUT Blending (e.g. Filtering-only materials) still needs the finished-product test and QC.
// Same key (FP-<batch>) as a blended batch: a second call returns the existing test, so no duplicate test is possible.
async function createForFilterOnly(conn, { batch_id, user_id }) {
  const key = `FP-${batch_id}`;
  const [ex] = await conn.query('SELECT id FROM lab_tests WHERE active_key = ? FOR UPDATE', [key]);
  if (ex.length) return { id: ex[0].id, existing: true };
  const [[b]] = await conn.query('SELECT id, batch_no, product_id, recipe_id, current_output_kg FROM batch_master WHERE id = ? FOR UPDATE', [batch_id]);
  if (!b) throw new AppError('Batch not found', 404);
  const [[bl]] = await conn.query("SELECT COUNT(*) AS n FROM blending_details WHERE batch_id = ? AND status = 'COMPLETED'", [batch_id]);
  if (Number(bl.n) > 0) return { skipped: true, reason: 'blended' };           // createForBlending owns this batch
  const out = Number(b.current_output_kg);
  if (!(out > 0)) throw new AppError(`Batch ${b.batch_no} has no quantity to test`, 409);
  const [[rc]] = b.recipe_id ? await conn.query('SELECT recipe_no, version_no FROM recipe_master WHERE id = ?', [b.recipe_id]) : [[null]];
  const recipeName = rc ? `${rc.recipe_no}${rc.version_no ? ` v${rc.version_no}` : ''}` : null;
  const conf = await loadConfig(conn, 'FINISHED_PRODUCT', b.product_id);
  const no = await nextNumber(conn, 'LABTEST');
  let id;
  try {
    const [r] = await conn.query(
      `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, product_id, batch_id, recipe_name, output_weight, tested_qty,
         sample_weight_g, temperature_c, result, active_key, created_by)
       VALUES (?, 'FINISHED_PRODUCT', 1, 1, ?,?,?,?,?,?,?, 'PENDING', ?, ?)`,
      [no, b.product_id, b.id, recipeName, out, out, conf ? conf.cfg.sample_weight_g : null, conf ? conf.cfg.temperature_c : null, key, user_id]);
    id = r.insertId;
  } catch (e) { dupMsg(e, 'A lab test already exists for this batch'); }
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [id, id]);
  if (conf) await copyParams(conn, id, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
  await conn.query("UPDATE batch_master SET fp_qc_status = 'PENDING', fp_qc_approved_kg = NULL WHERE id = ?", [b.id]);
  return { id, test_no: no, existing: false };
}

async function createRawMaterial(body, userId, ip) {
  throw new AppError('A Raw Material Lab Test is now created when the goods are received (GRN)', 409);
  const poDetailId = v.toId(body.po_detail_id, 'PO item');
  const qty = v.num(body.tested_qty, 'Quantity to test', { max: 99999999 });
  if (!(qty > 0)) throw new AppError('Enter the quantity to be tested');
  return withTransaction(async (conn) => {
    const [[pd]] = await conn.query('SELECT * FROM purchase_order_details WHERE id = ? FOR UPDATE', [poDetailId]);
    if (!pd) throw new AppError('PO item not found', 404);
    const [[po]] = await conn.query('SELECT p.id, p.po_number, p.status, i.indent_type FROM purchase_order_master p LEFT JOIN indent_master i ON i.id = p.indent_id WHERE p.id = ? FOR UPDATE', [pd.po_id]);
    if (!P.PO_RECEIVABLE.includes(po.status)) throw new AppError(`PO ${po.po_number} is ${po.status.toLowerCase().replace(/_/g, ' ')}. Lab test can be requested only after the PO is approved`);
    if (!pd.material_id) throw new AppError('This PO item has no material from Material Master');
        if ((await coverIds(conn, [pd.material_id])).size) throw new AppError('Packing covers are not lab tested');
    
    if (po.indent_type !== 'RAW_MATERIAL') throw new AppError('Lab test is only for raw material purchase orders');
    const lines = await orders.loadLines(conn, po.id);
    const line = lines.find((l) => l.id === poDetailId);
    const pending = line ? Number(line.pending_qty) : 0;
    const [[c]] = await conn.query(
      `SELECT COALESCE(SUM(tested_qty - consumed_qty), 0) AS n FROM lab_tests
        WHERE po_detail_id = ? AND is_current = 1 AND result IN ('PENDING','HOLD','RETEST_REQUIRED','PASS')`, [poDetailId]);
    const free = P.r3(pending - Number(c.n));
    if (qty > free + P.EPS) throw new AppError(`Only ${free} ${pd.unit || ''} of this item can still be tested (pending ${pending}, already in test / passed ${P.r3(c.n)})`);
    const conf = await loadConfig(conn, 'RAW_MATERIAL', pd.material_id);
    const no = await nextNumber(conn, 'LABTEST');
    let id;
    try {
      const [r] = await conn.query(
        `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, material_id, po_id, po_detail_id, tested_qty, sample_weight_g, temperature_c,
           result, active_key, created_by, submit_state)
         VALUES (?, 'RAW_MATERIAL', 1, 1, ?,?,?,?,?,?, 'PENDING', ?, ?, 'DRAFT')`,
        [no, pd.material_id, po.id, poDetailId, qty, conf ? conf.cfg.sample_weight_g : null, conf ? conf.cfg.temperature_c : null, `RM-${poDetailId}`, userId]);
      id = r.insertId;
    } catch (e) { dupMsg(e, 'A lab test for this PO item is already open. Finish it (PASS / FAIL) first'); }
    await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [id, id]);
       await applyMode(conn, id, pd.material_id);
    if (conf) await copyParams(conn, id, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
    await audit({ userId, action: 'CREATE', table: 'lab_tests', recordId: id, newValues: { test_no: no, po_id: po.id, po_detail_id: poDetailId, qty }, ip }, conn);
    return get(id, conn);
  });
}

// PO approved -> a lab test is raised for every raw material line whose material is configured as required (full ordered quantity).
// Only materials configured as required (lab_test_configs.is_required = 1) get a test.
// The GRN of that line is allowed only for the PASSED quantity (grnService). A problem here never blocks the PO approval.
// The lab test of a GRN item. Only an UNTOUCHED pre-GRN record is reused; anything already tested stays as history and a new test is made.
async function createForGrnLine(conn, { grnDetailId, poId, poDetailId, materialId, qty, userId }) {
  const [[old]] = await conn.query(
    `SELECT t.id FROM lab_tests t WHERE t.po_detail_id = ? AND t.stage = 'RAW_MATERIAL' AND t.is_current = 1 AND t.grn_detail_id IS NULL
        AND t.result = 'PENDING' AND t.tested_by IS NULL AND t.consumed_qty = 0
        AND NOT EXISTS (SELECT 1 FROM lab_test_components c WHERE c.test_id = t.id) ORDER BY t.id LIMIT 1 FOR UPDATE`, [poDetailId]);
  if (old) {
    await conn.query("UPDATE lab_tests SET grn_detail_id = ?, tested_qty = ?, submit_state = 'DRAFT', active_key = ? WHERE id = ?", [grnDetailId, qty, `RM-GRN-${grnDetailId}`, old.id]);
    await applyMode(conn, old.id, materialId);   // the tests configured in Material Master now
    return old.id;
  }
  const conf = await loadConfig(conn, 'RAW_MATERIAL', materialId);
  const no = await nextNumber(conn, 'LABTEST');
  const [r] = await conn.query(
    `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, material_id, po_id, po_detail_id, grn_detail_id, tested_qty, sample_weight_g, temperature_c,
       result, active_key, created_by, submit_state)
     VALUES (?, 'RAW_MATERIAL', 1, 1, ?,?,?,?,?,?,?, 'PENDING', ?, ?, 'DRAFT')`,
    [no, materialId, poId, poDetailId, grnDetailId, qty, conf ? conf.cfg.sample_weight_g : null, conf ? conf.cfg.temperature_c : null, `RM-GRN-${grnDetailId}`, userId]);
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [r.insertId, r.insertId]);
  await applyMode(conn, r.insertId, materialId);
  if (conf) await copyParams(conn, r.insertId, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
  return r.insertId;
}

async function createForPo(conn, poId, userId, ip) {
  return [];   // tests are now created when the goods are received (createForGrnLine)
  const [[po]] = await conn.query('SELECT p.id, i.indent_type FROM purchase_order_master p LEFT JOIN indent_master i ON i.id = p.indent_id WHERE p.id = ?', [poId]);
  if (!po || po.indent_type !== 'RAW_MATERIAL') return [];
  const [lines] = await conn.query('SELECT id, material_id, ordered_qty FROM purchase_order_details WHERE po_id = ? AND material_id IS NOT NULL ORDER BY id', [poId]);
  const made = [];
  const free = await require('../utils/directFg').labFree(conn, lines.map((l) => l.material_id));
  for (const pd of lines) {
    if (free.has(pd.material_id)) continue;                           // Semiya / Asafoetida / covers: no lab test
    if (!(await requiresRawTest(conn, pd.material_id))) continue;     // purchase moisture is config-only: no config / not required = no test
    const qty = Number(pd.ordered_qty);
    if (!(qty > 0)) continue;
    try {
      const conf = await loadConfig(conn, 'RAW_MATERIAL', pd.material_id);   // optional: only gives the sample weight / parameters
      const no = await nextNumber(conn, 'LABTEST');
      const [r] = await conn.query(
        `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, material_id, po_id, po_detail_id, tested_qty, sample_weight_g, temperature_c,
           result, active_key, created_by, submit_state)
         VALUES (?, 'RAW_MATERIAL', 1, 1, ?,?,?,?,?,?, 'PENDING', ?, ?, 'DRAFT')`,
        [no, pd.material_id, poId, pd.id, qty, conf ? conf.cfg.sample_weight_g : null, conf ? conf.cfg.temperature_c : null, `RM-${pd.id}`, userId]);
      await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [r.insertId, r.insertId]);
       await applyMode(conn, r.insertId, pd.material_id);
      if (conf) await copyParams(conn, r.insertId, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
      await audit({ userId, action: 'CREATE', table: 'lab_tests', recordId: r.insertId, newValues: { test_no: no, po_id: poId, po_detail_id: pd.id, qty, auto: true }, ip }, conn);
      made.push(no);
    } catch (e) { if (e.code !== 'ER_DUP_ENTRY') console.warn(`Lab test for PO item ${pd.id} was not created:`, e.message); }
  }
  return made;
}

/* =============================== Record results =============================== */
async function saveResults(idRaw, body, userId, ip, user = null,guard = null) {
  const id = v.toId(idRaw, 'lab test');
  let toAlert = null;   // test submitted in this save: alert the approvers after the commit
  let before = null;    // result before this save (raw material PASS alert)
  const out = await withTransaction(async (conn) => {
    const [[t]] = await conn.query(
      `SELECT *, DATE_FORMAT(started_at, '%Y-%m-%d %H:%i:%s') AS started_s, DATE_FORMAT(ended_at, '%Y-%m-%d %H:%i:%s') AS ended_s
         FROM lab_tests WHERE id = ? FOR UPDATE`, [id]);
    if (!t) throw new AppError('Lab test not found', 404);
     if (guard) await guard(conn, t);  
    if (t.stage === 'SAMPLE') throw new AppError('Enter this result in the sample test form', 409);
    await require('./grnQcService').assertLabOpen(conn, t);
    if (!t.is_current) throw new AppError('This attempt was replaced by a retest. Open the latest attempt');
    // a pre-batch test that passed but is still waiting for lab approval can still be corrected
    // a raw material test in the approval workflow too (until the Quality Engineer decides it)
    const correctable = (t.stage === 'PRE_BATCH' || (t.stage === 'RAW_MATERIAL' && t.submit_state != null)) && t.result === 'PASS' && !t.approved_at;
    if (!['PENDING', 'HOLD'].includes(t.result) && !correctable) throw new AppError(`Result is already ${t.result.replace(/_/g, ' ')}. Use Retest to test again`);
    const LT = await labMods.loadTest(conn, id, true);
    await approvals().assertCanSave(user, LT);           // right of THIS test's module (Cooking, Moisture, Raw Material ...)
    before = t.result;
    const wasEntered = !!t.tested_by;
    const submitNow = approvals().wantsSubmit(body) && approvals().DECIDED_HERE.includes(t.stage);
    if (t.test_mode === 'SELECT') {                        // new purchase tests: one result per selected test
      await saveSelected(conn, t, body, userId, ip);
      toAlert = await approvals().afterSave(conn, user, id, { submit: submitNow, wasEntered });
      return get(id, conn);
    }
    if (t.stage === 'PRE_BATCH' && t.test_type) {          // Pre-Sensory Cooking / Pre-Sensory Moisture: separate records and approvals
      await savePreSensory(conn, t, body, userId, ip);
      toAlert = await approvals().afterSave(conn, user, id, { submit: submitNow, wasEntered });
      return get(id, conn);
    }
    const has = (k) => body[k] !== undefined;
    const isPre = t.stage === 'PRE_BATCH';   // cooking / sensory check: legacy moisture columns are kept as saved, never edited
    const sample = has('sample_weight_g') ? optNum(body.sample_weight_g, 'Sample weight', { max: 100000 }) : toNum(t.sample_weight_g);
    const tare = has('tare_weight_g') ? optNum(body.tare_weight_g, 'Tare weight', { max: 100000 }) : toNum(t.tare_weight_g);
    // Pre Sensory: sample_weight_g is the cooking sample taken from the lot, so the moisture check has its own weights:
    // empty dish, dish + sample (total) and dish + sample after oven. Other stages: total = tare + sample.
    const total = isPre
      ? (has('total_weight_g') ? optNum(body.total_weight_g, 'Dish + sample weight', { max: 100000 }) : toNum(t.total_weight_g))
      : (tare != null && sample != null ? Math.round((tare + sample) * 1000) / 1000 : null);
    if (isPre && total != null && tare != null && total <= tare) throw new AppError('Dish + sample must be more than the empty dish weight');
    const finalW = has('final_weight_g') ? optNum(body.final_weight_g, 'Final weight', { max: 100000 }) : toNum(t.final_weight_g);
    if (finalW != null && total != null && finalW > total) throw new AppError('Final weight cannot be more than the total weight');
    if (finalW != null && tare != null && finalW < tare) throw new AppError('Weight after oven cannot be less than the empty dish weight');
    // moisture % = (total - final) / moisture sample x 100, worked out here from the weights
    const moistureSample = isPre ? (total != null && tare != null ? total - tare : null) : sample;
    const moisture = total != null && finalW != null && moistureSample > 0 ? Math.round(((total - finalW) / moistureSample) * 10000) / 100 : null;
    const temp = has('temperature_c') ? optNum(body.temperature_c, 'Temperature', { max: 300 }) : toNum(t.temperature_c);
    if (!isPre && sample != null && tare != null && tare > 0 && Math.abs(sample - tare) < 0.0005) {
      throw new AppError('Sample weight is the same as the dish (tare) weight. Check that the dish weight was not typed into the sample field');
    }
    const started = has('started_at') ? dt(body.started_at, 'Test start time') : t.started_s;
    const ended = has('ended_at') ? dt(body.ended_at, 'Test end time') : t.ended_s;
    if (started && ended && ms(ended) < ms(started)) throw new AppError('Test end time cannot be before the start time');
    let duration = has('duration_min') ? optNum(body.duration_min, 'Test duration', { max: 100000 }) : toNum(t.duration_min);
    if (started && ended) duration = Math.round(((ms(ended) - ms(started)) / 60000) * 100) / 100;
    const observations = has('observations') ? v.optStr(body.observations, 'Observations', 500) : t.observations;
    const result = has('result') ? P.enumOf(body.result, RESULTS, 'Result') : t.result;

    // actual values (rows copied from the configuration, or added by the tester)
    const [cur] = await conn.query('SELECT * FROM lab_test_results WHERE test_id = ?', [id]);
    const byId = new Map(cur.map((r) => [r.id, r]));
    for (const x of Array.isArray(body.results) ? body.results : []) {
      const actual = optNum(x.actual_value, 'Actual value', { max: 99999999 });
      if (x.id) {
        const row = byId.get(Number(x.id));
        if (!row) throw new AppError('A result row does not belong to this test');
        await conn.query('UPDATE lab_test_results SET actual_value = ?, is_ok = ? WHERE id = ?', [actual, judge(actual, row.min_value, row.max_value), row.id]);
      } else {
        const name = v.reqStr(x.name, 'Parameter name', 100);
        const min = optNum(x.min_value, `${name}: minimum`, { max: 99999999 });
        const max = optNum(x.max_value, `${name}: maximum`, { max: 99999999 });
        if (min != null && max != null && min > max) throw new AppError(`${name}: minimum cannot be more than maximum`);
        await conn.query(
          'INSERT INTO lab_test_results (test_id, name, unit, target_value, min_value, max_value, actual_value, is_ok) VALUES (?,?,?,?,?,?,?,?)',
          [id, name, v.optStr(x.unit, `${name}: unit`, 20), optNum(x.target_value, `${name}: target`, { max: 99999999 }), min, max, actual, judge(actual, min, max)]);
      }
    }
    // a "Moisture" parameter takes the worked-out value, so it is judged against its limits
    if (moisture != null) {
      for (const row of cur.filter((r) => /moisture/i.test(r.name))) {
        await conn.query('UPDATE lab_test_results SET actual_value = ?, is_ok = ? WHERE id = ?', [moisture, judge(moisture, row.min_value, row.max_value), row.id]);
      }
    }
    const [rows] = await conn.query('SELECT * FROM lab_test_results WHERE test_id = ?', [id]);

    // turmeric / chilli / pepper bought as raw material: curcumin / heat + colour / piperine readings (utils/labSpecial.js)
    let special = { types: [], missing: [] };
    if (t.stage === 'RAW_MATERIAL') {
      const [[m]] = await conn.query('SELECT material_name FROM materials WHERE id = ?', [t.material_id]);
      const types = S.specialTypes(m && m.material_name);
      if (types.length) {
        const saved = typeof t.inputs_json === 'string' ? JSON.parse(t.inputs_json) : t.inputs_json;
        const inputs = has('special') ? body.special : saved && saved.special;
        let out;
        try { out = S.evaluate(types, inputs); } catch (e) { throw new AppError(e.message); }
        special = { types, missing: out.missing };
        await conn.query('UPDATE lab_tests SET inputs_json = ?, results_json = ? WHERE id = ?', [JSON.stringify({ special: inputs || {} }), JSON.stringify(out.results), id]);
      }
    }

    if (!isPre && ['PASS', 'FAIL'].includes(result) && (!started || !ended)) throw new AppError('Enter the test start time and end time');
    if (result === 'PASS') {
      if (!(sample > 0)) throw new AppError('Enter the sample weight before marking PASS');
      if (moisture != null) {
        if (moisture < 0 || moisture > 100) throw new AppError(`Moisture works out to ${moisture}%. Check the dish / sample / final weights`);
        const lim = await moistureLimit(conn, t);
        if (lim != null && moisture > lim + 1e-9) throw new AppError(`Moisture ${moisture}% is above the allowed ${lim}%. It cannot be marked PASS (mark FAIL or HOLD)`);
      }
      if (!isPre) {
        if (rows.some((r) => r.actual_value == null)) throw new AppError('Enter the actual value of every parameter before marking PASS');
        const bad = rows.find((r) => Number(r.is_ok) === 0);
        if (bad) throw new AppError(`${bad.name} is outside its limit. It cannot be marked PASS`);
      }
      if (isPre) {
        const [[pl]] = await conn.query('SELECT recipe_id FROM prebatch_plans WHERE id = ?', [t.plan_id]);
        const rf = await require('./recipeLabService').flagsOf(conn, pl && pl.recipe_id);
        if (moisture == null && require('./prebatchService').moistureNeeded(rf)) throw new AppError('Enter the moisture check weights before marking PASS');
        // one sample per ATTEMPT: a retest must take its own sample from the lot
        const [[smp]] = await conn.query('SELECT id FROM prebatch_samples WHERE lab_test_id = ? LIMIT 1', [t.id]);
        if (!smp) throw new AppError('Take the sample for THIS attempt from the stock lot first (Pre Sensory plan > Confirm sample taken), then record the result', 409);
      }
      if (special.missing.length) throw new AppError(`Enter all the ${special.missing.join(' and ')} readings before marking PASS`);
    }
    // a finished raw-material test no longer blocks a new request for the same PO item
    const key = t.stage === 'RAW_MATERIAL' && ['PASS', 'FAIL'].includes(result) ? null : t.active_key;
    await conn.query(
      `UPDATE lab_tests SET sample_weight_g = ?, tare_weight_g = ?, total_weight_g = ?, final_weight_g = ?, moisture_pct = ?, temperature_c = ?, started_at = ?, ended_at = ?, duration_min = ?, observations = ?,
              result = ?, tested_by = ?, active_key = ? WHERE id = ?`,
      [sample, tare, total, finalW, moisture, temp, started, ended, duration, observations, result, userId, key, id]);
    if (t.stage === 'FINISHED_PRODUCT') {
      await conn.query(
        "UPDATE batch_master SET fp_qc_status = ? WHERE id = ? AND fp_qc_status IN ('NOT_STARTED','PENDING','HOLD','REJECTED')", [FP_STATUS[result], t.batch_id]);
    }
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: id, oldValues: { result: t.result }, newValues: { result, sample, tare, total, final: finalW, moisture, temp, duration }, ip }, conn);
    toAlert = await approvals().afterSave(conn, user, id, { submit: submitNow, wasEntered });
    return get(id, conn);
  });
  if (toAlert) await require('./labNotify').submitted(toAlert, userId);
  // old raw tests (before the approval workflow) still alert GRN QC when they pass; new ones alert on Submit for Approval
  if (out && out.stage === 'RAW_MATERIAL' && out.submit_state == null && out.result === 'PASS' && before !== 'PASS') await require('./labNotify').rawReady(out, userId);
  return out;
}

// Pre-Sensory, new plans: two tests per stock lot, each saved / submitted / approved on its own.
//   COOKING  : manual cooking observations + PASS / FAIL / HOLD. PASS needs the lot's sample (taken once, from Pre Sensory plan).
//   MOISTURE : the standard three weights (labFormulas.moisture). Uses the same lot sample: nothing more leaves the stock.
async function savePreSensory(conn, t, body, userId, ip) {
  const has = (k) => body[k] !== undefined;
  const type = String(t.test_type).toUpperCase();
  const observations = has('observations') ? v.optStr(body.observations, 'Observations', 500) : t.observations;
  const result = has('result') ? P.enumOf(body.result, ['PENDING', 'PASS', 'FAIL', 'HOLD'], 'Result') : t.result;
  const [[smp]] = await conn.query('SELECT id FROM prebatch_samples WHERE plan_id = ? AND lot_id = ? LIMIT 1', [t.plan_id, t.lot_id]);
  if (type === 'COOKING') {
    if (result === 'PASS') {
      if (!String(observations || '').trim()) throw new AppError('Enter the cooking test observations before marking PASS');
      const [[own]] = await conn.query('SELECT id FROM prebatch_samples WHERE lab_test_id = ? LIMIT 1', [t.id]);   // one sample per cooking attempt
      if (!own) throw new AppError('Take the sample for THIS attempt from the stock lot first (Pre Sensory plan > Confirm sample taken), then record the result', 409);
    }
    await conn.query(
      `UPDATE lab_tests SET observations = ?, result = ?, tested_by = ?, started_at = COALESCE(started_at, NOW()), ended_at = IF(? IN ('PASS','FAIL'), NOW(), ended_at),
              submit_state = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ?`, [observations, result, userId, result, t.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { result: t.result }, newValues: { test: 'PRE_SENSORY_COOKING', result, observations }, ip }, conn);
    return;
  }
  // MOISTURE
  const saved = jsonOf(t.inputs_json) || {};
  const raw = F.moistureInput({ ...saved, ...body });
  // drying takes hours: the first two weights can be saved before the dried weight exists. All three are checked once complete, and before PASS / FAIL.
  for (const k of ['tare_g', 'raw_g', 'dried_g']) if (filled(raw[k]) && !(Number(raw[k]) > 0)) throw new AppError('Weights must be numbers more than 0');
  const complete = ['tare_g', 'raw_g', 'dried_g'].every((k) => filled(raw[k]));
  let calc = null;
  if (complete || result === 'PASS' || result === 'FAIL') {
    try { calc = F.moisture(raw); } catch (e) { throw new AppError(e.message); }
  }
  if (result === 'PASS') {
    if (!smp) throw new AppError('Take the lot sample first (Pre Sensory plan > Confirm sample taken), then record the moisture', 409);
    const lim = await moistureLimit(conn, t);
    if (lim != null && calc.moisture_pct > lim + 1e-9) throw new AppError(`Moisture ${calc.moisture_pct}% is above the allowed ${lim}%. It cannot be marked PASS (mark FAIL or HOLD)`);
  }
  await conn.query(
    `UPDATE lab_tests SET inputs_json = ?, results_json = ?, sample_weight_g = ?, tare_weight_g = ?, total_weight_g = ?, final_weight_g = ?, moisture_pct = ?,
            observations = ?, result = ?, tested_by = ?, started_at = COALESCE(started_at, NOW()), ended_at = IF(? IN ('PASS','FAIL'), NOW(), ended_at),
            submit_state = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ?`,
    [JSON.stringify({ tare_g: raw.tare_g ?? null, raw_g: raw.raw_g ?? null, dried_g: raw.dried_g ?? null }), calc ? JSON.stringify(calc) : null,
      calc ? calc.raw_g : t.sample_weight_g, calc ? calc.empty_dish_g : t.tare_weight_g, calc ? calc.tare_g : t.total_weight_g, calc ? calc.dried_g : t.final_weight_g,
      calc ? calc.moisture_pct : null, observations, result, userId, result, t.id]);
  await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { result: t.result, inputs: t.inputs_json }, newValues: { test: 'PRE_SENSORY_MOISTURE', result, ...(calc || {}) }, ip }, conn);
}

// Pre-batching (Pre Sensory) test of ONE stock lot. One current test per lot PER PLAN (active_key PB-<lot>-<plan>), so an old approval never passes a new plan.
// It is a cooking / sensory check: no moisture sheet and no parameters are created.
async function createForLot(conn, { lot_id, plan_id, qty, user_id, test_type = null }) {
  const key = test_type === 'MOISTURE' ? `PBM-${lot_id}-${plan_id}` : `PB-${lot_id}-${plan_id}`;   // one current Cooking and one current Moisture test per lot per plan
  const [ex] = await conn.query('SELECT id FROM lab_tests WHERE active_key = ? FOR UPDATE', [key]);
  if (ex.length) return { id: ex[0].id, existing: true };
  const [[lot]] = await conn.query('SELECT id, material_id FROM stock_lots WHERE id = ?', [lot_id]);
  if (!lot) throw new AppError('Stock lot not found', 404);
  const no = await nextNumber(conn, 'LABTEST');
  let id;
  try {
    const [r] = await conn.query(
      `INSERT INTO lab_tests (test_no, stage, test_type, submit_state, attempt_no, is_current, material_id, lot_id, plan_id, tested_qty, result, active_key, created_by)
       VALUES (?, 'PRE_BATCH', ?, ?, 1, 1, ?,?,?,?, 'PENDING', ?, ?)`,
      [no, test_type, test_type ? 'DRAFT' : null, lot.material_id, lot_id, plan_id || null, qty, key, user_id]);
    id = r.insertId;
  } catch (e) { dupMsg(e, 'A lab test for this lot is already open'); }
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [id, id]);
  return { id, test_no: no, existing: false };
}

// Post-batching test of ONE batching row (material of a batch). One current test per batching row (active_key BT-<id>).
async function createForBatchDetail(conn, { batch_id, detail, sample_g, user_id }) {
  const key = `BT-${detail.id}`;
  const [ex] = await conn.query('SELECT id FROM lab_tests WHERE active_key = ? FOR UPDATE', [key]);
  if (ex.length) return { id: ex[0].id, existing: true };
  const [[b]] = await conn.query('SELECT id, product_id FROM batch_master WHERE id = ?', [batch_id]);
  if (!b) throw new AppError('Batch not found', 404);
  const conf = await loadConfig(conn, 'RAW_MATERIAL', detail.material_id);
  const no = await nextNumber(conn, 'LABTEST');
  let id;
  try {
    const [r] = await conn.query(
      `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, material_id, product_id, batch_id, batching_detail_id, tested_qty, sample_weight_g, temperature_c, result, active_key, created_by)
       VALUES (?, 'POST_BATCH', 1, 1, ?,?,?,?,?,?,?, 'PENDING', ?, ?)`,
      [no, detail.material_id, b.product_id, batch_id, detail.id, detail.weighed_qty, sample_g, conf ? conf.cfg.temperature_c : null, key, user_id]);
    id = r.insertId;
  } catch (e) { dupMsg(e, 'A lab test for this material already exists'); }
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [id, id]);
  if (conf) await copyParams(conn, id, conf.params.map((p) => ({ parameter_id: p.id, ...p })));
  return { id, test_no: no, existing: false };
}

// Pre Sensory plan save: cooking observations + moisture weights typed in the plan popup go on the lot's test. Result stays PENDING.
async function recordPreSensory(conn, testId, { observations, tare, total, final, moisture = null, userId }) {
  if (!testId) return;
  const [[t]] = await conn.query('SELECT id, test_type, plan_id, lot_id FROM lab_tests WHERE id = ?', [testId]);
  if (t && t.test_type) {   // new plan: separate Cooking and Moisture tests (both stay PENDING / draft; the lab submits them)
    if (observations) await conn.query("UPDATE lab_tests SET observations = ?, tested_by = ?, started_at = COALESCE(started_at, NOW()) WHERE id = ? AND result = 'PENDING'", [observations, userId, t.id]);
    const w = moisture || (total != null ? { tare_g: total, raw_g: tare != null ? Math.round((total - tare) * 1000) / 1000 : undefined, dried_g: final } : null);
    if (w && ['tare_g', 'raw_g', 'dried_g'].every((k) => filled(w[k]))) {
      let c; try { c = F.moisture(w); } catch (e) { throw new AppError(e.message); }
      await conn.query(
        `UPDATE lab_tests SET inputs_json = ?, results_json = ?, sample_weight_g = ?, tare_weight_g = ?, total_weight_g = ?, final_weight_g = ?, moisture_pct = ?, tested_by = ?, started_at = COALESCE(started_at, NOW())
          WHERE stage = 'PRE_BATCH' AND test_type = 'MOISTURE' AND plan_id = ? AND lot_id = ? AND is_current = 1 AND result = 'PENDING'`,
        [JSON.stringify({ tare_g: w.tare_g, raw_g: w.raw_g, dried_g: w.dried_g }), JSON.stringify(c), c.raw_g, c.empty_dish_g, c.tare_g, c.dried_g, c.moisture_pct, userId, t.plan_id, t.lot_id]);
    }
    return;
  }
  // old plan: one combined test (unchanged)
  const sets = []; const args = [];
  if (observations) { sets.push('observations = ?'); args.push(observations); }
  if (tare != null) { sets.push('tare_weight_g = ?'); args.push(tare); }
  if (total != null) { sets.push('total_weight_g = ?'); args.push(total); }
  if (final != null) { sets.push('final_weight_g = ?'); args.push(final); }
  if (tare != null && total != null && final != null && total > tare) {
    sets.push('moisture_pct = ?'); args.push(Math.round(((total - final) / (total - tare)) * 10000) / 100);
  }
  if (!sets.length) return;
  sets.push('tested_by = ?', "started_at = COALESCE(started_at, NOW())"); args.push(userId);
  await conn.query(`UPDATE lab_tests SET ${sets.join(', ')} WHERE id = ? AND stage = 'PRE_BATCH' AND result = 'PENDING'`, [...args, testId]);
}

/* =============================== Retest (new attempt) =============================== */
async function retest(idRaw, body, userId, ip, user = null) {
  const id = v.toId(idRaw, 'lab test');
  const reason = v.optStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const t = await labMods.loadTest(conn, id, true);
    if (!t) throw new AppError('Lab test not found', 404);
    if (user) await approvals().need(user, t, 'edit');   // Retest = Edit right of this test's module
    if (!t.is_current) throw new AppError('This attempt already has a retest');
    await require('./grnQcService').assertLabOpen(conn, t);
    const qcRejected = t.approved_at && Number(t.qc_approved_qty) === 0;
    if (!RETESTABLE.includes(t.result) && !qcRejected) throw new AppError(`A test with result ${t.result.replace(/_/g, ' ')} cannot be retested`);
    const [old] = await conn.query('SELECT * FROM lab_test_results WHERE test_id = ? ORDER BY id', [id]);
    const root = t.root_test_id || t.id;
    const key = t.stage === 'SAMPLE'
      ? `SMP-${t.sample_id}-${t.test_type}`
      : t.stage === 'FINISHED_PRODUCT'
        ? `FP-${t.batch_id}`
        : t.stage === 'POST_BATCH'
          ? `BT-${t.batching_detail_id}`
          : t.stage === 'PRE_BATCH'
            ? (String(t.test_type || '').toUpperCase() === 'MOISTURE' ? `PBM-${t.lot_id}-${t.plan_id}` : `PB-${t.lot_id}-${t.plan_id}`)
            : t.grn_detail_id ? `RM-GRN-${t.grn_detail_id}` : `RM-${t.po_detail_id}`;
    await conn.query('UPDATE lab_tests SET is_current = 0, active_key = NULL WHERE id = ?', [id]); // old attempt stays as it is
    const no = await nextNumber(conn, 'LABTEST');
    let nid;
    try {
      const [r] = await conn.query(
        `INSERT INTO lab_tests (
           test_no, stage, root_test_id, attempt_no, is_current,
           material_id, po_id, po_detail_id, lot_id, plan_id,
           batching_detail_id, product_id, batch_id, blending_id,
           sample_id, test_type,
           recipe_name, output_weight, tested_qty, sample_weight_g,
           temperature_c, result, active_key, created_by
         )
         VALUES (?,?,?,?,1,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'PENDING', ?, ?)`,
        [
          no, t.stage, root, t.attempt_no + 1,
          t.material_id, t.po_id, t.po_detail_id, t.lot_id,
          t.plan_id, t.batching_detail_id, t.product_id,
          t.batch_id, t.blending_id,
          t.sample_id, t.test_type,
          t.recipe_name, t.output_weight, t.tested_qty,
          t.sample_weight_g, t.temperature_c, key, userId,
        ]);
      nid = r.insertId;
    } catch (e) { dupMsg(e, 'Another lab test for this item is already open. Finish it first'); }
if (t.grn_detail_id) await conn.query('UPDATE lab_tests SET grn_detail_id = ? WHERE id = ?', [t.grn_detail_id, nid]);
    if (t.stage === 'RAW_MATERIAL') {
  // Carry the manually saved Material Code into the new attempt
  const [[pc]] = await conn.query(
    'SELECT actual_material_code FROM lab_tests WHERE id = ?',
    [id]
  );

  if (pc && pc.actual_material_code) {
    await conn.query(
      'UPDATE lab_tests SET actual_material_code = ? WHERE id = ?',
      [pc.actual_material_code, nid]
    );
  }
}
    // tests in the approval workflow start the new attempt as a draft; the old attempt keeps its history
    if (t.submit_state != null || t.test_type) await conn.query("UPDATE lab_tests SET submit_state = 'DRAFT' WHERE id = ?", [nid]);
    if (user) await approvals().logEvent(conn, t, 'RETEST', userId, { remarks: reason });
    if (t.stage !== 'SAMPLE') {
      await copyParams(conn, nid, old);
    }
       if (t.test_mode) {
      const live = await enabledPurchaseTests(conn, t.material_id);
      const keep = live.length ? live : selOf(t.selected_tests);
      await conn.query('UPDATE lab_tests SET test_mode = ?, selected_tests = ? WHERE id = ?', [t.test_mode, keep == null ? null : JSON.stringify(keep), nid]);
    
    }

    if (t.stage === 'FINISHED_PRODUCT') {
      await conn.query("UPDATE batch_master SET fp_qc_status = 'PENDING', fp_qc_approved_kg = NULL WHERE id = ? AND fp_qc_status IN ('REJECTED','HOLD','PENDING')", [t.batch_id]);
    }
    await audit({ userId, action: 'CREATE', table: 'lab_tests', recordId: nid, newValues: { test_no: no, retest_of: id, attempt_no: t.attempt_no + 1, reason }, ip }, conn);
    return get(nid, conn);
  });
}
/* =============================== QC approval (finished product) =============================== */

// The finished-product test of a batch has nothing of its own to measure when the after-blending sample tests (Cooking, Moisture, Sieve ...)
// are all PASS and approved: its result follows them, so only the approval (kg) is asked. When the product has its own lab parameters,
// or the batch has no sample tests, the result is still entered by hand. Refuses (409) while a sample test is not approved.
async function passFromSampleTests(conn, t) {
  const samples = require('./labSampleService');
  const [[p]] = await conn.query('SELECT COUNT(*) AS n FROM lab_test_results WHERE test_id = ?', [t.id]);
  if (Number(p.n) > 0) return;
  if (!(await samples.requiredBlendTests(conn, t.product_id, t.batch_id)).length) return;
  await samples.assertBlendTestsDone(conn, t.batch_id);
  const [[x]] = await conn.query(
    `SELECT COALESCE(SUM((SELECT SUM(c.sample_g) FROM lab_sample_consumption c WHERE c.lab_test_id = s.id)), 0) AS used_g, MIN(COALESCE(s.started_at, s.created_at)) AS st,
            MAX(COALESCE(s.approved_at, s.created_at)) AS en, SUBSTRING_INDEX(GROUP_CONCAT(s.tested_by ORDER BY s.id DESC), ',', 1) AS tester
       FROM lab_tests s JOIN lab_samples ls ON ls.id = s.sample_id WHERE ls.stage = 'POST_BLEND' AND ls.batch_id = ? AND s.is_current = 1`, [t.batch_id]);
  await conn.query(
    `UPDATE lab_tests SET result = 'PASS', sample_weight_g = COALESCE(sample_weight_g, NULLIF(?, 0)), started_at = COALESCE(started_at, ?), ended_at = COALESCE(ended_at, GREATEST(?, COALESCE(started_at, ?))), tested_by = COALESCE(tested_by, ?),
            observations = COALESCE(NULLIF(observations, ''), 'From the approved after-blending sample tests') WHERE id = ?`, [x.used_g, x.st, x.en, x.st, x.tester || null, t.id]);
  await conn.query("UPDATE batch_master SET fp_qc_status = 'PENDING' WHERE id = ? AND fp_qc_status IN ('NOT_STARTED','PENDING')", [t.batch_id]);
  t.result = 'PASS';
}

/* =============================== QC approval (finished product) =============================== */
async function qcLock(conn, idRaw) {
  const id = v.toId(idRaw, 'lab test');
  const [[t]] = await conn.query('SELECT * FROM lab_tests WHERE id = ? FOR UPDATE', [id]);
  if (!t) throw new AppError('Lab test not found', 404);
  if (t.stage !== 'FINISHED_PRODUCT') throw new AppError('Raw material QC approval is done on the GRN, not here');
  if (!t.is_current) throw new AppError('This attempt was replaced by a retest');
  if (t.result === 'PENDING' && !t.approved_at) await passFromSampleTests(conn, t);
  if (t.result !== 'PASS') throw new AppError(`QC can decide only after the lab result is PASS (now ${t.result.replace(/_/g, ' ')})`);
  if (t.approved_at) throw new AppError('QC has already decided on this test', 409);
  const [[b]] = await conn.query('SELECT id, batch_no, fp_qc_status FROM batch_master WHERE id = ? FOR UPDATE', [t.batch_id]);
  if (!b || b.fp_qc_status !== 'PENDING') throw new AppError('This batch is not waiting for QC approval');
  return { id, t, b };
}

async function qcApprove(idRaw, body, userId, ip) {
  return withTransaction(async (conn) => {
    const { id, t, b } = await qcLock(conn, idRaw);
    await require('./labSampleService').assertBlendTestsDone(conn, t.batch_id);
    const out = Number(t.output_weight);
    const qty = P.r3(body.approved_qty === undefined || body.approved_qty === '' ? out : v.num(body.approved_qty, 'Approved quantity', { max: 99999999 }));
    if (!(qty > 0)) throw new AppError('Approved quantity must be more than zero. Use Reject to refuse the batch');
    if (qty > out + P.EPS) throw new AppError(`Approved quantity cannot be more than the blended output (${out} kg)`);
    const status = qty >= out - P.EPS ? 'APPROVED' : 'PARTIAL';
    const remarks = v.optStr(body.remarks, 'Remarks', 255);
    await conn.query('UPDATE lab_tests SET approved_by = ?, approved_at = NOW(), qc_approved_qty = ?, qc_remarks = ? WHERE id = ?', [userId, qty, remarks, id]);
    // approved batches move on to Packing (or complete, when the recipe has no Packing)
    const [[bm]] = await conn.query('SELECT recipe_id, lab_snapshot FROM batch_master WHERE id = ?', [b.id]);
    const after = !bm.lab_snapshot || (await require('../utils/finalLab').packTicked(conn, bm)) ? 'PACKING' : 'COMPLETED';
    await conn.query(
      `UPDATE batch_master SET fp_qc_status = ?, fp_qc_approved_kg = ?, fp_qc_by = ?, fp_qc_at = NOW(), fp_qc_remarks = ?,
              current_stage = IF(current_stage = 'LAB_TESTING', ?, current_stage),
              status = IF(current_stage = 'COMPLETED', 'COMPLETED', status), completed_at = IF(current_stage = 'COMPLETED', NOW(), completed_at)
        WHERE id = ?`, [status, qty, userId, remarks, after, b.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: id, newValues: { qc: status, approved_qty: qty, batch_no: b.batch_no }, ip }, conn);
    return get(id, conn);
  });
}

async function qcReject(idRaw, body, userId, ip) {
  const remarks = v.reqStr(body.remarks, 'Reason', 255);
  return withTransaction(async (conn) => {
    const { id, b } = await qcLock(conn, idRaw);
    await conn.query('UPDATE lab_tests SET approved_by = ?, approved_at = NOW(), qc_approved_qty = 0, qc_remarks = ? WHERE id = ?', [userId, remarks, id]);
    await conn.query("UPDATE batch_master SET fp_qc_status = 'REJECTED', fp_qc_approved_kg = 0, fp_qc_by = ?, fp_qc_at = NOW(), fp_qc_remarks = ? WHERE id = ?", [userId, remarks, b.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: id, newValues: { qc: 'REJECTED', remarks, batch_no: b.batch_no }, ip }, conn);
    return get(id, conn);
  });
}
// Parent result of a SELECT-mode purchase test. ONLY the tests selected for THIS test count.
// Unselected tests are never read here, and the list of available tests is never used for approval.
function purchaseParentResult(selected, components) {
  const by = new Map((components || []).map((c) => [c.test_code, c.result]));
  // older tests that still list Bulk Density as its own test: it is now the BD column of the Sieve Test, so it follows the Sieve result
  // (a Bulk Density result already saved on its own is kept as it is)
  const bdOf = () => (['PASS', 'FAIL'].includes(by.get('BULK_DENSITY')) || !(selected || []).includes('SIEVE') ? by.get('BULK_DENSITY') : by.get('SIEVE'));
  const states = (selected || []).map((c) => (c === 'BULK_DENSITY' ? bdOf() : by.get(c)) || 'PENDING');
  if (!states.length) return 'PENDING';
  if (states.includes('FAIL')) return 'FAIL';
  if (states.every((s) => s === 'PASS')) return 'PASS';
  return 'PENDING';
}
// GRN gate for a SELECT-mode purchase test: every test required for it must be PASS (read from the test itself, not from all available tests)
async function assertPurchaseTestsPassed(conn, testId) {
  const [[t]] = await conn.query('SELECT test_no, test_mode, selected_tests FROM lab_tests WHERE id = ?', [testId]);
  if (!t || t.test_mode !== 'SELECT') return;
  const sel = selOf(t.selected_tests);
  const [comps] = await conn.query('SELECT test_code, result FROM lab_test_components WHERE test_id = ?', [testId]);
  if (!sel || !sel.length || purchaseParentResult(sel, comps) !== 'PASS') throw new AppError(`${t.test_no}: every required lab test must be PASS before GRN`, 409);
}

module.exports = { takeSample, takeTypedSample, createForGrnLine, lookups, listConfigs, getConfig, createConfig, updateConfig, list, get, createRawMaterial, createForBlending, createForFilterOnly,
  saveResults, createForLot, retest, qcApprove, qcReject, requiresRawTest, createForBatchDetail, createForPo,
  REQ_TYPES, requirementsOf, moistureLimit, recordPreSensory, getRequirements, setRequirements ,getMaterialTests, setMaterialTests, setSelection, PURCHASE_TESTS,purchaseParentResult,assertPurchaseTestsPassed,calcComponent};