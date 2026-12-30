// Common sample collection for the 3 stages + the moisture test with its (one-time) sample consumption.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const F = require('../utils/labFormulas');
const stock = require('./stockService');

const STAGES = ['PURCHASE', 'POST_BATCH', 'POST_BLEND'];
const EPS = 0.0005;
const r3 = P.r3;
const FACTOR = { KG: 1, GRAM: 1000 };
const dtStr = (x) => { const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(x || '')); return m ? `${m[1]} ${m[2]}:00` : null; };
// Which tests a product needs comes from lab_test_requirements (admin toggles), never from product names.
const PRODUCT_FLAG = { COOKING: 'POST_SENSORY', MOISTURE: 'MOISTURE', SIEVE: 'SIEVE', BULK_DENSITY: 'BULK_DENSITY', COLOUR: 'COLOUR',
  HEAT: 'HEAT', CURCUMIN: 'CURCUMIN', PIPERINE: 'PIPERINE' };
const SPECIFIC = ['HEAT', 'CURCUMIN', 'PIPERINE'];   // product-specific: rejected by the API when the product's flag is off
const labCfg = () => require('./labTestService');    // lazy: avoids a circular import
const recipeLab = require('./recipeLabService');
const labMods = require('../utils/labModules');
const approvals = () => require('./labApprovalService');   // lazy: avoids a circular import
// After-blending tests of a batch: the batch's own recipe snapshot (Recipe Management). Old batches without a snapshot: product flags.
// raw = the configured list. Default: Bulk Density is no separate test when Sieve is also required (it is the BD column of the
// Sieve Test, and the Sieve Test then needs its BD value to PASS). Bulk Density alone (without Sieve) stays a test of its own.
async function requiredBlendTests(db, productId, batchId = null, { raw = false } = {}) {
  const snap = batchId ? await recipeLab.blendTestsOfBatch(db, batchId) : null;
  let list = snap;
  if (!list) {
    const req = await labCfg().requirementsOf(db, 'FINISHED_PRODUCT', productId);
    list = Object.keys(PRODUCT_FLAG).filter((t) => req[PRODUCT_FLAG[t]]);
  }
  if (raw) return list;
  return list.includes('SIEVE') ? list.filter((t) => t !== 'BULK_DENSITY') : list;
}
/* ---------------- sample collection ---------------- */
async function createSample(body, userId, ip) {
  return withTransaction((conn) => createSampleIn(conn, body, userId, ip));
}
// inside the caller's transaction (one sample, or every material of a batch together)
async function createSampleIn(conn, body, userId, ip) {
  const stage = P.enumOf(body.stage, STAGES, 'Stage');
  const qty = v.positive(body.sample_qty_g, 'Sample quantity (grams)', { max: 100000 });
  const when = dtStr(body.collected_at) || v.date(null) + ' 00:00:00';
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  {
    const ref = { grn_detail_id: null, batching_detail_id: null, blending_id: null, batch_id: null, material_id: null, product_id: null };
    if (stage === 'PURCHASE') {
      const [[l]] = await conn.query(
        `SELECT d.id, d.material_id, g.status, g.grn_no FROM grn_details d JOIN grn_master g ON g.id = d.grn_id WHERE d.id = ?`, [v.toId(body.grn_detail_id, 'GRN item')]);
      if (!l || !l.material_id) throw new AppError('GRN item not found', 404);
      if (l.status !== 'POSTED') throw new AppError(`GRN ${l.grn_no} is cancelled`, 409);
      Object.assign(ref, { grn_detail_id: l.id, material_id: l.material_id });
    } else if (stage === 'POST_BATCH') {
      const [[d]] = await conn.query(
        `SELECT bd.id, bd.batch_id, bd.material_id, b.status, b.current_stage, b.batch_no, b.product_id FROM batching_details bd JOIN batch_master b ON b.id = bd.batch_id WHERE bd.id = ?`,
        [v.toId(body.batching_detail_id, 'batching row')]);
      if (!d) throw new AppError('Batching row not found', 404);
      if (d.status === 'CANCELLED' || d.current_stage === 'BATCHING') throw new AppError(`Batch ${d.batch_no}: batching is not completed yet`, 409);
      Object.assign(ref, { batching_detail_id: d.id, batch_id: d.batch_id, material_id: d.material_id, product_id: d.product_id });
        } else if (/^B\d+$/.test(String(body.blending_id || ''))) {   // batch that skipped Blending: sources() sends "B<batch_id>"
      const bId = v.toId(String(body.blending_id).slice(1), 'batch');
      const [[b]] = await conn.query('SELECT id, batch_no, product_id, status, current_stage FROM batch_master WHERE id = ? FOR UPDATE', [bId]);
      if (!b) throw new AppError('Batch not found', 404);
      if (b.status !== 'IN_PROGRESS' || b.current_stage !== 'LAB_TESTING') throw new AppError(`Batch ${b.batch_no} is not waiting for lab testing`, 409);
      const [[bl]] = await conn.query("SELECT COUNT(*) AS n FROM blending_details WHERE batch_id = ? AND status = 'COMPLETED'", [bId]);
      if (Number(bl.n) > 0) throw new AppError(`Batch ${b.batch_no} was blended. Pick the blending entry`, 409);
      const [dup] = await conn.query("SELECT id FROM lab_samples WHERE stage = 'POST_BLEND' AND batch_id = ? AND blending_id IS NULL LIMIT 1", [bId]);
      if (dup.length) throw new AppError(`A sample was already collected for batch ${b.batch_no}`, 409);
      Object.assign(ref, { batch_id: b.id, product_id: b.product_id });
        }
     else {
      const [[bl]] = await conn.query(
        `SELECT bd.id, bd.batch_id, bd.status, b.product_id, b.batch_no FROM blending_details bd JOIN batch_master b ON b.id = bd.batch_id WHERE bd.id = ?`, [v.toId(body.blending_id, 'blending')]);
      if (!bl) throw new AppError('Blending not found', 404);
      if (bl.status !== 'COMPLETED') throw new AppError(`Blending of ${bl.batch_no} is not completed yet`, 409);
      Object.assign(ref, { blending_id: bl.id, batch_id: bl.batch_id, product_id: bl.product_id });
    }
    const no = await nextNumber(conn, 'LABSAMPLE');
    const [r] = await conn.query(
      `INSERT INTO lab_samples (sample_no, stage, grn_detail_id, batching_detail_id, blending_id, batch_id, material_id, product_id, sample_qty_g, collected_by, collected_at, remarks)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [no, stage, ref.grn_detail_id, ref.batching_detail_id, ref.blending_id, ref.batch_id, ref.material_id, ref.product_id, qty, userId, when, remarks]);
    await audit({ userId, action: 'CREATE', table: 'lab_samples', recordId: r.insertId, newValues: { sample_no: no, stage, qty_g: qty, ...ref }, ip }, conn);
    return { id: r.insertId, sample_no: no };
  }
}

// POST /lab-samples/:id/add { add_g } : more powder for an after-blending sample that is too small for its tests.
// Nothing leaves the stock here: every test takes what it uses when it is saved, the rest goes back to blending.
async function addPowder(sampleIdRaw, body, userId, ip) {
  const id = v.toId(sampleIdRaw, 'sample');
  const add = v.positive(body && body.add_g, 'Powder to add (grams)', { max: 100000 });
  return withTransaction(async (conn) => {
    const [[s]] = await conn.query('SELECT * FROM lab_samples WHERE id = ? FOR UPDATE', [id]);
    if (!s) throw new AppError('Sample not found', 404);
    if (s.stage !== 'POST_BLEND') throw new AppError('Powder can be added only to an after-blending sample', 409);
    const [[b]] = await conn.query('SELECT batch_no, status, current_stage, current_output_kg FROM batch_master WHERE id = ? FOR UPDATE', [s.batch_id]);
    if (b.status !== 'IN_PROGRESS' || b.current_stage !== 'LAB_TESTING') throw new AppError(`Batch ${b.batch_no} is not in lab testing now`, 409);
    const [[u]] = await conn.query('SELECT COALESCE(SUM(sample_g), 0) AS g FROM lab_sample_consumption WHERE sample_id = ?', [id]);
    const total = r3(Number(s.sample_qty_g) + add);
    if (total - Number(u.g) > Number(b.current_output_kg) * 1000 + EPS) throw new AppError(`Batch ${b.batch_no} has only ${r3(b.current_output_kg)} kg`, 409);
    await conn.query('UPDATE lab_samples SET sample_qty_g = ? WHERE id = ?', [total, id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_samples', recordId: id, oldValues: { qty_g: Number(s.sample_qty_g) }, newValues: { qty_g: total, added_g: add }, ip }, conn);
    return { id, sample_no: s.sample_no, sample_qty_g: total, left_g: r3(total - Number(u.g)) };
  });
}

/* ---------------- Moisture Test, batch by batch ---------------- */
const POST_BATCH_NEEDED = `((b.lab_snapshot IS NOT NULL AND JSON_VALUE(b.lab_snapshot, '$.POST_BATCH_MOISTURE') = 1)
        OR (b.lab_snapshot IS NULL AND EXISTS (SELECT 1 FROM lab_test_requirements r WHERE r.stage = 'RAW_MATERIAL' AND r.ref_id = d.material_id AND r.test_type = 'POST_BATCH_MOISTURE' AND r.is_required = 1)))`;
// state of one material: its LATEST sample and that sample's current moisture test (the same rule as assertPostBatchApproved)
function moistureState(x) {
  if (!x.sample_id) return 'NOT_COLLECTED';
  if (!x.result || x.result === 'PENDING') return 'TO_TEST';
  if (x.approved_at) return Number(x.qc_approved_qty) > 0 ? 'APPROVED' : 'REJECTED';
  if (x.result === 'FAIL') return 'FAILED';
  if (x.result === 'HOLD') return 'HOLD';
  return x.submit_state === 'DRAFT' ? 'NOT_SENT' : 'WAITING_APPROVAL';
}
// GET /lab-samples/moisture-batches?search&view=open|all&page&limit  -> one row per batch with every material that needs the post-batch moisture test
async function moistureBatches(q = {}) {
  const { page, limit, offset } = v.paging(q);
  const args = [];
  const s = v.clean(q.search);
  const like = s ? 'AND (b.batch_no LIKE ? OR p.product_name LIKE ?)' : '';
  if (s) args.push(`%${s}%`, `%${s}%`);
  const one = q.batch_id ? v.toId(q.batch_id, 'batch') : null;   // one batch, opened on the page: the saved readings too
  if (one) args.push(one);
  const [rows] = await pool.query(
    `SELECT b.id AS batch_id, b.batch_no, DATE_FORMAT(b.production_date, '%Y-%m-%d') AS production_date, b.status AS batch_status, b.current_stage, b.planned_qty_kg, b.product_id, p.product_name,
            r.recipe_no, r.version_no, DATE_FORMAT(b.created_at, '%Y-%m-%d %H:%i') AS created_at, u.full_name AS created_by_name,
            d.id AS batching_detail_id, d.material_id, m.material_name, m.material_code, d.weighed_qty,
            EXISTS (SELECT 1 FROM process_sessions x WHERE x.batch_id = b.id AND x.material_id = d.material_id AND x.status <> 'CANCELLED') AS started,
            (SELECT MAX(z.id) FROM lab_samples z WHERE z.stage = 'POST_BATCH' AND z.batch_id = b.id AND z.material_id = d.material_id) AS sample_id
       FROM batch_master b JOIN product_master p ON p.id = b.product_id JOIN batching_details d ON d.batch_id = b.id JOIN materials m ON m.id = d.material_id
            LEFT JOIN recipe_master r ON r.id = b.recipe_id LEFT JOIN users u ON u.id = b.created_by
      WHERE b.status <> 'CANCELLED' AND b.current_stage <> 'BATCHING' AND ${POST_BATCH_NEEDED} ${like} ${one ? 'AND b.id = ?' : ''}
        AND b.id >= COALESCE((SELECT MIN(t.id) FROM (SELECT id FROM batch_master ORDER BY id DESC LIMIT 500) t), 0)
      ORDER BY b.id DESC, d.id`, args);
  const ids = rows.map((r) => r.sample_id).filter(Boolean);
  const [smp] = ids.length ? await pool.query(
    `SELECT s.id, s.sample_no, s.sample_qty_g, t.result, t.moisture_pct, t.approved_at, t.qc_approved_qty, t.submit_state, t.attempt_no,
            t.id AS test_id, t.inputs_json, t.observations, t.qc_remarks, DATE_FORMAT(t.started_at, '%Y-%m-%d %H:%i') AS started_at, DATE_FORMAT(t.ended_at, '%Y-%m-%d %H:%i') AS ended_at
       FROM lab_samples s LEFT JOIN lab_tests t ON t.sample_id = s.id AND t.test_type = 'MOISTURE' AND t.is_current = 1 WHERE s.id IN (?)`, [ids]) : [[]];
  const byId = new Map(smp.map((x) => [x.id, x]));
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.batch_id)) {
      map.set(r.batch_id, { batch_id: r.batch_id, batch_no: r.batch_no, production_date: r.production_date, status: r.batch_status, current_stage: r.current_stage,
        qty_kg: Number(r.planned_qty_kg), product_id: r.product_id, product_name: r.product_name,
        recipe_no: r.recipe_no, version_no: r.version_no, created_at: r.created_at, created_by_name: r.created_by_name, materials: [] });
    }
    const same = map.get(r.batch_id).materials.find((y) => y.material_id === r.material_id);   // one sample per material, also when it was weighed in two lines
    if (same) { same.weighed_kg = r3(same.weighed_kg + Number(r.weighed_qty)); continue; }
    const x = byId.get(r.sample_id) || {};
    const m = { batching_detail_id: r.batching_detail_id, material_id: r.material_id, material_name: r.material_name, material_code: r.material_code, weighed_kg: Number(r.weighed_qty),
      sample_id: r.sample_id || null, sample_no: x.sample_no || null, sample_qty_g: x.sample_qty_g == null ? null : Number(x.sample_qty_g),
      moisture_pct: x.moisture_pct == null ? null : Number(x.moisture_pct), attempt_no: Number(x.attempt_no) || 1, started: Number(r.started) === 1 };
    m.state = moistureState({ sample_id: r.sample_id, ...x });
    m.can_collect = r.batch_status === 'IN_PROGRESS' || r.batch_status === 'ON_HOLD' ? !m.started && !r.sample_id : false;
    if (one) {
      Object.assign(m, { test_id: x.test_id || null, result: x.result || 'PENDING', inputs: typeof x.inputs_json === 'string' ? JSON.parse(x.inputs_json) : x.inputs_json || null,
        observations: x.observations || '', qc_remarks: x.qc_remarks || '', started_at: x.started_at || null, ended_at: x.ended_at || null });
    }
    map.get(r.batch_id).materials.push(m);
  }
  const all = [...map.values()].map((b) => ({ ...b, total: b.materials.length, approved: b.materials.filter((m) => m.state === 'APPROVED').length }))
    // a finished batch that was never sampled is history, not work
    .filter((b) => b.materials.some((m) => m.sample_id || m.can_collect));
  const isOpen = (b) => b.approved < b.total && b.materials.some((m) => m.can_collect || (m.sample_id && m.state !== 'APPROVED'));
  const open = all.filter(isOpen);
  const list = String(q.view || '') === 'open' ? open : all;
  if (one) {
    if (!all.length) throw new AppError('This batch has no moisture test', 404);
    return all[0];
  }
  return { items: list.slice(offset, offset + limit).map((b) => ({ ...b, open: isOpen(b) })), page, limit, total: list.length, total_pages: Math.max(Math.ceil(list.length / limit), 1), summary: { open: open.length, all: all.length } };
}
// POST /lab-samples/moisture-batches/:batchId/collect  { items: [{ batching_detail_id, sample_qty_g }] }  -> all or nothing
async function collectBatch(batchIdRaw, body, userId, ip) {
  const batchId = v.toId(batchIdRaw, 'batch');
  const items = Array.isArray(body && body.items) ? body.items : [];
  if (!items.length || items.length > 100) throw new AppError('Enter the sample grams for at least one material');
  return withTransaction(async (conn) => {
    const [[b]] = await conn.query('SELECT id, batch_no, status FROM batch_master WHERE id = ? FOR UPDATE', [batchId]);   // two people cannot collect the same batch twice
    if (!b) throw new AppError('Batch not found', 404);
    if (!['IN_PROGRESS', 'ON_HOLD'].includes(b.status)) throw new AppError(`Batch ${b.batch_no} is ${String(b.status).toLowerCase().replace(/_/g, ' ')}`, 409);
    const out = [];
    for (const x of items) {
      const did = v.toId(x && x.batching_detail_id, 'material');
      const [[d]] = await conn.query('SELECT d.batch_id, d.material_id, m.material_name FROM batching_details d JOIN materials m ON m.id = d.material_id WHERE d.id = ?', [did]);
      if (!d || d.batch_id !== batchId) throw new AppError('A material does not belong to this batch');
      const [[old]] = await conn.query("SELECT sample_no FROM lab_samples WHERE stage = 'POST_BATCH' AND batch_id = ? AND material_id = ? LIMIT 1", [batchId, d.material_id]);
      if (old) throw new AppError(`${d.material_name}: sample ${old.sample_no} is already collected. Refresh the page`, 409);
      out.push(await createSampleIn(conn, { stage: 'POST_BATCH', batching_detail_id: did, sample_qty_g: x.sample_qty_g }, userId, ip));
    }
    return { batch_id: batchId, batch_no: b.batch_no, samples: out };
  });
}

/* ---------------- sample consumption (moisture only) ---------------- */
async function consume(conn, { sample, test, grams, userId }) {
  const kg = Math.round((grams / 1000) * 1e6) / 1e6;  
  // a retest dries a new portion: total of all attempts cannot be more than what was collected
  const [[used]] = await conn.query('SELECT COALESCE(SUM(sample_g), 0) AS g FROM lab_sample_consumption WHERE sample_id = ?', [sample.id]);
  if (Number(used.g) + grams > Number(sample.sample_qty_g) + 0.0005) {
    throw new AppError(`Sample ${sample.sample_no}: only ${r3(Number(sample.sample_qty_g) - Number(used.g))} g is left to test`, 409);
  }        // 5.050 g = 0.005050 kg
  let txnId = null; let status = 'POSTED';
  if (sample.stage === 'PURCHASE') {
    const [[l]] = await conn.query('SELECT id, material_id, accepted_qty, stock_txn_id, raw_qc_status, grn_id FROM grn_details WHERE id = ? FOR UPDATE', [sample.grn_detail_id]);
    const [[m]] = await conn.query('SELECT unit FROM materials WHERE id = ?', [l.material_id]);
    const f = FACTOR[String(m.unit).toUpperCase()];
    if (!f) throw new AppError(`Material is stocked in ${m.unit}; a gram sample cannot be deducted from it`, 409);
    const [[g]] = await conn.query('SELECT grn_no, invoice_no, challan_no, po_id, vendor_id FROM grn_master WHERE id = ?', [l.grn_id]);
    if (l.stock_txn_id) {                                      // already in stock: separate OUT transaction
      const r = await stock.postTxn(conn, {
        material_id: l.material_id, direction: 'OUT', txn_type: 'LAB_SAMPLE_CONSUMPTION', qty: Math.round(kg * f * 1e6) / 1e6, txn_date: v.date(null),
        issue_type: 'SAMPLE', purpose: `Moisture sample ${sample.sample_no} (${g.grn_no})`, reference_type: 'LAB_SAMPLE', reference_no: sample.sample_no,
        po_id: g.po_id, vendor_id: g.vendor_id, grn_no: g.grn_no, grn_detail_id: l.id, entered_by: userId,
      });
      txnId = r.txn_id;
    } else {                                                   // not stocked yet (waiting for Final QC): taken off when stock is posted
      if (kg * f > Number(l.accepted_qty) - EPS) throw new AppError('The sample is more than the GRN accepted quantity', 409);
      status = 'NETTED';
    }
  } else if (sample.stage === 'POST_BATCH') {
    const [[d]] = await conn.query('SELECT weighed_qty FROM batching_details WHERE id = ? FOR UPDATE', [sample.batching_detail_id]);
    const [[u]] = await conn.query('SELECT COALESCE(SUM(qty_kg), 0) AS used FROM lab_sample_consumption WHERE batching_detail_id = ?', [sample.batching_detail_id]);
    const [[b]] = await conn.query('SELECT current_output_kg FROM batch_master WHERE id = ? FOR UPDATE', [sample.batch_id]);
    if (kg > Number(d.weighed_qty) - Number(u.used) - EPS / 10 || kg > Number(b.current_output_kg)) throw new AppError('The sample is more than the batched quantity left', 409);
    await conn.query('UPDATE batch_master SET current_output_kg = current_output_kg - ? WHERE id = ?', [kg, sample.batch_id]);
        const [run] = await conn.query("SELECT id FROM process_sessions WHERE batch_id = ? AND material_id = ? AND status <> 'CANCELLED' LIMIT 1", [sample.batch_id, sample.material_id]);
    if (run.length) throw new AppError('Processing already started. The sample cannot be deducted now', 409);
  } else {
    const [[b]] = await conn.query('SELECT current_output_kg, batch_no FROM batch_master WHERE id = ? FOR UPDATE', [sample.batch_id]);
    const [[pk]] = await conn.query("SELECT COALESCE(SUM(total_packing_weight), 0) AS p FROM packing_details WHERE batch_id = ? AND status <> 'CANCELLED'", [sample.batch_id]);
    const [[lm]] = await conn.query('SELECT COALESCE(SUM(quantity_kg), 0) AS k FROM loose_masala WHERE batch_id = ?', [sample.batch_id]);   // kept as remaining masala
    if (kg > Number(b.current_output_kg) - Number(pk.p) - Number(lm.k) - EPS / 10) throw new AppError(`Batch ${b.batch_no}: the sample is more than the unpacked blended quantity`, 409);
    await conn.query('UPDATE batch_master SET current_output_kg = current_output_kg - ? WHERE id = ?', [kg, sample.batch_id]);
    await conn.query( // QC and Packing work on what is left
      "UPDATE lab_tests SET output_weight = GREATEST(output_weight - ?, 0), tested_qty = GREATEST(tested_qty - ?, 0) WHERE stage = 'FINISHED_PRODUCT' AND batch_id = ? AND is_current = 1 AND approved_at IS NULL", [kg, kg, sample.batch_id]);
  }
  await conn.query(
    `INSERT INTO lab_sample_consumption (sample_id, lab_test_id, stage, material_id, batch_id, batching_detail_id, blending_id, grn_detail_id, sample_g, qty_kg, stock_txn_id, status, created_by)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [sample.id, test.id, sample.stage, sample.material_id, sample.batch_id, sample.batching_detail_id, sample.blending_id, sample.grn_detail_id, grams, kg, txnId, status, userId]);
  return { kg, txnId, status };
}

/* ---------------- moisture test ---------------- */
async function currentTest(conn, sample, type) {
  const key = `SMP-${sample.id}-${type}`;
  const [[t]] = await conn.query('SELECT * FROM lab_tests WHERE active_key = ? FOR UPDATE', [key]);
  if (t) return t;
  const no = await nextNumber(conn, 'LABTEST');
  const [r] = await conn.query(
    `INSERT INTO lab_tests (test_no, stage, attempt_no, is_current, material_id, product_id, batch_id, batching_detail_id, blending_id, sample_id, test_type, result, active_key, created_by)
     VALUES (?, 'SAMPLE', 1, 1, ?,?,?,?,?,?,?, 'PENDING', ?, ?)`,
    [no, sample.material_id, sample.product_id, sample.batch_id, sample.batching_detail_id, sample.blending_id, sample.id, type, key, sample.collected_by]);
  await conn.query('UPDATE lab_tests SET root_test_id = ? WHERE id = ?', [r.insertId, r.insertId]);
  return (await conn.query('SELECT * FROM lab_tests WHERE id = ?', [r.insertId]))[0][0];
}

// result PENDING = the readings so far (e.g. the weights before drying): kept for later. Nothing is decided and no sample is consumed yet.
async function saveMoistureDraft(sampleId, body, userId, ip, user) {
  const input = {};
  for (const k of ['tare_g', 'raw_g', 'dried_g']) {
    if (body[k] === undefined || body[k] === null || String(body[k]).trim() === '') continue;
    input[k] = v.positive(body[k], 'Weight (grams)', { max: 100000 });
  }
  const started = dtStr(body.started_at); const ended = dtStr(body.ended_at);
  const temp = Number(body.temperature_c) > 0 ? Number(body.temperature_c) : F.DEFAULTS.moisture_temp_c;
  return withTransaction(async (conn) => {
    const [[sample]] = await conn.query('SELECT * FROM lab_samples WHERE id = ? FOR UPDATE', [sampleId]);
    if (!sample) throw new AppError('Sample not found', 404);
    const t = await currentTest(conn, sample, 'MOISTURE');
    if (t.result !== 'PENDING' || t.approved_at) throw new AppError('This test already has a result. Choose Pass or Fail', 409);
    await approvals().assertCanSave(user, await labMods.loadTest(conn, t.id, true));
    if (input.raw_g > Number(sample.sample_qty_g) + EPS) throw new AppError(`The tested portion (${input.raw_g} g) is more than the sample collected (${sample.sample_qty_g} g)`, 409);
    await conn.query('UPDATE lab_tests SET inputs_json = ?, temperature_c = ?, started_at = ?, ended_at = ? WHERE id = ?', [JSON.stringify({ ...input, temperature_c: temp }), temp, started, ended, t.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { inputs: t.inputs_json }, newValues: { type: 'MOISTURE', ...input, result: 'PENDING' }, ip }, conn);
    return { test_id: t.id, test_no: t.test_no, result: 'PENDING' };
  });
}

async function saveMoisture(sampleIdRaw, body, userId, ip, user = null) {
  const sampleId = v.toId(sampleIdRaw, 'sample');
  if (body && body.result === 'PENDING') return saveMoistureDraft(sampleId, body, userId, ip, user);
  // standard form: Tare weight (dish + sample), Raw material weight, After-drying tare weight. Old app builds send empty dish / tar / moisture.
  const input = F.moistureInput(body);
  let calc;
  try { calc = F.moisture(input); } catch (e) { throw new AppError(e.message); }
  const result = P.enumOf(body.result, ['PASS', 'FAIL', 'HOLD'], 'Result');
  const started = dtStr(body.started_at); const ended = dtStr(body.ended_at);
  if (!started || !ended) throw new AppError('Enter the drying start time and end time');
  if (Date.parse(ended.replace(' ', 'T')) < Date.parse(started.replace(' ', 'T'))) throw new AppError('End time cannot be before the start time');
  const obs = v.optStr(body.observations, 'Observations', 500);

  const done = await withTransaction(async (conn) => {
    const [[sample]] = await conn.query('SELECT * FROM lab_samples WHERE id = ? FOR UPDATE', [sampleId]);
    if (!sample) throw new AppError('Sample not found', 404);
    const t = await currentTest(conn, sample, 'MOISTURE');
    if (!t.is_current) throw new AppError('This attempt was replaced by a retest. Open the latest attempt', 409);
    if (t.approved_at || t.result === 'FAIL') throw new AppError('This test is already decided. Use Retest', 409);
    const LT = await labMods.loadTest(conn, t.id, true);
    await approvals().assertCanSave(user, LT);
    if (calc.sample_g * 1000 > Number(sample.sample_qty_g) * 1000 + 1) throw new AppError(`The tested portion (${calc.sample_g} g) is more than the sample collected (${sample.sample_qty_g} g)`, 409);

    const [[ex]] = await conn.query('SELECT sample_g FROM lab_sample_consumption WHERE lab_test_id = ? FOR UPDATE', [t.id]);
    let consumed = null;
    if (ex) {
      if (Math.abs(Number(ex.sample_g) - calc.sample_g) > 0.0005) throw new AppError('The sample weight is locked after the sample was consumed. Use Retest to enter a new reading', 409);
    } else {
      consumed = await consume(conn, { sample, test: t, grams: calc.sample_g, userId });   // only the first save of this attempt
    }
    const old = t.inputs_json;
    await conn.query(
      `UPDATE lab_tests SET inputs_json = ?, results_json = ?, sample_weight_g = ?, temperature_c = ?, started_at = ?, ended_at = ?, duration_min = ?, observations = ?, result = ?, tested_by = ?,
              moisture_pct = ?, submit_state = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ?`,
      [JSON.stringify({ ...input, temperature_c: body.temperature_c ?? F.DEFAULTS.moisture_temp_c }), JSON.stringify(calc), calc.sample_g, Number(body.temperature_c ?? F.DEFAULTS.moisture_temp_c),
        started, ended, Math.round((Date.parse(ended.replace(' ', 'T')) - Date.parse(started.replace(' ', 'T'))) / 600) / 100, obs, result, userId, calc.moisture_pct, t.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { inputs: old }, newValues: { type: 'MOISTURE', ...input, ...calc, result, consumed_kg: consumed ? consumed.kg : 0 }, ip }, conn);
    const toAlert = await approvals().afterSave(conn, user, t.id, { submit: approvals().wantsSubmit(body), wasEntered: !!t.tested_by });
    return { out: { test_id: t.id, test_no: t.test_no, ...calc, result, consumed_kg: consumed ? consumed.kg : null, consumption_status: consumed ? consumed.status : 'ALREADY_CONSUMED',
      submitted: !!toAlert }, toAlert };
  });
  if (done.toAlert) await require('./labNotify').submitted(done.toAlert, userId);
  return done.out;
}

async function listSamples(q) {
  const { page, limit, offset } = v.paging(q);
  const where = []; const args = [];
  if (q.stage) { where.push('s.stage = ?'); args.push(P.enumOf(q.stage, STAGES, 'Stage')); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM lab_samples s ${w}`, args);
  const [rows] = await pool.query(
    `SELECT s.*, m.material_name, p.product_name, b.batch_no, u.full_name AS collected_by_name,
            b.fp_qc_status, b.fp_qc_approved_kg,
            (SELECT t.id FROM lab_tests t WHERE t.stage = 'FINISHED_PRODUCT' AND t.batch_id = s.batch_id AND t.is_current = 1 ORDER BY t.id DESC LIMIT 1) AS fp_test_id,
            (SELECT t.output_weight FROM lab_tests t WHERE t.stage = 'FINISHED_PRODUCT' AND t.batch_id = s.batch_id AND t.is_current = 1 ORDER BY t.id DESC LIMIT 1) AS fp_output_kg,
            (SELECT t.result FROM lab_tests t WHERE t.stage = 'FINISHED_PRODUCT' AND t.batch_id = s.batch_id AND t.is_current = 1 ORDER BY t.id DESC LIMIT 1) AS fp_result,
            (SELECT COUNT(*) FROM lab_test_results x JOIN lab_tests t ON t.id = x.test_id WHERE t.stage = 'FINISHED_PRODUCT' AND t.batch_id = s.batch_id AND t.is_current = 1) AS fp_params,
            b.fp_qc_remarks,
            (SELECT bl.output_weight FROM blending_details bl WHERE bl.id = s.blending_id) AS blended_kg,
            (SELECT COALESCE(SUM(c.qty_kg), 0) FROM lab_sample_consumption c WHERE c.sample_id = s.id) AS consumed_kg,
            (SELECT t.test_no FROM lab_tests t WHERE t.sample_id = s.id AND t.test_type = 'MOISTURE' AND t.is_current = 1 LIMIT 1) AS moisture_test_no,
            (SELECT t.result FROM lab_tests t WHERE t.sample_id = s.id AND t.test_type = 'MOISTURE' AND t.is_current = 1 LIMIT 1) AS moisture_result
       FROM lab_samples s LEFT JOIN materials m ON m.id = s.material_id LEFT JOIN product_master p ON p.id = s.product_id
       LEFT JOIN batch_master b ON b.id = s.batch_id JOIN users u ON u.id = s.collected_by ${w} ORDER BY s.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  // POST_BLEND: used = what all its tests consumed, back to blending = the rest of the collected sample (it never left the batch stock)
  const ids = rows.map((r) => r.id);
  const [tt] = ids.length ? await pool.query('SELECT sample_id, test_type, result, approved_at, qc_approved_qty FROM lab_tests WHERE sample_id IN (?) AND is_current = 1', [ids]) : [[]];
   const blendNeed = new Map();
  for (const r of rows.filter((x) => x.stage === 'POST_BLEND')) if (!blendNeed.has(r.batch_id)) blendNeed.set(r.batch_id, await requiredBlendTests(pool, r.product_id, r.batch_id));
  const progress = (r) => {
    const need = r.stage === 'POST_BLEND' ? (blendNeed.get(r.batch_id) || []) : ['MOISTURE'];
    const mine = tt.filter((t) => t.sample_id === r.id);
    const ok = (t) => t.result === 'PASS' && t.approved_at && Number(t.qc_approved_qty) > 0;
    const bad = (t) => ['FAIL', 'HOLD'].includes(t.result) || (t.approved_at && !(Number(t.qc_approved_qty) > 0));
    return { required_tests: need, tests_total: need.length, tests_done: need.filter((k) => mine.some((t) => t.test_type === k && ok(t))).length, tests_failed: need.filter((k) => mine.some((t) => t.test_type === k && bad(t))).length };
  };
  const psm = new Map();
  for (const bid of new Set(rows.filter((x) => x.stage === 'POST_BLEND' && x.batch_id).map((x) => x.batch_id))) {
    const fl = await recipeLab.batchFlags(pool, bid); psm.set(bid, !!(fl && fl.POST_SENSORY_MOISTURE));
  }
  const items = rows.map((r) => ({ ...r, ...progress(r), post_sensory_moisture: !!psm.get(r.batch_id), used_g: r3(Number(r.consumed_kg) * 1000), back_to_blending_g: Math.max(r3(Number(r.sample_qty_g) - Number(r.consumed_kg) * 1000), 0) }));
  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1) };
}
/* ---------------- measurement tests of the POST_BLEND sample (no stock movement, ever) ---------------- */
const MEASURES = ['COOKING', 'SIEVE', 'BULK_DENSITY', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'];
// Powder physically used up by a test (grams). It leaves the blended stock the first time the test attempt is saved.
// What is not used stays in the batch = goes back into blending. Bulk density and heat use no counted portion.
const USED_G = {
  COOKING: (b) => (b.sample_g ? Number(b.sample_g) : 25),    // cooking / sensory check
  SIEVE: (b) => (b.sample_g ? Number(b.sample_g) : 500),
  COLOUR: (b) => (b.sample_g ? Number(b.sample_g) : F.DEFAULTS.asta_sample_g),
  CURCUMIN: (b) => (b.sample_g ? Number(b.sample_g) : F.DEFAULTS.curcumin_sample_g),
  PIPERINE: (b) => Number(b.sample_g),
};

const IDLI = /idli|idly/i;

function measureCalc(type, b) {
  switch (type) {
    case 'COOKING': {
      const g = Number(b.sample_g ? b.sample_g : 25); if (!(g > 0)) throw new Error('Enter the quantity cooked (grams)');
      // Post-Sensory Moisture (recipe option): the moisture weights are typed with the cooking test
      const has = ['tare_g', 'raw_g', 'dried_g', 'empty_dish_g', 'tar_g', 'moisture_g'].some((k) => b[k] !== undefined && b[k] !== null && String(b[k]).trim() !== '');
      return has ? { sample_g: g, moisture: F.moisture(b) } : { sample_g: g };
    }
    case 'SIEVE': {   // Sieve worksheet + its BD (Bulk Density) column: one value typed by the lab
      const out = F.sieve(Array.isArray(b.rows) ? b.rows : [], b.sample_g ? Number(b.sample_g) : 500);
      const has = b.bd !== undefined && b.bd !== null && String(b.bd).trim() !== '';
      if (has && !(Number(b.bd) > 0)) throw new Error('BD (Bulk Density) must be a number more than 0');
      return { ...out, bd: has ? Number(b.bd) : null };
    }
    case 'BULK_DENSITY': return F.bulkDensity(Array.isArray(b.rows) ? b.rows : [], b.sample_g ? Number(b.sample_g) : 500);
    case 'COLOUR': return F.colour({ absorbance: b.absorbance, sample_g: b.sample_g });
    case 'HEAT': return F.heat(b);
    case 'CURCUMIN': return F.curcumin({ absorbance: b.absorbance, sample_g: b.sample_g, dilution: b.dilution, e1: b.e1 });
    case 'PIPERINE': { const st = F.piperineStandard(Array.isArray(b.standard) ? b.standard : []); return { ...st, ...F.piperine({ absorbance: b.absorbance, dilution: b.dilution, sample_g: b.sample_g, e1_avg: st.e1_avg }) }; }
    default: throw new Error('Unknown test');
  }
}

async function sieveDefaults(productIdRaw) {
  const [[p]] = await pool.query('SELECT product_name FROM product_master WHERE id = ?', [v.toId(productIdRaw, 'product')]);
  if (!p) throw new AppError('Product not found', 404);
  const idli = IDLI.test(p.product_name);
  return { sample_g: 500, rows: F.sieveRows(idli ? F.MESH_IDLI : F.MESH_OTHER, idli ? 'RECURSIVE' : undefined) };   // Idli podi sheet: d = (previous d + opening) / 2 (1.18, 1.01, 0.86 ...); other products keep the default rule
}

async function saveMeasure(sampleIdRaw, typeRaw, body, userId, ip, user = null) {
  const type = String(typeRaw || '').toUpperCase();
  if (!MEASURES.includes(type)) throw new AppError('Unknown test type', 404);
  const sampleId = v.toId(sampleIdRaw, 'sample');
  const result = P.enumOf(body.result, ['PASS', 'FAIL', 'HOLD'], 'Result');
  let calc;
  try { calc = measureCalc(type, body); } catch (e) { throw new AppError(e.message); }
  const obs = v.optStr(body.observations, 'Observations', 500);

  const done = await withTransaction(async (conn) => {
    const [[sample]] = await conn.query('SELECT * FROM lab_samples WHERE id = ? FOR UPDATE', [sampleId]);
    if (!sample) throw new AppError('Sample not found', 404);
    if (sample.stage !== 'POST_BLEND') throw new AppError('This test is done only on the after-blending sample', 409);
    if (!(await requiredBlendTests(conn, sample.product_id, sample.batch_id)).includes(type)) {
  throw new AppError(
    `${type.toLowerCase()} test is not required for this product (Product lab configuration)`,
    409
  );
}
    if (type === 'SIEVE' && result === 'PASS' && calc.bd == null
      && (await requiredBlendTests(conn, sample.product_id, sample.batch_id, { raw: true })).includes('BULK_DENSITY')) {
      throw new AppError('Enter the BD (Bulk Density) value in the Sieve worksheet before marking PASS');
    }
    const t = await currentTest(conn, sample, type);
    if (!t.is_current) throw new AppError('This attempt was replaced by a retest. Open the latest attempt', 409);
    const LT = await labMods.loadTest(conn, t.id, true);
    await approvals().assertCanSave(user, LT);
    if (type === 'COOKING' && result === 'PASS' && !calc.moisture) {
      const fl = await recipeLab.batchFlags(conn, sample.batch_id);
      if (fl && fl.POST_SENSORY_MOISTURE) throw new AppError('This recipe needs the Post-Sensory Moisture: enter the dish weights before marking PASS', 409);
    }
    if (type === 'COOKING' && result === 'PASS' && calc.moisture) {
      const lim = await require('./labTestService').moistureLimit(conn, { stage: 'FINISHED_PRODUCT', product_id: sample.product_id });
      if (lim != null && calc.moisture.moisture_pct > lim + 1e-9) throw new AppError(`Post-Sensory moisture ${calc.moisture.moisture_pct}% is above the allowed ${lim}%`);
    }
    // moisture limit (product lab configuration "Moisture" max, else LAB_MOISTURE_MAX_PCT): a reading above it cannot PASS
    if (type === 'MOISTURE' && result === 'PASS' && calc && calc.moisture_pct != null) {
      const pct = Number(calc.moisture_pct);
      if (!(pct >= 0 && pct <= 100)) throw new AppError(`Moisture works out to ${pct}%. Check the dish / sample / dried weights`);
      const lim = await require('./labTestService').moistureLimit(conn, { stage: 'FINISHED_PRODUCT', product_id: sample.product_id });
      if (lim != null && pct > lim + 1e-9) throw new AppError(`Moisture ${pct}% is above the allowed ${lim}%. It cannot be marked PASS (mark FAIL or HOLD)`);
    }
    if (t.approved_at) throw new AppError('This test is already approved / decided. Use Retest', 409);
    // the powder used by this test leaves the blended stock once per attempt (a retest uses a new portion)
    let consumed = null;
    if (USED_G[type]) {
      const grams = r3(USED_G[type](body));
      if (!(grams > 0)) throw new AppError('Enter the sample weight (grams)');
      const [[ex]] = await conn.query('SELECT sample_g FROM lab_sample_consumption WHERE lab_test_id = ? FOR UPDATE', [t.id]);
      if (ex) {
        if (Math.abs(Number(ex.sample_g) - grams) > 0.0005) throw new AppError('The sample weight is locked after the powder was used. Use Retest to enter a new reading', 409);
      } else {
        consumed = await consume(conn, { sample, test: t, grams, userId });
      }
    }
    const { rows, ...rest } = body; const inputs = JSON.stringify(body);   // every manual reading is kept as entered
    // Every test (Cooking included) is approved by an authorised person after Submit for Approval - never on save.
    await conn.query(
      `UPDATE lab_tests SET inputs_json = ?, results_json = ?, observations = ?, result = ?, tested_by = ?,
              submit_state = 'DRAFT', submitted_by = NULL, submitted_at = NULL WHERE id = ?`,
      [inputs, JSON.stringify(calc), obs, result, userId, t.id]);
    await audit({ userId, action: 'UPDATE', table: 'lab_tests', recordId: t.id, oldValues: { inputs: t.inputs_json, results: t.results_json },
      newValues: { type, result, results: calc }, ip }, conn);
    const toAlert = await approvals().afterSave(conn, user, t.id, { submit: approvals().wantsSubmit(body), wasEntered: !!t.tested_by });
    return { out: { test_id: t.id, test_no: t.test_no, test_type: type, result, ...calc, used_g: consumed ? r3(consumed.kg * 1000) : null, submitted: !!toAlert }, toAlert };
  });
  if (done.toAlert) await require('./labNotify').submitted(done.toAlert, userId);
  return done.out;
}
/* Approve / Reject of a sample test: services/labApprovalService.js (right of the test's own module, never the person who entered it) */

async function assertBlendTestsDone(conn, batchId) {
  const [[b]] = await conn.query('SELECT product_id FROM batch_master WHERE id = ?', [batchId]);
  const need = await requiredBlendTests(conn, b.product_id, batchId);   // the batch's recipe snapshot: only the selected tests block
  const [rows] = await conn.query(
    `SELECT t.test_type, t.result, t.approved_at, t.qc_approved_qty FROM lab_tests t JOIN lab_samples s ON s.id = t.sample_id
      WHERE s.stage = 'POST_BLEND' AND s.batch_id = ? AND t.is_current = 1 ORDER BY t.id`, [batchId]);
  const latest = new Map(rows.map((r) => [r.test_type, r]));
  const bad = need.filter((k) => { const t = latest.get(k); return !t || t.result !== 'PASS' || !t.approved_at || !(Number(t.qc_approved_qty) > 0); });
  const NAME = { COOKING: 'Post-Sensory (cooking)', MOISTURE: 'After-Blending Moisture', SIEVE: 'Sieve', BULK_DENSITY: 'Bulk Density', COLOUR: 'ASTA Colour', HEAT: 'Heat', CURCUMIN: 'Curcumin', PIPERINE: 'Piperine' };
  if (bad.length) {
    const why = (k) => { const t = latest.get(k); return !t || t.result === 'PENDING' ? 'pending' : t.result !== 'PASS' ? t.result.toLowerCase().replace(/_/g, ' ') : !t.approved_at ? 'waiting for approval' : 'approval rejected'; };
    throw new AppError(`Required lab tests of this batch are not approved: ${bad.map((k) => `${NAME[k] || k} (${why(k)})`).join(', ')}`, 409);
  }
}
async function sources(stageRaw) {
  const stage = P.enumOf(stageRaw, STAGES, 'Stage');
  const sql = {
    PURCHASE: `SELECT d.id, CONCAT_WS(' - ', g.grn_no, m.material_name) AS label FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN materials m ON m.id = d.material_id
      WHERE g.status = 'POSTED' AND d.raw_qc_status = 'PENDING' AND NOT EXISTS (SELECT 1 FROM lab_samples s WHERE s.grn_detail_id = d.id)`,
    POST_BATCH: `SELECT d.id, CONCAT_WS(' - ', b.batch_no, m.material_name) AS label FROM batching_details d JOIN batch_master b ON b.id = d.batch_id JOIN materials m ON m.id = d.material_id
        WHERE b.status IN ('IN_PROGRESS','ON_HOLD') AND b.current_stage IN ('FILTERING','ROASTING','GRINDING','BLENDING','LAB_TESTING','PACKING')
      AND ((b.lab_snapshot IS NOT NULL AND JSON_VALUE(b.lab_snapshot, '$.POST_BATCH_MOISTURE') = 1)
        OR (b.lab_snapshot IS NULL AND EXISTS (SELECT 1 FROM lab_test_requirements r WHERE r.stage = 'RAW_MATERIAL' AND r.ref_id = d.material_id AND r.test_type = 'POST_BATCH_MOISTURE' AND r.is_required = 1)))
      AND NOT EXISTS (SELECT 1 FROM process_sessions x WHERE x.batch_id = d.batch_id AND x.material_id = d.material_id AND x.status <> 'CANCELLED')`,
        POST_BLEND: `SELECT CAST(d.id AS CHAR) AS id, CONCAT_WS(' - ', b.batch_no, p.product_name) AS label FROM blending_details d JOIN batch_master b ON b.id = d.batch_id JOIN product_master p ON p.id = b.product_id
      WHERE d.status = 'COMPLETED' AND b.current_stage = 'LAB_TESTING' AND NOT EXISTS (SELECT 1 FROM lab_samples s WHERE s.blending_id = d.id)
      UNION ALL
      SELECT CONCAT('B', b.id), CONCAT_WS(' - ', b.batch_no, p.product_name) FROM batch_master b JOIN product_master p ON p.id = b.product_id
      WHERE b.current_stage = 'LAB_TESTING' AND b.status = 'IN_PROGRESS'
        AND NOT EXISTS (SELECT 1 FROM blending_details x WHERE x.batch_id = b.id AND x.status = 'COMPLETED')
        AND NOT EXISTS (SELECT 1 FROM lab_samples s WHERE s.stage = 'POST_BLEND' AND s.batch_id = b.id AND s.blending_id IS NULL)`,
  }[stage];
  return (await pool.query(sql))[0];
}
async function tests(idRaw) {
  const [rows] = await pool.query(
    `SELECT id, test_no, attempt_no, test_type, result, submit_state, submitted_at, approved_at, qc_approved_qty, qc_remarks, inputs_json, results_json, observations,
      DATE_FORMAT(started_at, '%Y-%m-%d %H:%i') AS started_at, DATE_FORMAT(ended_at, '%Y-%m-%d %H:%i') AS ended_at
      FROM lab_tests WHERE sample_id = ? AND is_current = 1`, [v.toId(idRaw, 'sample')]);
  return rows;
}
/* ---------------- post-batching gate used by Filtering / Roasting ---------------- */
// Active only when LAB_POSTBATCH_REQUIRED=true in .env: the material's latest sample needs a moisture test that is PASS and approved.
// Gate used by Filtering / Roasting. Active only for a material whose POST_BATCH_MOISTURE flag is ON (Material requirements).
// Salt and any material without the flag are never blocked. The latest sample's moisture test must be PASS and approved.

/* ---------------- post-batching gate used by Filtering / Roasting ---------------- */
// Gate used by Filtering / Roasting. Active only for a material whose POST_BATCH_MOISTURE flag is ON (Material requirements).
// Salt and any material without the flag are never blocked. The latest sample's moisture test must be PASS and approved.
async function assertPostBatchApproved(conn, batchId, materialId, materialName) {
  const snap = await recipeLab.batchFlags(conn, batchId);   // recipe snapshot of the batch; old batches: the material flag
  const needed = snap ? snap.POST_BATCH_MOISTURE : (await labCfg().requirementsOf(conn, 'RAW_MATERIAL', materialId)).POST_BATCH_MOISTURE;
  if (!needed) return;

  const [[s]] = await conn.query(
    "SELECT id FROM lab_samples WHERE stage = 'POST_BATCH' AND batch_id = ? AND material_id = ? ORDER BY id DESC LIMIT 1",
    [batchId, materialId]
  );

  const stop = (why) => {
    throw new AppError(`${materialName}: ${why}`, 409);
  };

  if (!s) stop('collect the lab sample and complete the moisture test first');

  const [[t]] = await conn.query(
    "SELECT result, approved_at, qc_approved_qty FROM lab_tests WHERE sample_id = ? AND test_type = 'MOISTURE' AND is_current = 1 LIMIT 1",
    [s.id]
  );

  if (!t || t.result === 'PENDING') stop('the moisture test is pending');
  if (t.result !== 'PASS') stop(`the moisture test result is ${String(t.result).replace(/_/g, ' ')}`);
  if (!t.approved_at) stop('the moisture test is waiting for approval');
  if (!(Number(t.qc_approved_qty) > 0)) stop('the moisture test approval was rejected');
}

// Tests the screen should offer for one sample (so the frontend needs no product-name rules)
async function applicableTests(idRaw) {
  const [[s]] = await pool.query('SELECT id, stage, product_id, batch_id FROM lab_samples WHERE id = ?', [v.toId(idRaw, 'sample')]);
  if (!s) throw new AppError('Sample not found', 404);
  const flags = s.batch_id ? await recipeLab.batchFlags(pool, s.batch_id) : null;
  return { sample_id: s.id, stage: s.stage, tests: s.stage === 'POST_BLEND' ? await requiredBlendTests(pool, s.product_id, s.batch_id) : ['MOISTURE'],
    post_sensory_moisture: !!(flags && flags.POST_SENSORY_MOISTURE) };
}
// Helpers for entry points that do not go through process_sessions (old Filtering / Roasting forms)
async function assertPostBatchForMaterial(conn, batchId, materialId) {
  if (!batchId || !materialId) return;
  const [[m]] = await conn.query('SELECT material_name FROM materials WHERE id = ?', [materialId]);
  await assertPostBatchApproved(conn, batchId, materialId, m ? m.material_name : 'Material');
}
async function assertPostBatchForBatch(conn, batchId) {
  const [rows] = await conn.query('SELECT DISTINCT bd.material_id, m.material_name FROM batching_details bd JOIN materials m ON m.id = bd.material_id WHERE bd.batch_id = ?', [batchId]);
  for (const r of rows) await assertPostBatchApproved(conn, batchId, r.material_id, r.material_name);
}

async function required(idRaw) {
  const [[s]] = await pool.query('SELECT stage, product_id, batch_id FROM lab_samples WHERE id = ?', [v.toId(idRaw, 'sample')]);
  if (!s) throw new AppError('Sample not found', 404);
  return s.stage === 'POST_BLEND' ? requiredBlendTests(pool, s.product_id, s.batch_id) : ['MOISTURE'];
}
module.exports = { createSample, addPowder, moistureBatches, collectBatch, saveMoisture, listSamples, STAGES ,saveMeasure, sieveDefaults,assertBlendTestsDone,sources,tests,assertPostBatchApproved,applicableTests,assertPostBatchForMaterial,assertPostBatchForBatch, requiredBlendTests,required, measureCalc};