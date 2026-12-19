// Post-batching lab testing (new stage-wise flow). After Batching, a SAMPLE of every batched material is collected (lab_samples, stage POST_BATCH),
// its moisture test is saved (labSampleService.saveMoisture) and approved (/lab-samples/tests/:id/approve).
// Stock / batch weight: collecting a sample deducts NOTHING. The actual tested portion (e.g. 5.050 g) is taken off the batched quantity ONCE,
// when the moisture test is first saved (lab_sample_consumption). Original batching_details.weighed_qty is never changed.
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const labSample = require('./labSampleService');

const r3 = P.r3;
const TEXT = { SAMPLE_PENDING: 'sample not collected', PENDING: 'moisture test pending', NOT_SUBMITTED: 'PASS saved, not submitted for approval', AWAITING_APPROVAL: 'PASS, waiting for approval', FAIL: 'moisture test FAIL',
  HOLD: 'moisture test on hold', REJECTED: 'approval rejected', PASS: 'PASS' };

function stateOf(sample, t) {
  if (!sample) return 'SAMPLE_PENDING';
  if (!t || t.result === 'PENDING') return 'PENDING';
  if (t.result === 'PASS') {
    if (!t.approved_at && t.submit_state === 'DRAFT') return 'NOT_SUBMITTED';   // saved, the lab has not pressed Submit for Approval yet
    if (!t.approved_at) return 'AWAITING_APPROVAL';
    return Number(t.qc_approved_qty) > 0 ? 'PASS' : 'REJECTED';
  }
  if (t.result === 'FAIL') return 'FAIL';
  return 'HOLD'; // HOLD / RETEST_REQUIRED
}

async function status(batchId, db = pool) {
  const [[b]] = await db.query('SELECT id, batch_no, status, current_stage, lab_gate FROM batch_master WHERE id = ?', [batchId]);
  if (!b) throw new AppError('Batch not found', 404);
  const [details] = await db.query(
    `SELECT bd.id, bd.material_id, bd.weighed_qty, m.material_code, m.material_name FROM batching_details bd JOIN materials m ON m.id = bd.material_id
      WHERE bd.batch_id = ? ORDER BY bd.id`, [batchId]);
  const [samples] = await db.query(
    `SELECT s.*, u.full_name AS collected_by_name FROM lab_samples s JOIN users u ON u.id = s.collected_by
      WHERE s.stage = 'POST_BATCH' AND s.batch_id = ? ORDER BY s.id`, [batchId]);
  const [tests] = await db.query(
    `SELECT t.id, t.test_no, t.sample_id, t.result, t.submit_state, t.attempt_no, t.approved_at, t.qc_approved_qty, t.qc_remarks, tu.full_name AS tested_by_name, au.full_name AS approved_by_name
       FROM lab_tests t LEFT JOIN users tu ON tu.id = t.tested_by LEFT JOIN users au ON au.id = t.approved_by
      WHERE t.stage = 'SAMPLE' AND t.test_type = 'MOISTURE' AND t.is_current = 1 AND t.batch_id = ?`, [batchId]);
  const [used] = await db.query(
    "SELECT batching_detail_id, SUM(qty_kg) AS kg FROM lab_sample_consumption WHERE stage = 'POST_BATCH' AND batch_id = ? GROUP BY batching_detail_id", [batchId]);

  const items = details.map((d) => {
    const mine = samples.filter((x) => x.batching_detail_id === d.id);
    const s = mine.length ? mine[mine.length - 1] : null;          // latest sample of this material
    const t = s ? tests.find((x) => x.sample_id === s.id) : null;
    const consumed = r3(Number((used.find((x) => x.batching_detail_id === d.id) || {}).kg || 0));
    const batched = Number(d.weighed_qty);
    return {
      detail_id: d.id, material_id: d.material_id, material_code: d.material_code, material_name: d.material_name,
      batched_kg: batched, sample_id: s ? s.id : null, sample_no: s ? s.sample_no : null,
      sample_qty: s ? Number(s.sample_qty_g) : null, sample_unit: s ? 'GRAM' : null,
      sample_kg: consumed, remaining_kg: r3(batched - consumed),
      collected_at: s ? s.collected_at : null, collected_by_name: s ? s.collected_by_name : null,
      state: stateOf(s, t), test_id: t ? t.id : null, test_no: t ? t.test_no : null, result: t ? t.result : null, attempt_no: t ? t.attempt_no : null,
      tested_by_name: t ? t.tested_by_name : null, approved_by_name: t ? t.approved_by_name : null, qc_remarks: t ? t.qc_remarks : null,
    };
  });
  const ready = items.length > 0 && items.every((i) => i.state === 'PASS');
  const lab_state = ready ? 'APPROVED' : items.some((i) => ['FAIL', 'HOLD', 'REJECTED'].includes(i.state)) ? 'FAILED'
    : items.some((i) => ['PASS', 'AWAITING_APPROVAL', 'NOT_SUBMITTED', 'PENDING'].includes(i.state)) ? 'PARTIAL' : 'PENDING';
  return { batch: b, lab_gate: Number(b.lab_gate) === 1, items, ready, lab_state };
}

// Optional batch-level gate (batches with lab_gate = 1). The per-material gate used by Filtering / Roasting is labSample.assertPostBatchApproved.
async function assertReady(conn, batchId) {
  const [[b]] = await conn.query('SELECT lab_gate, batch_no FROM batch_master WHERE id = ?', [batchId]);
  if (!b || Number(b.lab_gate) !== 1) return;
  const s = await status(batchId, conn);
  if (!s.ready) {
    const bad = s.items.filter((i) => i.state !== 'PASS').slice(0, 4).map((i) => `${i.material_name} (${TEXT[i.state]})`);
    throw new AppError(`Batch ${b.batch_no}: Filtering / Roasting cannot start. Sample and moisture test must be PASS and approved for every material: ${bad.join(', ')}`, 409);
  }
}

// Collect the sample of ONE batched material. Creates a lab_samples row only: NO stock / weight is deducted here.
// Idempotent: while the material already has a sample, a second click returns the status again.
async function confirmSample(detailIdRaw, body, userId, ip) {
  const detailId = v.toId(detailIdRaw, 'batching row');
  const unit = P.enumOf(body.sample_unit || 'GRAM', ['GRAM', 'KG'], 'Sample unit');
  const qty = v.positive(body.sample_qty, 'Sample quantity', { max: 1000000 });
  const grams = r3(unit === 'KG' ? qty * 1000 : qty);
 

  const [[d]] = await pool.query(
    `SELECT bd.id, bd.batch_id, bd.material_id FROM batching_details bd WHERE bd.id = ?`, [detailId]);
  if (!d) throw new AppError('Batching row not found', 404);
  const [[started]] = await pool.query(
    "SELECT COUNT(*) AS n FROM process_sessions WHERE batch_id = ? AND material_id = ? AND status <> 'CANCELLED'", [d.batch_id, d.material_id]);
  if (Number(started.n) > 0) throw new AppError('Processing of this material has already started. The sample can no longer be taken', 409);
  const [[ex]] = await pool.query("SELECT id FROM lab_samples WHERE stage = 'POST_BATCH' AND batching_detail_id = ? LIMIT 1", [detailId]);
  if (ex) return { duplicate: true, ...(await status(d.batch_id)) };

  await labSample.createSample({ stage: 'POST_BATCH', batching_detail_id: detailId, sample_qty_g: grams, remarks: body.remarks }, userId, ip);
  return { duplicate: false, ...(await status(d.batch_id)) };
}

module.exports = { status, assertReady, confirmSample };