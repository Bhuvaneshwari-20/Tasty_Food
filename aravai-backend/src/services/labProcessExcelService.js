// Excel for the lab tests inside production, the same way as Raw Material Lab Test: download the open tests, fill them, check, import.
//   PRE_SENSORY   Pre Sensory Process: Cooking + Moisture of every lot of the open plans            (one row = one lab test)
//   POST_SENSORY  Post Sensory Process: every test of the after-blending samples                    (one row = one sample)
//   MOISTURE      Moisture Test: post-batch moisture samples                                        (one row = one sample)
// Saving goes through the same functions as the Save buttons (same formulas, rights, stock deduction, history).
// Importing never submits or approves a test. A blank cell never erases a saved value.
const crypto = require('crypto');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const F = require('../utils/labFormulas');
const labMods = require('../utils/labModules');
const approvals = require('./labApprovalService');
const recipeLab = require('./recipeLabService');
const lab = require('./labTestService');
const samples = require('./labSampleService');
const { SHEETS: RAW } = require('./labExcelService');   // same columns and headers as the raw material file

const col = (key, header, note = '') => ({ key, header, note });
const val = (x) => (x === undefined || x === null ? '' : String(x));
const text = (x) => val(x).trim();
const same = (a, b) => a === b || (a !== '' && b !== '' && Number(a) === Number(b));
const jsonOf = (x) => { if (x == null) return null; if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } } return x; };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, x]) => text(x) !== '' || Array.isArray(x)));

const WEIGHTS = [col('tare_g', 'Tare Weight (g)', 'Dish + raw material, before drying'), col('raw_g', 'Raw Material Weight (g)', 'The sample alone'),
  col('dried_g', 'After Drying Tare Weight (g)', 'Dish + dried material')];
const END_COLS = [col('result', 'Result', 'PASS, FAIL, HOLD or blank'), col('observations', 'Observations', 'Max 500')];
const weightsOf = (s) => { const w = F.moistureInput(s); return { tare_g: val(w.tare_g), raw_g: val(w.raw_g), dried_g: val(w.dried_g) }; };

const PROCESS = {
  PRE_SENSORY: { title: 'Pre Sensory Process', stage: null,
    id: [col('id', 'Lab Test ID', 'Do not change'), col('no', 'Test No', 'Do not change'), col('group', 'Plan No', 'Do not change'), col('name', 'Material Name', 'Do not change'), col('lot', 'Lot No', 'Do not change')],
    empty: 'No open Pre Sensory test. Create a Pre Sensory plan first' },
  POST_SENSORY: { title: 'Post Sensory Process', stage: 'POST_BLEND',
    id: [col('id', 'Sample ID', 'Do not change'), col('no', 'Sample No', 'Do not change'), col('group', 'Batch No', 'Do not change'), col('name', 'Product', 'Do not change')],
    empty: 'No open Post Sensory test. Collect a sample on this page first' },
  MOISTURE: { title: 'Moisture Test', stage: 'POST_BATCH',
    id: [col('id', 'Sample ID', 'Do not change'), col('no', 'Sample No', 'Do not change'), col('group', 'Batch No', 'Do not change'), col('name', 'Material Name', 'Do not change')],
    empty: 'No open Moisture Test. Collect a sample on this page first' },
};
const processOf = (x) => { const k = String(x || '').toUpperCase(); if (!PROCESS[k]) throw new AppError('Unknown lab process', 404); return k; };

// sheet of one test type: name, the reading columns and what is already saved
function sheetOf(process, code, { withMoisture = false, meshes = [] } = {}) {
  if (code === 'COOKING') {
    if (process === 'PRE_SENSORY') return { name: 'Cooking', cols: [], values: () => ({}) };
    return { name: 'Cooking', cols: [col('sample_g', 'Powder Cooked (g)', 'Usually 25'), ...(withMoisture ? WEIGHTS : [])],
      values: (s) => ({ sample_g: val(s.sample_g), ...(withMoisture ? weightsOf(s) : {}) }) };
  }
  if (code === 'MOISTURE') {
    if (process === 'PRE_SENSORY') return { name: 'Moisture', cols: WEIGHTS, values: weightsOf };
    return { name: 'Moisture', cols: [...WEIGHTS, col('temperature_c', 'Drying Temperature (°C)', 'Number'), col('started_at', 'Drying Start', 'Text: YYYY-MM-DD HH:mm (end = start + 2 h)')],
      values: (s) => ({ ...weightsOf(s), temperature_c: val(s.temperature_c), started_at: val(s.started_at) }) };
  }
  return { name: RAW[code].name, cols: RAW[code].cols(meshes), values: RAW[code].values };
}
const CODES = { PRE_SENSORY: ['COOKING', 'MOISTURE'], MOISTURE: ['MOISTURE'], POST_SENSORY: ['COOKING', 'MOISTURE', 'SIEVE', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'] };
// the same starting values as the forms (screens/lab/SamplePanel.js DEFAULTS)
const DEFAULTS = { COOKING: { sample_g: '25' }, SIEVE: { sample_g: '500' }, MOISTURE: { temperature_c: '135' }, COLOUR: { sample_g: '0.3' }, CURCUMIN: { sample_g: '0.3', dilution: '250', e1: '1658' }, PIPERINE: { dilution: '25000' } };

const TEST_COLS = `t.id, t.test_no, t.test_type, t.stage, t.result, t.is_current, t.submit_state, t.submitted_by, t.tested_by, t.approved_at, t.qc_approved_qty, t.observations, t.inputs_json, t.results_json,
  t.sample_id, t.material_id, t.product_id, t.batch_id, t.plan_id, t.lot_id, DATE_FORMAT(t.started_at, '%Y-%m-%d %H:%i') AS started_at`;

// why a test cannot take an import (null = it can). The same tests are read-only on the screen.
function lockReason(t) {
  if (!t) return null;                                   // sample test that was never entered
  if (t.approved_at) return Number(t.qc_approved_qty) > 0 ? 'Already approved' : 'Rejected: press Retest to create an editable attempt';
  if (t.submit_state === 'SUBMITTED' || (t.submit_state == null && t.result === 'PASS')) return 'Waiting for approval';
  if (['PENDING', 'HOLD', 'PASS'].includes(t.result)) return null;
  return `Result is ${String(t.result).replace(/_/g, ' ')}: use Retest if it must be tested again`;
}
// changes whenever the test is saved, submitted or decided
const versionOf = (t) => (t ? crypto.createHash('md5').update(JSON.stringify([t.id, t.result, t.submit_state, !!t.approved_at, t.observations, jsonOf(t.inputs_json), t.started_at])).digest('hex') : '');

// every test of the process as it is saved now: [{ key, code, id, no, group, name, lot, t, saved, ... }]
async function load(process, db) {
  if (process === 'PRE_SENSORY') {
    const [rows] = await db.query(
      `SELECT ${TEST_COLS}, p.plan_no, m.material_name, l.lot_no,
              EXISTS (SELECT 1 FROM prebatch_samples x WHERE x.lab_test_id = t.id) AS own_sample,
              EXISTS (SELECT 1 FROM prebatch_samples x WHERE x.plan_id = t.plan_id AND x.lot_id = t.lot_id) AS lot_sample
         FROM lab_tests t JOIN prebatch_plans p ON p.id = t.plan_id LEFT JOIN materials m ON m.id = t.material_id LEFT JOIN stock_lots l ON l.id = t.lot_id
        WHERE t.stage = 'PRE_BATCH' AND t.is_current = 1 AND p.status = 'OPEN' ORDER BY p.id DESC, m.material_name, t.id`);
    return rows.map((t) => {
      const code = String(t.test_type || '').toUpperCase();
      return { key: `${code}:${t.id}`, code, id: t.id, no: t.test_no, group: t.plan_no, name: t.material_name, lot: t.lot_no, t, saved: jsonOf(t.inputs_json) || {},
        sampleTaken: Number(code === 'COOKING' ? t.own_sample : t.lot_sample) === 1, lock: code ? lockReason(t) : 'Old combined test: enter it on the screen' };
    });
  }
  const { stage } = PROCESS[process];
  const [list] = await db.query(
    `SELECT s.id, s.sample_no, s.stage, s.sample_qty_g, s.product_id, s.material_id, s.batch_id, b.batch_no, m.material_name, p.product_name
       FROM lab_samples s JOIN batch_master b ON b.id = s.batch_id LEFT JOIN materials m ON m.id = s.material_id LEFT JOIN product_master p ON p.id = s.product_id
      WHERE s.stage = ? AND b.status IN ('IN_PROGRESS','ON_HOLD') ORDER BY s.id DESC LIMIT 300`, [stage]);
  if (!list.length) return [];
  const [tests] = await db.query(
    `SELECT ${TEST_COLS}, c.sample_g AS used_g FROM lab_tests t LEFT JOIN lab_sample_consumption c ON c.lab_test_id = t.id WHERE t.sample_id IN (?) AND t.is_current = 1`, [list.map((s) => s.id)]);
  const perBatch = new Map(); const out = [];
  for (const s of list) {
    let need = ['MOISTURE']; let raw = need; let moistReq = false;
    if (stage === 'POST_BLEND') {
      if (!perBatch.has(s.batch_id)) {
        const flags = await recipeLab.batchFlags(db, s.batch_id);
        perBatch.set(s.batch_id, { need: await samples.requiredBlendTests(db, s.product_id, s.batch_id), raw: await samples.requiredBlendTests(db, s.product_id, s.batch_id, { raw: true }), moist: !!(flags && flags.POST_SENSORY_MOISTURE) });
      }
      const x = perBatch.get(s.batch_id); need = x.need; raw = x.raw; moistReq = x.moist;
    }
    for (const code of need) {
      const t = tests.find((y) => y.sample_id === s.id && y.test_type === code) || null;
      const saved = { ...DEFAULTS[code], ...(jsonOf(t && t.inputs_json) || {}), ...(t && t.started_at ? { started_at: t.started_at } : {}) };
      out.push({ key: `${code}:${s.id}`, code, id: s.id, no: s.sample_no, group: s.batch_no, name: stage === 'POST_BLEND' ? s.product_name : s.material_name, sample: s, t, saved,
        moistReq: code === 'COOKING' && moistReq, bdReq: code === 'SIEVE' && raw.includes('BULK_DENSITY'),
        lock: CODES[process].includes(code) ? lockReason(t) : 'No Excel sheet for this test: enter it on the screen' });
    }
  }
  return out;
}
const meshRowsOf = async (r) => ((r.saved.rows || []).length ? r.saved.rows : (await samples.sieveDefaults(r.sample.product_id)).rows);

/* =============================== Template =============================== */
// ref (optional) = only one Pre Sensory plan / one sample: the button inside a popup downloads just what is open there
async function template(processRaw, ref = null, db = pool) {
  const process = processOf(processRaw); const P = PROCESS[process];
  const refId = ref == null || ref === '' ? null : v.toId(ref, process === 'PRE_SENSORY' ? 'plan' : 'sample');
  const all = (await load(process, db)).filter((r) => refId == null || refId === Number(process === 'PRE_SENSORY' ? r.t.plan_id : r.id));
  const open = all.filter((r) => !r.lock);
  // approved tests are finished: only the ones a person may wonder about are listed
  const skipped = all.filter((r) => r.lock && r.lock !== 'Already approved').map((r) => ({ test_no: `${r.no}${process === 'POST_SENSORY' ? ` ${r.code.toLowerCase()}` : ''}`, material_name: r.name, reason: r.lock }));
  if (!open.length) throw new AppError(all.length ? `Nothing to fill now, so no Excel file was created. ${skipped.slice(0, 5).map((s) => `${s.test_no}: ${s.reason}`).join('; ') || 'Every test is approved'}` : refId == null ? P.empty : 'Nothing to test here now (the plan or batch is closed)', 409);
  const sheets = [];
  for (const code of CODES[process]) {
    const mine = open.filter((r) => r.code === code);
    if (!mine.length) continue;
    let meshes = [];
    if (code === 'SIEVE') {
      for (const r of mine) r.mesh_rows = await meshRowsOf(r);
      meshes = [...new Set(mine.flatMap((r) => r.mesh_rows.map((m) => Number(m.mesh))))].sort((a, b) => a - b);
    }
    const def = sheetOf(process, code, { withMoisture: mine.some((r) => r.moistReq || text(weightsOf(r.saved).tare_g) !== ''), meshes });
    sheets.push({ code, name: def.name, columns: [...P.id, ...def.cols, ...END_COLS], rows: mine.map((r) => ({
      id: r.id, no: r.no, group: r.group, name: r.name, lot: r.lot, ...def.values(r.saved), ...(r.mesh_rows ? { mesh_rows: r.mesh_rows } : {}),
      result: r.t && r.t.result !== 'PENDING' ? r.t.result : '', observations: (r.t && r.t.observations) || '' })) });
  }
  return { process, title: P.title, name: refId == null ? null : process === 'PRE_SENSORY' ? all[0].group : all[0].no, sheets, meta: open.map((r) => ({ key: r.key, version: versionOf(r.t) })), skipped };
}

/* =============================== Check the file (nothing is saved) =============================== */
const endOf = (s) => { const d = new Date(`${s.replace(' ', 'T')}:00Z`); d.setUTCHours(d.getUTCHours() + 2); return d.toISOString().slice(0, 16).replace('T', ' '); };

// saved readings + changed cells -> the body the form sends, and the calculated result (throws when a reading is missing or wrong)
async function build(process, r, ch) {
  const { submit: _s, result: _r, observations: _o, ...saved } = r.saved;   // the saved form body also holds these
  if (process === 'PRE_SENSORY') {
    if (r.code === 'COOKING') return { body: {}, calc: null };
    const w = clean({ ...weightsOf(saved), ...ch });
    return { body: w, calc: ['tare_g', 'raw_g', 'dried_g'].every((k) => w[k] !== undefined) ? F.moisture(w) : null };   // drying takes hours: two weights may be saved first
  }
  if (r.code === 'MOISTURE') {
    const body = clean({ temperature_c: saved.temperature_c, started_at: saved.started_at, ...weightsOf(saved), ...ch });
    const calc = F.moisture(body);
    if (!body.started_at) throw new Error('Enter the Drying Start (YYYY-MM-DD HH:mm)');
    return { body: { ...body, ended_at: endOf(body.started_at) }, calc };
  }
  const plain = Object.fromEntries(Object.entries(ch).filter(([k]) => !k.startsWith('mesh_') && !k.startsWith('std_')));
  const { empty_dish_g, tar_g, moisture_g, ...rest } = saved;   // eslint-disable-line no-unused-vars
  const body = clean({ ...rest, ...(r.code === 'COOKING' ? weightsOf(saved) : {}), ...plain });
  if (r.code === 'SIEVE') {
    const base = await meshRowsOf(r);
    const unknown = Object.keys(ch).filter((k) => k.startsWith('mesh_') && !base.some((m) => `mesh_${m.mesh}` === k));
    if (unknown.length) throw new Error(`Mesh ${unknown.map((k) => k.slice(5)).join(', ')} is not part of this test`);
    body.rows = base.map((m) => { const g = ch[`mesh_${m.mesh}`]; if (g === undefined) return { ...m }; const { gross_g, tare_g, ...keep } = m; return { ...keep, retained_g: g }; });   // eslint-disable-line no-unused-vars
    const blank = body.rows.filter((m) => text(m.retained_g) === '' && (text(m.gross_g) === '' || text(m.tare_g) === ''));
    if (blank.length) throw new Error(`Enter the retained grams of mesh ${blank.map((m) => m.mesh).join(', ')} (0 when nothing is left on it)`);
  }
  if (r.code === 'PIPERINE') {
    const base = (saved.standard || []).length ? saved.standard : [2, 3, 4, 5, 6].map((ml) => ({ ml: String(ml), absorbance: '' }));
    body.standard = base.map((s) => ({ ...s, absorbance: ch[`std_${s.ml}`] ?? s.absorbance }));
    if (body.standard.some((s) => text(s.absorbance) === '')) throw new Error('Enter the absorbance of every standard');
  }
  return { body, calc: samples.measureCalc(r.code, body) };
}

async function plan(processRaw, body, user, db = pool) {
  const process = processOf(processRaw); const P = PROCESS[process];
  if (String(body.process || '').toUpperCase() !== process) throw new AppError(`This file is not a ${P.title} template. Download the template on this page and fill that one`);
  const meta = new Map((body.meta || []).map((m) => [m.key, m.version]));
  const now = new Map((await load(process, db)).map((r) => [r.key, r]));
  const fileErrors = []; const out = []; const seen = new Set();
  const codeOf = new Map(CODES[process].map((c) => [sheetOf(process, c).name, c]));

  for (const sheet of body.sheets || []) {
    const code = codeOf.get(sheet.name);
    if (!code) { fileErrors.push(`Sheet "${sheet.name}" is not part of the ${P.title} template`); continue; }
    const meshes = sheet.headers.map((h) => /^Mesh (\d+) Retained/.exec(h)).filter(Boolean).map((m) => Number(m[1]));
    const def = sheetOf(process, code, { withMoisture: sheet.headers.includes(WEIGHTS[0].header), meshes });
    const columns = [...P.id, ...def.cols, ...END_COLS];
    const missing = columns.filter((c) => !sheet.headers.includes(c.header));
    if (missing.length) { fileErrors.push(`Sheet "${sheet.name}": column missing - ${missing.map((c) => c.header).join(', ')}`); continue; }
    for (const row of sheet.rows) {
      const cells = Object.fromEntries(columns.map((c) => [c.key, text(row.values[c.header])]));
      const id = Number(cells.id);
      if (!Number.isInteger(id) || id <= 0) { fileErrors.push(`Sheet "${sheet.name}" row ${row.row}: ${P.id[0].header} is missing or invalid`); continue; }
      const key = `${code}:${id}`; const r = now.get(key);
      const rec = { key: `${key}:${row.row}`, test_no: cells.no, material_name: [sheet.name, cells.name, cells.group, cells.lot].filter(Boolean).join(' · '), errors: [], notes: [], tests: [], payload: null };
      out.push(rec);
      const fail = (message) => rec.errors.push({ sheet: sheet.name, row: row.row, message });
      if (seen.has(key)) { fail(`The same ${P.id[0].header} is on this sheet twice`); continue; }
      seen.add(key);
      if (!r || !meta.has(key)) { fail('This row does not belong to this download, or the test is closed now. Download a new template'); continue; }
      if (P.id.some((c) => c.key !== 'id' && cells[c.key] !== text(r[c.key]))) { fail(`${P.id.slice(1).map((c) => c.header).join(', ')} does not match the ${P.id[0].header}`); continue; }

      const exported = def.values(r.saved); const ch = {}; let bad = false;
      for (const c of def.cols) {
        const x = cells[c.key];
        if (x === '' || same(x, val(exported[c.key]))) continue;
        if (c.key === 'started_at') {
          if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(x) || Number.isNaN(Date.parse(x.replace(' ', 'T')))) { fail(`${c.header}: use YYYY-MM-DD HH:mm`); bad = true; continue; }
        } else if (!(Number.isFinite(Number(x)) && Number(x) >= 0)) { fail(`${c.header}: "${x}" is not a valid number`); bad = true; continue; }
        ch[c.key] = x;
      }
      const given = cells.result.toUpperCase(); const oldObs = text(r.t && r.t.observations);
      if (given && !['PASS', 'FAIL', 'HOLD'].includes(given)) { fail('Result must be PASS, FAIL, HOLD or blank'); bad = true; }
      if (cells.observations.length > 500) { fail('Observations can be at most 500 characters'); bad = true; }
      const newResult = given && given !== (r.t && r.t.result) ? given : null;
      const newObs = cells.observations && cells.observations !== oldObs ? cells.observations : null;
      if (bad || (!Object.keys(ch).length && !newResult && !newObs)) continue;                      // nothing typed in this row
      if (r.lock) { fail(r.lock); continue; }
      if (meta.get(key) !== versionOf(r.t)) { fail('This test was saved on screen after the download. Download a new template'); continue; }
      const probe = r.t ? await labMods.loadTest(db, r.t.id) : { stage: 'SAMPLE', sample_stage: P.stage, test_type: code };
      if (!r.t) probe.module = labMods.moduleOf(probe);
      try { await approvals.assertCanSave(user, probe); } catch (e) { fail(e.message); continue; }

      const result = newResult || (r.t && r.t.result) || 'PENDING'; const observations = newObs || oldObs;
      let made;
      try { made = await build(process, r, ch); } catch (e) { fail(e.message); continue; }
      const { calc } = made;
      if (process === 'PRE_SENSORY') {
        if (['PASS', 'FAIL'].includes(result) && code === 'MOISTURE' && !calc) fail(`Enter all three weights before marking ${result}`);
        if (result === 'PASS' && code === 'COOKING' && !observations) fail('Enter the cooking observations before marking PASS');
        if (result === 'PASS' && !r.sampleTaken) fail('Take the sample first (open the plan > Confirm sample taken)');
      } else {
        if (result === 'PENDING') fail('Enter the Result (PASS, FAIL or HOLD)');
        const grams = code === 'MOISTURE' ? calc.sample_g : ['COOKING', 'SIEVE', 'COLOUR', 'CURCUMIN', 'PIPERINE'].includes(code) ? Number(made.body.sample_g) : null;
        if (grams != null && r.t && r.t.used_g != null && Math.abs(Number(r.t.used_g) - grams) > 0.0005) fail(`The sample weight is locked at ${Number(r.t.used_g)} g. Use Retest for a new weight`);
        else if (grams != null && grams > Number(r.sample.sample_qty_g) + 0.0005) fail(`${grams} g is more than the sample collected (${Number(r.sample.sample_qty_g)} g)`);
        if (result === 'PASS' && r.moistReq && !calc.moisture) fail('This recipe needs the Post-Sensory Moisture: enter the three weights before marking PASS');
        if (result === 'PASS' && r.bdReq && calc.bd == null) fail('Enter the BD (Bulk Density) before marking PASS');
      }
      const pct = calc && (calc.moisture ? calc.moisture.moisture_pct : calc.moisture_pct);
      if (result === 'PASS' && pct != null && (process === 'PRE_SENSORY' || code === 'COOKING')) {   // the same two saves check the limit
        const lim = await lab.moistureLimit(db, process === 'PRE_SENSORY' ? r.t : { stage: 'FINISHED_PRODUCT', product_id: r.sample.product_id });
        if (lim != null && pct > lim + 1e-9) fail(`Moisture ${pct}% is above the allowed ${lim}%. It cannot be marked PASS`);
      }
      rec.tests.push({ sheet: sheet.name, result, complete: process !== 'PRE_SENSORY' || code === 'COOKING' || !!calc, ...(pct != null ? { text: `Moisture ${pct} %` } : {}) });
      if (!rec.errors.length) rec.payload = { code, id: r.id, body: { ...made.body, ...(result !== 'PENDING' ? { result } : {}), ...(observations ? { observations } : {}) } };
    }
  }
  return { process, file_errors: fileErrors, records: out };
}
async function preview(process, body, user, db = pool) {
  const p = await plan(process, body, user, db);
  return { file_errors: p.file_errors, records: p.records.map(({ payload, ...r }) => ({ ...r, status: r.errors.length ? 'ERROR' : payload ? 'READY' : 'NO_CHANGE' })) };
}

/* =============================== Import + history =============================== */
async function importFile(processRaw, body, user, ip, db = pool) {
  const p = await plan(processRaw, body, user, db);
  if (p.file_errors.length) throw new AppError(`${p.file_errors.join('. ')}. Nothing was imported`);
  const records = [];
  for (const { payload, ...r } of p.records) {
    const row = { ...r, status: r.errors.length ? 'FAILED' : 'NO_CHANGE' };
    records.push(row);
    if (!payload) continue;
    try {
      if (p.process === 'PRE_SENSORY') await lab.saveResults(payload.id, payload.body, user.id, ip, user);
      else if (payload.code === 'MOISTURE') await samples.saveMoisture(payload.id, payload.body, user.id, ip, user);
      else await samples.saveMeasure(payload.id, payload.code, payload.body, user.id, ip, user);
      row.status = 'IMPORTED';
    } catch (e) {
      if (!(e instanceof AppError)) console.error('Lab process Excel import', payload, e);
      row.status = 'FAILED'; row.errors = [{ sheet: null, row: null, message: e instanceof AppError ? e.message : 'Could not be saved. Try again' }];
    }
  }
  const count = (s) => records.filter((r) => r.status === s).length;
  const status = !count('FAILED') ? 'COMPLETED' : count('IMPORTED') ? 'PARTIAL' : 'FAILED';
  await db.query('INSERT INTO lab_process_excel_uploads (process, file_name, status, imported, failed, unchanged, details, user_id) VALUES (?,?,?,?,?,?,?,?)',
    [p.process, v.clean(body.file_name) ? String(body.file_name).slice(0, 150) : null, status, count('IMPORTED'), count('FAILED'), count('NO_CHANGE'),
      JSON.stringify(records.filter((r) => r.status !== 'NO_CHANGE')), user.id]);
  return { status, file_errors: [], records };
}
async function history(processRaw, db = pool) {
  const [rows] = await db.query(
    `SELECT h.id, h.file_name, h.status, h.imported, h.failed, h.unchanged, u.full_name AS user_name, DATE_FORMAT(h.created_at, '%Y-%m-%d %H:%i') AS at
       FROM lab_process_excel_uploads h LEFT JOIN users u ON u.id = h.user_id WHERE h.process = ? ORDER BY h.id DESC LIMIT 30`, [processOf(processRaw)]);
  return rows;
}

module.exports = { template, preview, importFile, history };
