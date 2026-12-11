// Post-batching lab testing: after Batching, a sample of EVERY batched material is taken out of the batched quantity, tested, and approved.
// Filtering / Roasting cannot start before that (assertReady, called by processService inside its own transaction).
// Raw material stock is NOT touched here: it was already issued at Batching. Original batching_details.weighed_qty is never changed.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const lab = require('./labTestService');

const r3 = P.r3;
const TEXT = { SAMPLE_PENDING: 'sample not collected', PENDING: 'lab test pending', AWAITING_APPROVAL: 'PASS, waiting for approval', FAIL: 'lab test FAIL',
  HOLD: 'lab test on hold', REJECTED: 'approval rejected', PASS: 'PASS' };

function stateOf(ledger, t) {
  if (!ledger) return 'SAMPLE_PENDING';
  if (!t) return 'PENDING';
  if (t.result === 'PASS') {
    if (!t.approved_at) return 'AWAITING_APPROVAL';
    return Number(t.qc_approved_qty) > 0 ? 'PASS' : 'REJECTED';
  }
  if (t.result === 'FAIL') return 'FAIL';
  if (t.result === 'PENDING') return 'PENDING';
  return 'HOLD'; // HOLD / RETEST_REQUIRED
}

async function status(batchId, db = pool) {
  const [[b]] = await db.query('SELECT id, batch_no, status, current_stage, lab_gate FROM batch_master WHERE id = ?', [batchId]);
  if (!b) throw new AppError('Batch not found', 404);
  const [details] = await db.query(
    `SELECT bd.id, bd.material_id, bd.weighed_qty, m.material_code, m.material_name FROM batching_details bd JOIN materials m ON m.id = bd.material_id
      WHERE bd.batch_id = ? ORDER BY bd.id`, [batchId]);
  const [ledger] = await db.query(
    `SELECT l.*, u.full_name AS collected_by_name FROM batch_sample_ledger l JOIN users u ON u.id = l.collected_by WHERE l.batch_id = ?`, [batchId]);
  const [tests] = await db.query(
    `SELECT t.id, t.test_no, t.batching_detail_id, t.result, t.attempt_no, t.approved_at, t.qc_approved_qty, t.qc_remarks, tu.full_name AS tested_by_name, au.full_name AS approved_by_name
       FROM lab_tests t LEFT JOIN users tu ON tu.id = t.tested_by LEFT JOIN users au ON au.id = t.approved_by
      WHERE t.stage = 'POST_BATCH' AND t.is_current = 1 AND t.batch_id = ?`, [batchId]);
  const items = details.map((d) => {
    const l = ledger.find((x) => x.batching_detail_id === d.id);
    const t = tests.find((x) => x.batching_detail_id === d.id);
    const batched = Number(d.weighed_qty);
    return {
      detail_id: d.id, material_id: d.material_id, material_code: d.material_code, material_name: d.material_name,
      batched_kg: batched, sample_qty: l ? Number(l.sample_qty) : null, sample_unit: l ? l.sample_unit : null,
      sample_kg: l ? Number(l.sample_kg) : 0, remaining_kg: l ? Number(l.remaining_kg) : batched,
      collected_at: l ? l.collected_at : null, collected_by_name: l ? l.collected_by_name : null, source_lots: l ? l.source_lots : null,
      state: stateOf(l, t), test_id: t ? t.id : null, test_no: t ? t.test_no : null, result: t ? t.result : null, attempt_no: t ? t.attempt_no : null,
      tested_by_name: t ? t.tested_by_name : null, approved_by_name: t ? t.approved_by_name : null, qc_remarks: t ? t.qc_remarks : null,
    };
  });
  const ready = items.length > 0 && items.every((i) => i.state === 'PASS');
  const lab_state = ready ? 'APPROVED' : items.some((i) => ['FAIL', 'HOLD', 'REJECTED'].includes(i.state)) ? 'FAILED'
    : items.some((i) => ['PASS', 'AWAITING_APPROVAL', 'PENDING'].includes(i.state)) ? 'PARTIAL' : 'PENDING';
  return { batch: b, lab_gate: Number(b.lab_gate) === 1, items, ready, lab_state };
}

// backend gate: Filtering / Roasting start. Batches made before this feature (lab_gate = 0) are not blocked.
async function assertReady(conn, batchId) {
  const [[b]] = await conn.query('SELECT lab_gate, batch_no FROM batch_master WHERE id = ?', [batchId]);
  if (!b || Number(b.lab_gate) !== 1) return;
  const s = await status(batchId, conn);
  if (!s.ready) {
    const bad = s.items.filter((i) => i.state !== 'PASS').slice(0, 4).map((i) => `${i.material_name} (${TEXT[i.state]})`);
    throw new AppError(`Batch ${b.batch_no}: Filtering / Roasting cannot start. Lab sample and test must be PASS and approved for every material: ${bad.join(', ')}`, 409);
  }
}

// Sample physically taken from the batched quantity of ONE material. Idempotent (unique batching_detail_id + row lock).
async function confirmSample(detailIdRaw, body, userId, ip) {
  const detailId = v.toId(detailIdRaw, 'batching row');
  const unit = P.enumOf(body.sample_unit, ['GRAM', 'KG'], 'Sample unit');
  const qty = v.positive(body.sample_qty, 'Sample quantity', { max: 1000000 });
  const sampleKg = r3(unit === 'GRAM' ? qty / 1000 : qty);
  if (sampleKg < 0.001) throw new AppError('The sample must be at least 1 gram');

  return withTransaction(async (conn) => {
    const [[pre]] = await conn.query('SELECT batch_id FROM batching_details WHERE id = ?', [detailId]);
    if (!pre) throw new AppError('Batching row not found', 404);
    const [[b]] = await conn.query('SELECT id, batch_no, status, current_stage, lab_gate FROM batch_master WHERE id = ? FOR UPDATE', [pre.batch_id]);
    const [[d]] = await conn.query('SELECT * FROM batching_details WHERE id = ? FOR UPDATE', [detailId]);
    const [[ex]] = await conn.query('SELECT id FROM batch_sample_ledger WHERE batching_detail_id = ? FOR UPDATE', [detailId]);
    if (ex) return { duplicate: true, ...(await status(b.id, conn)) };      // second click / retry: nothing is deducted again

    if (Number(b.lab_gate) !== 1) throw new AppError(`Batch ${b.batch_no} was made before post-batching lab testing. No sample is needed`, 409);
    if (b.status !== 'IN_PROGRESS') throw new AppError(`Batch ${b.batch_no} is ${String(b.status).toLowerCase().replace('_', ' ')}`, 409);
    if (!['FILTERING', 'ROASTING'].includes(b.current_stage)) throw new AppError(`Batch ${b.batch_no} is at ${b.current_stage}. Complete Batching first; the sample is taken before Filtering / Roasting`, 409);
    const [started] = await conn.query("SELECT id FROM process_sessions WHERE batch_id = ? AND material_id = ? AND status <> 'CANCELLED' LIMIT 1", [b.id, d.material_id]);
    if (started.length) throw new AppError('Processing of this material has already started. The sample can no longer be taken', 409);

    const batched = Number(d.weighed_qty);
    const remaining = r3(batched - sampleKg);
    if (remaining <= 0.0005) throw new AppError(`The sample (${sampleKg} kg) cannot be equal to or more than the batched quantity (${batched} kg)`, 409);

    let lots = null;
    try {
      const [ls] = await conn.query(
        'SELECT DISTINCT l.lot_no FROM batch_lot_usage u JOIN stock_lots l ON l.id = u.stock_lot_id WHERE u.batching_detail_id = ?', [detailId]);
      if (ls.length) lots = ls.map((x) => x.lot_no).join(', ').slice(0, 255);
    } catch (e) { if (e.code !== 'ER_NO_SUCH_TABLE') throw e; }

    const test = await lab.createForBatchDetail(conn, { batch_id: b.id, detail: d, sample_g: r3(sampleKg * 1000), user_id: userId });
    await conn.query(
      `INSERT INTO batch_sample_ledger (batch_id, batching_detail_id, material_id, batched_qty_kg, sample_qty, sample_unit, sample_kg, remaining_kg, source_lots, lab_test_id, collected_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [b.id, detailId, d.material_id, batched, qty, unit, sampleKg, remaining, lots, test.id, userId]);
    // the batch holds less powder now: Filtering / Roasting work on what is left, and the sample is not counted as process loss
    await conn.query('UPDATE batch_master SET current_output_kg = GREATEST(current_output_kg - ?, 0) WHERE id = ?', [sampleKg, b.id]);
    await audit({ userId, action: 'CREATE', table: 'batch_sample_ledger', recordId: detailId,
      newValues: { batch_id: b.id, material_id: d.material_id, batched_kg: batched, sample_qty: qty, sample_unit: unit, sample_kg: sampleKg, remaining_kg: remaining, lab_test_id: test.id }, ip }, conn);
    return { duplicate: false, ...(await status(b.id, conn)) };
  });
}

module.exports = { status, assertReady, confirmSample };