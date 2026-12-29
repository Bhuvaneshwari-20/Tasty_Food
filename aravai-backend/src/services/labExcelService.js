// Raw Material Lab Test: Excel template data (read only). The column definitions live HERE so that
// the download and the (next step) import use the same keys and headers.
const crypto = require('crypto');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const F = require('../utils/labFormulas');
const labMods = require('../utils/labModules');
const approvals = require('./labApprovalService');
const lab = require('./labTestService');

const jsonOf = (x) => { if (x == null) return null; if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } } return x; };
const val = (x) => (x === undefined || x === null ? '' : String(x));
const col = (key, header, note = '') => ({ key, header, note });

const ID_COLS = [
  col('test_id', 'Lab Test ID', 'Do not change'), col('test_no', 'Test No', 'Do not change'),
  col('po_number', 'PO Number', 'Do not change'), col('material_name', 'Material Name', 'Do not change'),
  col('default_code', 'Default Code (suggestion)', 'Not imported'),
  col('actual_material_code', 'Actual Material Code', 'Max 30. Required for PASS / FAIL. Same on every sheet'),
];
const END_COLS = [col('result', 'Result', 'PASS, FAIL or blank'), col('observations', 'Observations', 'Max 500')];
const fields = (list) => () => list.map(([k, h, n]) => col(k, h, n));
const fromSaved = (keys, defaults = {}) => (saved) => Object.fromEntries(keys.map((k) => [k, val(saved[k] ?? defaults[k])]));
const PIP_ML = [2, 3, 4, 5, 6];
const SIMPLE = (name, list, defaults) => ({ name, cols: fields(list), values: fromSaved(list.map((x) => x[0]), defaults) });

// Defaults are the same as the form (components/lab/SpecialTests.js DEFAULTS).
const SHEETS = {
  MOISTURE: {
    name: 'Moisture',
    cols: fields([['tare_g', 'Tare Weight (g)', 'Dish + raw material'], ['raw_g', 'Raw Material Weight (g)', 'Sample alone'],
      ['dried_g', 'After Drying Tare Weight (g)', 'Dish + dried material'], ['temperature_c', 'Drying Temperature (°C)', 'Number'],
      ['started_at', 'Drying Start', 'Text: YYYY-MM-DD HH:mm (end = start + 2 h)']]),
    values: (saved) => {
      const w = F.moistureInput(saved);
      return { tare_g: val(w.tare_g), raw_g: val(w.raw_g), dried_g: val(w.dried_g), temperature_c: val(saved.temperature_c ?? 135), started_at: val(saved.started_at) };
    },
  },
  SIEVE: {
    name: 'Sieve',   // Sieve + BD stay together
    cols: (meshes) => [col('sample_g', 'Sieve Sample Weight (g)', 'Usually about 500'),
      ...meshes.map((m) => col(`mesh_${m}`, `Mesh ${m} Retained (g)`, 'Grams, 0 or more')), col('bd', 'BD (Bulk Density)', 'More than 0')],
    values: (saved) => {
      const sv = saved.sieve || saved;                      // older records saved { sample_g, rows }
      const out = { sample_g: val(sv.sample_g), bd: val(saved.bd) };
      (sv.rows || []).forEach((r) => {
        const pans = val(r.gross_g) !== '' && val(r.tare_g) !== '';
        out[`mesh_${r.mesh}`] = pans ? val(Math.round((r.gross_g - r.tare_g) * 100) / 100) : val(r.retained_g);
      });
      return out;
    },
  },
  COLOUR: SIMPLE('ASTA Colour', [['absorbance', 'Absorbance', ''], ['sample_g', 'Sample (g)', '']], { sample_g: '0.3' }),
  HEAT: SIMPLE('Heat', [['b248', 'B (248 nm)', ''], ['d248', 'D (248 nm)', ''], ['b296', 'B (296 nm)', ''], ['d296', 'D (296 nm)', '']]),
  CURCUMIN: SIMPLE('Curcumin', [['absorbance', 'Absorbance 420 nm', ''], ['dilution', 'Dilution Factor', ''], ['sample_g', 'Sample (g)', ''], ['e1', 'E1% of Curcumin', '']],
    { sample_g: '0.3', dilution: '250', e1: '1658' }),
  PIPERINE: {
    name: 'Piperine',
    cols: fields([...PIP_ML.map((ml) => [`std_${ml}`, `Standard ${ml} ml Absorbance`, '342.5 nm']),
      ['absorbance', 'Sample Absorbance 342.5 nm', ''], ['dilution', 'Dilution Factor', ''], ['sample_g', 'Sample (g)', '']]),
    values: (saved) => ({
      ...Object.fromEntries(PIP_ML.map((ml) => [`std_${ml}`, val((saved.standard || []).find((r) => Number(r.ml) === ml)?.absorbance)])),
      absorbance: val(saved.absorbance), dilution: val(saved.dilution ?? '25000'), sample_g: val(saved.sample_g),
    }),
  },
};

// Why a record cannot take an import (null = it can)
function lockReason(t) {
  if (t.test_mode !== 'SELECT') return 'Old-style test: enter it on the screen';
  if (t.approved_at) return Number(t.qc_approved_qty) > 0 ? 'Already approved' : 'Rejected: press Retest to create an editable attempt';
  if (t.submit_state === 'SUBMITTED') return 'Waiting for Quality Engineer approval';
  if (['PENDING', 'HOLD'].includes(t.result)) return null;
  if (t.result === 'PASS' && t.submit_state != null) return null;
  return `Result is ${t.result}: use Retest if it must be tested again`;
}

async function template(poIdRaw, db = pool) {
  const poId = v.toId(poIdRaw, 'PO');
  const [tests] = await db.query(
    `SELECT t.id, t.test_no, t.result, t.test_mode, t.selected_tests, t.submit_state, t.approved_at, t.qc_approved_qty, t.actual_material_code,
            m.material_name, m.material_code, m.sku AS material_sku, po.po_number
       FROM lab_tests t
       JOIN purchase_order_master po ON po.id = t.po_id
       LEFT JOIN materials m ON m.id = t.material_id
      WHERE t.po_id = ? AND t.stage = 'RAW_MATERIAL' AND t.is_current = 1 AND t.grn_detail_id IS NOT NULL ORDER BY t.id`, [poId]);
  if (!tests.length) throw new AppError('No Raw Material Lab Test found for this PO', 404);

  const [comps] = await db.query(
    `SELECT test_id, test_code, result, inputs_json, observations, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
       FROM lab_test_components WHERE test_id IN (?)`, [tests.map((t) => t.id)]);
  const compOf = (id, code) => comps.find((c) => c.test_id === id && c.test_code === code);

  const skipped = []; const meta = []; const byCode = {};
  for (const t of tests) {
    const reason = lockReason(t);
    if (reason) { skipped.push({ test_id: t.id, test_no: t.test_no, material_name: t.material_name, reason }); continue; }
    // the STORED selection: it is what saveResults accepts
    const selected = (jsonOf(t.selected_tests) || []).filter((c) => c !== 'BULK_DENSITY');
    const versions = {};
    for (const code of selected) {
      if (!SHEETS[code]) { skipped.push({ test_id: t.id, test_no: t.test_no, material_name: t.material_name, reason: `${code}: no Excel columns defined` }); continue; }
      const c = compOf(t.id, code);
      versions[code] = c ? c.updated_at : null;
      (byCode[code] = byCode[code] || []).push({ t, c, saved: jsonOf(c && c.inputs_json) || {} });
    }
    meta.push({ test_id: t.id, actual_material_code: t.actual_material_code || '', versions });
  }
  if (!meta.length) throw new AppError(`No editable Lab Test records for PO ${tests[0].po_number}, so no Excel file was created. ${skipped.map((s) => `${s.test_no}: ${s.reason}`).join('; ')}`, 409);

  const sheets = Object.keys(SHEETS).filter((code) => byCode[code]).map((code) => {
    const def = SHEETS[code];
    const rows = byCode[code].map(({ t, c, saved }) => ({
      test_id: t.id, test_no: t.test_no, po_number: t.po_number, material_name: t.material_name,
      default_code: t.material_sku || t.material_code || '', actual_material_code: t.actual_material_code || '',
      ...def.values(saved),
      // the same mesh rows (size, opening, d) as the screen: used to draw the Sieve form
      ...(code === 'SIEVE' ? { mesh_rows: ((saved.sieve || saved).rows || []).length ? (saved.sieve || saved).rows : F.sieveRows(F.MESH_OTHER) } : {}),
      result: c && c.result !== 'PENDING' ? c.result : '', observations: (c && c.observations) || '',
    }));
    let meshes = [];
    if (code === 'SIEVE') {
      const used = byCode[code].flatMap(({ saved }) => ((saved.sieve || saved).rows || []).map((r) => Number(r.mesh)));
      meshes = [...new Set([...F.sieveRows(F.MESH_OTHER).map((r) => r.mesh), ...used])].sort((a, b) => a - b);
    }
    return { code, name: def.name, columns: [...ID_COLS, ...def.cols(meshes), ...END_COLS], rows };
  });

  return { po_id: poId, po_number: tests[0].po_number, sheets, meta, skipped };
}

/* =============================== Preview (nothing is saved) =============================== */
const text = (x) => val(x).trim();
const same = (a, b) => a === b || (a !== '' && b !== '' && Number(a) === Number(b));
const TEXT_KEYS = ['started_at'];
const endOf = (s) => {
  const d = new Date(`${s.replace(' ', 'T')}:00Z`);
  d.setUTCHours(d.getUTCHours() + 2);
  return d.toISOString().slice(0, 16).replace('T', ' ');
};

// saved inputs + the changed cells -> the same "inputs" the form sends. A blank cell never erases a saved value.
const BUILD = {
  MOISTURE: (saved, ch) => {
    const { empty_dish_g, tar_g, moisture_g, ...rest } = saved;   // eslint-disable-line no-unused-vars
    const w = F.moistureInput(saved);
    const out = { temperature_c: '135', ...rest, tare_g: val(w.tare_g), raw_g: val(w.raw_g), dried_g: val(w.dried_g), ...ch };
    if (ch.started_at) out.ended_at = endOf(ch.started_at);
    return out;
  },
  SIEVE: (saved, ch) => {
    const sv = saved.sieve || saved;
    const base = sv.rows && sv.rows.length ? sv.rows : F.sieveRows(F.MESH_OTHER);
    const unknown = Object.keys(ch).filter((k) => k.startsWith('mesh_') && !base.some((r) => `mesh_${r.mesh}` === k));
    if (unknown.length) throw new Error(`Mesh ${unknown.map((k) => k.slice(5)).join(', ')} is not part of this test`);
    const rows = base.map((r) => {
      const g = ch[`mesh_${r.mesh}`];
      if (g === undefined) return { ...r };
      const { gross_g, tare_g, ...keep } = r;   // eslint-disable-line no-unused-vars
      return { ...keep, retained_g: g };
    });
    const bd = ch.bd !== undefined ? ch.bd : saved.bd;
    return { sieve: { sample_g: ch.sample_g ?? val(sv.sample_g), rows }, ...(val(bd) !== '' ? { bd } : {}) };
  },
  PIPERINE: (saved, ch) => {
    const list = saved.standard && saved.standard.length ? saved.standard : PIP_ML.map((ml) => ({ ml: String(ml), absorbance: '' }));
    const out = { dilution: '25000', ...saved, standard: list.map((r) => ({ ...r, absorbance: ch[`std_${r.ml}`] ?? r.absorbance })) };
    Object.entries(ch).forEach(([k, x]) => { if (!k.startsWith('std_')) out[k] = x; });
    return out;
  },
};
const DEFAULTS = { COLOUR: { sample_g: '0.3' }, CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' } };
const build = (code, saved, ch) => (BUILD[code] ? BUILD[code](saved, ch) : { ...DEFAULTS[code], ...saved, ...ch });

// Checks the whole file and returns, per Lab Test record, the errors and the payload for saveResults.
async function plan(body, user, db = pool) {
  const poId = v.toId(body.po_id, 'PO');
  const meta = new Map((body.meta || []).map((m) => [Number(m.test_id), m]));
  const byName = new Map(Object.entries(SHEETS).map(([code, d]) => [d.name, code]));
  const fileErrors = []; const records = new Map();

  for (const sheet of body.sheets || []) {
    const code = byName.get(sheet.name);
    if (!code) { fileErrors.push(`Sheet "${sheet.name}" is not part of the template`); continue; }
    const meshes = sheet.headers.map((h) => /^Mesh (\d+) Retained/.exec(h)).filter(Boolean).map((m) => Number(m[1]));
    const columns = [...ID_COLS, ...SHEETS[code].cols(meshes), ...END_COLS];
    const missing = columns.filter((c) => !sheet.headers.includes(c.header));
    if (missing.length) { fileErrors.push(`Sheet "${sheet.name}": column missing - ${missing.map((c) => c.header).join(', ')}`); continue; }
    for (const r of sheet.rows) {
      const cells = Object.fromEntries(columns.map((c) => [c.key, text(r.values[c.header])]));
      const id = Number(cells.test_id);
      if (!Number.isInteger(id) || id <= 0) { fileErrors.push(`Sheet "${sheet.name}" row ${r.row}: Lab Test ID is missing or invalid`); continue; }
      if (!records.has(id)) records.set(id, []);
      records.get(id).push({ code, sheet: sheet.name, row: r.row, cells, columns });
    }
  }

  const out = [];
  for (const [id, rows] of records) {
    const rec = { test_id: id, test_no: rows[0].cells.test_no, material_name: rows[0].cells.material_name, errors: [], notes: [], tests: [], payload: null };
    out.push(rec);
    const fail = (x, message) => rec.errors.push({ sheet: x ? x.sheet : null, row: x ? x.row : null, message });
    const [[t]] = await db.query(
      `SELECT t.*, m.material_name, po.po_number FROM lab_tests t
         LEFT JOIN materials m ON m.id = t.material_id LEFT JOIN purchase_order_master po ON po.id = t.po_id WHERE t.id = ?`, [id]);
    const snap = meta.get(id);
    if (!t || t.stage !== 'RAW_MATERIAL' || Number(t.po_id) !== poId || !snap) { fail(rows[0], 'This Lab Test ID does not belong to this download'); continue; }
    const locked = !t.is_current ? 'This attempt was replaced by a retest' : lockReason(t);
    if (locked) { fail(rows[0], locked); continue; }
    try { await approvals.assertCanSave(user, await labMods.loadTest(db, id)); } catch (e) { fail(rows[0], e.message); continue; }

    const [comps] = await db.query(
      `SELECT test_code, result, inputs_json, results_json, observations, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at
         FROM lab_test_components WHERE test_id = ?`, [id]);
    const selected = jsonOf(t.selected_tests) || [];
    const oldCode = t.actual_material_code || '';
    if (oldCode !== (snap.actual_material_code || '') && rows.some((x) => x.cells.actual_material_code && x.cells.actual_material_code !== oldCode)) fail(rows[0], 'Material Code was changed after the download. Download a new template');
    const newCodes = [...new Set(rows.map((x) => x.cells.actual_material_code).filter((c) => c && c !== oldCode))];
    if (newCodes.length > 1) fail(rows[0], `Different Material Codes on the sheets: ${newCodes.join(', ')}`);
    const newCode = newCodes[0];
    if (newCode && newCode.length > 30) fail(rows[0], 'Material code can be at most 30 characters');

    const components = {};
    const seen = new Set();
    for (const x of rows) {
      const { code, cells } = x;
      if (seen.has(code)) { fail(x, 'The same Lab Test ID is on this sheet twice'); continue; }
      seen.add(code);
      if (!selected.includes(code)) { fail(x, `${x.sheet} is not selected for this test`); continue; }
      if (cells.test_no !== t.test_no || cells.po_number !== t.po_number || cells.material_name !== text(t.material_name)) {
        fail(x, 'Test No, PO Number or Material Name does not match the Lab Test ID'); continue;
      }
      const c = comps.find((y) => y.test_code === code);
      const saved = jsonOf(c && c.inputs_json) || {};
      const exported = SHEETS[code].values(saved);
      const changed = {}; let bad = false;
      for (const k of x.columns.slice(ID_COLS.length, -END_COLS.length)) {
        const cell = cells[k.key];
        if (cell === '' || same(cell, val(exported[k.key]))) continue;
        if (k.key === 'started_at') {
          if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(cell) || Number.isNaN(Date.parse(cell.replace(' ', 'T')))) { fail(x, `${k.header}: use YYYY-MM-DD HH:mm`); bad = true; continue; }
        } else if (!TEXT_KEYS.includes(k.key) && !(Number.isFinite(Number(cell)) && Number(cell) >= 0)) {
          fail(x, `${k.header}: "${cell}" is not a valid number`); bad = true; continue;
        }
        changed[k.key] = cell;
      }
      const given = cells.result.toUpperCase();
      if (given && !['PASS', 'FAIL'].includes(given)) { fail(x, 'Result must be PASS, FAIL or blank'); bad = true; }
      if (cells.observations.length > 500) { fail(x, 'Observations can be at most 500 characters'); bad = true; }
      const newResult = given && given !== (c && c.result) ? given : null;
      const newObs = cells.observations && cells.observations !== text(c && c.observations) ? cells.observations : null;
      const outdated = (c ? c.updated_at : null) !== ((snap.versions || {})[code] ?? null);
      if (bad || (!Object.keys(changed).length && !newResult && !newObs)) continue;
      if (outdated) { fail(x, 'This test was saved on screen after the download. Download a new template'); continue; }

      const result = newResult || (c && c.result) || 'PENDING';
      let inputs; let calc;
      try {
        inputs = build(code, saved, changed);
        calc = lab.calcComponent(code, inputs);
      } catch (e) { fail(x, e.message); continue; }
      if (result !== 'PENDING') {
        if (!calc.complete) fail(x, `Enter all the readings before marking ${result}`);
        if (!(newCode || oldCode)) fail(x, 'Enter the Actual Material Code before marking PASS or FAIL');
      }
      if (code === 'MOISTURE' && calc.complete && result === 'PASS') {
        const pct = calc.results.moisture_pct;
        const lim = await lab.moistureLimit(db, t);
        const [params] = await db.query('SELECT name, min_value, max_value FROM lab_test_results WHERE test_id = ?', [id]);
        const outside = params.some((p) => /moisture/i.test(p.name) && ((p.min_value != null && pct < Number(p.min_value)) || (p.max_value != null && pct > Number(p.max_value))));
        if (outside || (lim != null && pct > lim + 1e-9)) fail(x, `Moisture ${pct}% is outside the allowed limit. It cannot be marked PASS`);
      }
      components[code] = { inputs, ...(newResult ? { result: newResult } : {}), ...(newObs ? { observations: newObs } : {}),
        ...(code === 'SIEVE' ? { section: 'SIEVE' } : {}) };
      rec.tests.push({ sheet: x.sheet, result, complete: calc.complete });
    }

    // the server opens Sieve only after Moisture is PASS / FAIL: hold Sieve back so the other tests can still be saved
    if (components.SIEVE && selected.includes('MOISTURE')) {
      const m = comps.find((y) => y.test_code === 'MOISTURE');
      const done = (m && m.results_json && ['PASS', 'FAIL'].includes(m.result)) || (components.MOISTURE && ['PASS', 'FAIL'].includes(components.MOISTURE.result));
      if (!done) {
        delete components.SIEVE;
        rec.tests = rec.tests.filter((y) => y.sheet !== SHEETS.SIEVE.name);
        rec.notes.push('Sieve will not be imported until the Moisture result is PASS or FAIL');
      }
    }
    if (!rec.errors.length && (newCode || Object.keys(components).length)) {
      // what was read now: checked again under the row lock while saving
      rec.seen = { code: oldCode, versions: Object.fromEntries(Object.keys(components).map((c) => [c, (comps.find((y) => y.test_code === c) || {}).updated_at ?? null])) };
      rec.payload = { ...(newCode ? { material_code: newCode } : {}), ...(Object.keys(components).length ? { components } : {}) };
    }
  }
  return { po_id: poId, file_errors: fileErrors, records: out };
}

async function preview(body, user, db = pool) {
  const p = await plan(body, user, db);
  const records = p.records.map(({ payload, seen, ...r }) => ({ ...r, material_code: (payload && payload.material_code) || null,
    status: r.errors.length ? 'ERROR' : payload ? 'READY' : 'NO_CHANGE' }));
  return { file_errors: p.file_errors, records };
}

/* =============================== Import + history =============================== */
// runs inside saveResults' transaction, after the lab_tests row is locked
const guardFor = (seen) => async (conn, t) => {
  const reason = !t.is_current ? 'This attempt was replaced by a retest' : lockReason(t);
  if (reason) throw new AppError(reason, 409);
  const [now] = await conn.query(
    "SELECT test_code, DATE_FORMAT(updated_at, '%Y-%m-%d %H:%i:%s') AS updated_at FROM lab_test_components WHERE test_id = ? FOR UPDATE", [t.id]);
  const moved = Object.entries(seen.versions).some(([c, at]) => ((now.find((y) => y.test_code === c) || {}).updated_at ?? null) !== at);
  if (moved || (t.actual_material_code || '') !== seen.code) throw new AppError('Saved on screen while importing. Upload the file again', 409);
};

// one upload of the same contents at a time; a fully imported file cannot be imported again
async function claim(db, poId, hash, fileName, userId) {
  await db.query("UPDATE lab_excel_imports SET active_hash = NULL, status = 'FAILED' WHERE active_hash = ? AND status = 'RUNNING' AND created_at < NOW() - INTERVAL 10 MINUTE", [hash]);
  try {
    const [r] = await db.query("INSERT INTO lab_excel_imports (po_id, file_name, file_hash, active_hash, status, user_id) VALUES (?,?,?,?,'RUNNING',?)",
      [poId, fileName, hash, hash, userId]);
    return r.insertId;
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw new AppError('This file is already imported (or being imported). See Upload History', 409);
    throw e;
  }
}

async function importFile(body, user, ip, db = pool) {
  const poId = v.toId(body.po_id, 'PO');
  const hash = crypto.createHash('sha256').update(JSON.stringify([poId, body.meta, body.sheets])).digest('hex');
  const logId = await claim(db, poId, hash, String(body.file_name || '').slice(0, 150), user.id);
  const results = []; let fileErrors = [];
  const finish = async (status) => db.query(
    'UPDATE lab_excel_imports SET status = ?, active_hash = ?, details = ? WHERE id = ?',
    [status, status === 'COMPLETED' && !results.some((r) => r.notes.length) ? hash : null, JSON.stringify({ file_errors: fileErrors, records: results }), logId]);
  try {
    const p = await plan(body, user, db);
    fileErrors = p.file_errors;
    for (const r of p.records) {
      const row = { test_id: r.test_id, test_no: r.test_no, material_name: r.material_name, errors: r.errors, notes: r.notes,
        status: r.errors.length ? 'FAILED' : 'NO_CHANGE' };
      results.push(row);
      if (!r.payload) continue;
      try {
        // the same function as the Save buttons: same formulas, audit and history. No "submit", so approval is untouched.
        await lab.saveResults(r.test_id, r.payload, user.id, ip, user, guardFor(r.seen));
        row.status = 'IMPORTED';
      } catch (e) {
        if (!(e instanceof AppError)) console.error('Lab Excel import', r.test_id, e);
        row.status = 'FAILED';
        row.errors = [{ sheet: null, row: null, message: e instanceof AppError ? e.message : 'Could not be saved. Try again' }];
      }
    }
  } catch (e) { await finish('FAILED'); throw e; }
  const failed = results.filter((r) => r.status === 'FAILED').length + fileErrors.length;
  const imported = results.filter((r) => r.status === 'IMPORTED').length;
  const status = !failed ? 'COMPLETED' : imported ? 'PARTIAL' : 'FAILED';
  await finish(status);
  return { status, file_errors: fileErrors, records: results };
}

async function history(db = pool) {
  const [rows] = await db.query(
    `SELECT i.id, po.po_number, i.file_name, i.status, i.details, u.full_name AS user_name, DATE_FORMAT(i.created_at, '%Y-%m-%d %H:%i') AS at
       FROM lab_excel_imports i LEFT JOIN users u ON u.id = i.user_id LEFT JOIN purchase_order_master po ON po.id = i.po_id
      ORDER BY i.id DESC LIMIT 30`);
  return rows.map(({ details, ...r }) => {
    const list = (jsonOf(details) || {}).records || [];
    const count = (s) => list.filter((x) => x.status === s).length;
    return { ...r, imported: count('IMPORTED'), failed: count('FAILED'), unchanged: count('NO_CHANGE') };
  });
}

module.exports = { template, preview, plan, importFile, history, lockReason, SHEETS };