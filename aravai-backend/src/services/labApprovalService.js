// One approval workflow for every lab test that is decided on its own row (lab_tests.approved_at):
//   Raw Material PO tests (RAW_MATERIAL), Pre-Sensory Cooking / Moisture (PRE_BATCH), Post-Batch Moisture and all sample tests
//   (SAMPLE: purchase, post-batch, after blending). The blended batch is still approved in Final QC (unchanged screen).
// Raw Material: only the APPROVED quantity of a PO test can be accepted by a GRN (grnService). PASS alone is not approval.
// Raw Material tests made before this workflow (submit_state NULL) keep the old rule: PASS was enough for GRN.
//
// Status shown everywhere: PENDING (draft) -> WAITING_APPROVAL (submitted) -> APPROVED | REJECTED  (a rejected test is corrected with Retest)
// Rules (enforced HERE, so a request that skips the app is refused the same way):
//   * Submit needs the Create right of the test's module; Approve needs Approve; Reject needs Reject and a reason.
//   * The person who entered or submitted a test cannot approve / reject it (LAB_ALLOW_SELF_APPROVAL=true in .env switches this off).
//   * Only a PASS result with all its readings can be submitted / approved. A FAIL is retested, never approved.
//   * Every step is written to lab_test_events (who, when, remarks) and audit_logs. Alerts go out only after the commit.
const { pool, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const { audit } = require('../utils/audit');
const { allowed } = require('../utils/access');
const { loadTest, NAME } = require('../utils/labModules');
const { LAB_MODULES } = require('../utils/accessCatalog');
const notify = require('./labNotify');

const DECIDED_HERE = ['RAW_MATERIAL', 'PRE_BATCH', 'POST_BATCH', 'SAMPLE'];
const SELF_OK = String(process.env.LAB_ALLOW_SELF_APPROVAL || '').toLowerCase() === 'true';
const jsonOf = (x) => { if (x == null) return null; if (typeof x === 'string') { try { return JSON.parse(x); } catch (e) { return null; } } return x; };

// PENDING | WAITING_APPROVAL | APPROVED | REJECTED. Tests from before this change (submit_state NULL) keep the old rule: a PASS waits for approval.
function statusOf(t) {
  if (t.approved_at) return Number(t.qc_approved_qty) > 0 ? 'APPROVED' : 'REJECTED';
  if (t.submit_state === 'SUBMITTED') return 'WAITING_APPROVAL';
  if (t.submit_state == null && t.stage === 'RAW_MATERIAL') return t.result === 'PASS' ? 'APPROVED' : 'PENDING';   // old raw test: PASS was its approval
  if (t.submit_state == null && t.result === 'PASS' && DECIDED_HERE.includes(t.stage)) return 'WAITING_APPROVAL';
  return 'PENDING';
}
const STATUS_TEXT = { PENDING: 'Pending', WAITING_APPROVAL: 'Waiting for Approval', APPROVED: 'Approved', REJECTED: 'Rejected' };

// readings that must be there before a test can be submitted or approved
function missingOf(t) {
  const type = String(t.test_type || '').toUpperCase();
  const res = jsonOf(t.results_json);
  if (t.stage === 'PRE_BATCH') {
    if (type === 'MOISTURE') return t.moisture_pct == null ? 'Enter the three moisture weights' : null;
    if (type === 'COOKING') return !String(t.observations || '').trim() ? 'Enter the cooking observations' : null;
    return null;   // old combined test: its own save already checked it
  }
  if (t.stage === 'SAMPLE') {
    if (type === 'MOISTURE') return !res || res.moisture_pct == null ? 'Enter the three moisture weights' : null;
    return !res && !String(t.observations || '').trim() ? 'Enter the test readings' : null;
  }
  if (t.stage === 'POST_BATCH') return t.moisture_pct == null ? 'Enter the moisture weights' : null;
  return null;
}

async function logEvent(conn, t, action, userId, { remarks = null, result = null } = {}) {
  await conn.query('INSERT INTO lab_test_events (test_id, root_test_id, action, result, remarks, user_id) VALUES (?,?,?,?,?,?)',
    [t.id, t.root_test_id || t.id, action, result || t.result || null, remarks, userId]);
}

async function need(user, t, action) {
  // Finished-product tests (Final QC) keep their old rights: results / retest = Lab Testing (lab_test), decision = QC approve
  const mod = t.module === 'qc' && ['view', 'create', 'edit'].includes(action) ? 'lab_test' : t.module;
  if (!(await allowed(user, mod, action))) {
    throw new AppError(`You do not have the ${action === 'create' ? 'Enter' : action[0].toUpperCase() + action.slice(1)} right for ${NAME[t.module] || 'this test'}`, 403);
  }
}
async function lockFor(conn, idRaw) {
  const id = v.toId(idRaw, 'lab test');
  const t = await loadTest(conn, id, true);
  if (!t) throw new AppError('Lab test not found', 404);
  if (!DECIDED_HERE.includes(t.stage)) throw new AppError('Finished product tests are approved in Final QC', 409);
  if (t.stage === 'RAW_MATERIAL' && t.submit_state == null) throw new AppError('This raw material test was made before the approval workflow: its PASS already counts for GRN', 409);
 if (!t.is_current) throw new AppError('This attempt was replaced by a retest. Open the latest attempt', 409);
  await require('./grnQcService').assertLabOpen(conn, t);
  return t;
}

/* -------------------------------------------------------- saving a reading */
// First entry needs Create. The person who entered it may correct it with Create until it is submitted.
// Anyone else, or a correction after submitting, needs Edit. Called inside the save transaction, before the UPDATE.
async function assertCanSave(user, t) {
  if (!user) return;   // internal call (no request user)
  const own = Number(t.tested_by) === Number(user.id);
  if (!t.tested_by || (own && t.submit_state !== 'SUBMITTED')) return need(user, t, 'create');
  return need(user, t, 'edit');
}
// After the reading is written (same transaction): history line, and Submit when the user pressed "Save & Submit".
// Returns the test to alert about after the commit (or null).
async function afterSave(conn, user, testId, { submit = false, wasEntered = false } = {}) {
  await require('./labTestService').takeTypedSample(conn, testId, user ? user.id : null);   // same transaction as the save
  if (!user) return null;
  const t = await loadTest(conn, testId, true);
  await logEvent(conn, t, wasEntered ? 'EDITED' : 'ENTERED', user.id);
  if (!submit) return null;
  return submitIn(conn, user, t);
}
const wantsSubmit = (body) => [true, 1, '1', 'true'].includes(body && body.submit);

/* ------------------------------------------------------------------ submit */
// inside the caller's transaction (used by Save & Submit) -> returns the test (for the alert after commit) or null when it was already submitted
async function submitIn(conn, user, t) {
  await need(user, t, 'create');
  if (t.approved_at) throw new AppError('This test is already decided. Use Retest to correct it', 409);
  if (t.submit_state === 'SUBMITTED') return null;   // pressed twice: nothing new, no second alert
  if (t.result !== 'PASS') throw new AppError(t.result === 'FAIL' ? 'A FAIL result is not sent for approval. Use Retest' : 'Mark the result PASS before submitting for approval', 409);
  const miss = missingOf(t);
  if (miss) throw new AppError(`${miss} before submitting for approval`, 409);
  await conn.query("UPDATE lab_tests SET submit_state = 'SUBMITTED', submitted_by = ?, submitted_at = NOW() WHERE id = ?", [user.id, t.id]);
  await logEvent(conn, t, Number(t.attempt_no) > 1 ? 'RESUBMITTED' : 'SUBMITTED', user.id);
  t.submit_state = 'SUBMITTED'; t.submitted_by = user.id;
  return t;
}
async function submit(user, idRaw, ip) {
  const { t, fresh } = await withTransaction(async (conn) => {
    const x = await lockFor(conn, idRaw);
    const r = await submitIn(conn, user, x);
    if (r) await audit({ userId: user.id, action: 'SUBMIT', table: 'lab_tests', recordId: x.id, newValues: { module: x.module }, ip }, conn);
    return { t: x, fresh: !!r };
  });
  if (fresh) await notify.submitted(t, user.id);   // pressed twice -> no second alert (and the dedupe key also stops repeats)
  return detail(user, t.id);
}

/* ------------------------------------------------------------ approve / reject */
async function decide(user, idRaw, body, approve, ip) {
  const remarks = v.optStr(body && body.remarks, approve ? 'Remarks' : 'Reason', 255);
  if (!approve && !remarks) throw new AppError('Enter the reason for rejecting');
  const t = await withTransaction(async (conn) => {
    const x = await lockFor(conn, idRaw);
    await need(user, x, approve ? 'approve' : 'reject');
    if (x.approved_at) throw new AppError('This test has already been decided', 409);
    if (statusOf(x) !== 'WAITING_APPROVAL') throw new AppError('This test has not been submitted for approval yet', 409);
    if (!SELF_OK && [x.tested_by, x.submitted_by].map(Number).includes(Number(user.id))) {
      throw new AppError('You entered or submitted this test, so another authorised person must approve or reject it', 403);
    }
    if (x.result !== 'PASS') throw new AppError(`Only a PASS result can be decided (now ${String(x.result).replace(/_/g, ' ')})`, 409);
    if (approve) { const miss = missingOf(x); if (miss) throw new AppError(`Cannot approve: ${miss.toLowerCase()}`, 409); }
    let qty = approve ? (x.stage === 'PRE_BATCH' ? Number(x.tested_qty) || 1 : 1) : 0;
    if (approve && x.stage === 'RAW_MATERIAL') {
      // the Quality Engineer may approve part of the tested PO quantity; only this much can be accepted by a GRN
      const tested = Number(x.tested_qty) || 0;
      qty = body && body.approved_qty !== undefined && body.approved_qty !== null && String(body.approved_qty).trim() !== ''
        ? v.positive(body.approved_qty, 'Approved quantity', { max: 1e9 }) : tested;
      if (qty > tested + 1e-6) throw new AppError(`Approved quantity cannot be more than the tested quantity (${tested})`);
      if (!(qty > 0)) throw new AppError('Approved quantity must be more than 0');
    }
    await conn.query('UPDATE lab_tests SET approved_by = ?, approved_at = NOW(), qc_approved_qty = ?, qc_remarks = ? WHERE id = ?', [user.id, qty, remarks, x.id]);
    await logEvent(conn, x, approve ? 'APPROVED' : 'REJECTED', user.id, { remarks: x.stage === 'RAW_MATERIAL' && approve ? [remarks, `approved qty ${qty}`].filter(Boolean).join(' · ') : remarks });
    await audit({ userId: user.id, action: approve ? 'APPROVE' : 'REJECT', table: 'lab_tests', recordId: x.id, newValues: { module: x.module, stage: x.stage, remarks }, ip }, conn);
  if (approve && x.stage === 'RAW_MATERIAL' && x.grn_detail_id) await require('./grnQcService').tryRelease(conn, x.grn_detail_id, user.id);
    return x;
  });
  await notify.decided(t, approve, user.id, remarks);
  return detail(user, t.id);
}
const approve = (user, id, body, ip) => decide(user, id, body, true, ip);
const reject = (user, id, body, ip) => decide(user, id, body, false, ip);

/* ------------------------------------------------------------ queue + details */
const BASE = `
  SELECT t.id, t.test_no, t.stage, t.test_type, t.attempt_no, t.root_test_id, t.result, t.observations, t.moisture_pct, t.sample_weight_g,
         t.tare_weight_g, t.total_weight_g, t.final_weight_g, t.inputs_json, t.results_json, t.submit_state, t.submitted_at, t.submitted_by,
         t.tested_by, t.approved_at, t.approved_by, t.qc_approved_qty, t.qc_remarks, t.created_at, t.started_at, t.ended_at, t.is_current,
         t.material_id, t.product_id, t.batch_id, t.lot_id, t.plan_id, t.sample_id, t.created_by, t.tested_qty, t.po_id, t.actual_material_code, po.po_number,
         s.stage AS sample_stage, s.sample_no, m.material_name, m.material_code, p.product_name, b.batch_no, l.lot_no, pl.plan_no,
         tu.full_name AS tested_by_name, su.full_name AS submitted_by_name, au.full_name AS approved_by_name
    FROM lab_tests t
    LEFT JOIN lab_samples s ON s.id = t.sample_id
    LEFT JOIN materials m ON m.id = t.material_id LEFT JOIN product_master p ON p.id = t.product_id
    LEFT JOIN batch_master b ON b.id = t.batch_id LEFT JOIN stock_lots l ON l.id = t.lot_id LEFT JOIN prebatch_plans pl ON pl.id = t.plan_id
    LEFT JOIN users tu ON tu.id = t.tested_by LEFT JOIN users su ON su.id = t.submitted_by LEFT JOIN users au ON au.id = t.approved_by
    LEFT JOIN purchase_order_master po ON po.id = t.po_id`;

async function rights(user) {
  const out = {};
  for (const m of LAB_MODULES) {
    out[m] = { view: await allowed(user, m, 'view'), create: await allowed(user, m, 'create'), edit: await allowed(user, m, 'edit'),
      approve: await allowed(user, m, 'approve'), reject: await allowed(user, m, 'reject') };
  }
  return out;
}

function shape(r, rg, userId) {
  const { moduleOf, nameOf } = require('../utils/labModules');
  const module = moduleOf(r);
  const status = statusOf(r);
  const mine = [r.tested_by, r.submitted_by].map(Number).includes(Number(userId));
  const g = rg[module] || {};
  return {
    id: r.id, test_no: r.test_no, module, test_name: nameOf(r), stage: r.stage, sample_stage: r.sample_stage || null, test_type: r.test_type,
    attempt_no: r.attempt_no, result: r.result, status, status_text: STATUS_TEXT[status],
    reference: r.sample_no || r.lot_no || r.test_no, material_name: r.material_name, material_code: r.material_code,
    actual_material_code: r.actual_material_code || null,   // the Material Code typed by the lab (shown to the approver)
    product_name: r.product_name,
    batch_no: r.batch_no, lot_no: r.lot_no, plan_no: r.plan_no,
    test_date: r.ended_at || r.started_at || r.submitted_at || r.created_at,
    entered_by: r.tested_by_name, submitted_by: r.submitted_by_name, submitted_at: r.submitted_at, approved_by: r.approved_by_name, approved_at: r.approved_at,
    remarks: r.qc_remarks, observations: r.observations, moisture_pct: r.moisture_pct == null ? null : Number(r.moisture_pct),
    po_number: r.po_number || null, tested_qty: r.tested_qty == null ? null : Number(r.tested_qty),
    approved_qty: r.approved_at && r.stage === 'RAW_MATERIAL' ? Number(r.qc_approved_qty) : null,
    inputs: jsonOf(r.inputs_json), results: jsonOf(r.results_json), missing: missingOf(r),
    is_mine: mine,
    can: {
      submit: !!g.create && status === 'PENDING' && r.result === 'PASS' && !!r.is_current,
      approve: !!g.approve && status === 'WAITING_APPROVAL' && (SELF_OK || !mine) && !!r.is_current,
      reject: !!g.reject && status === 'WAITING_APPROVAL' && (SELF_OK || !mine) && !!r.is_current,
    },
  };
}

// GET /lab-approvals?status=WAITING_APPROVAL|DECIDED|ALL&module=lab_pre_cooking
// Shows only tests of modules the user can see. "WAITING_APPROVAL" (default) = the approval queue.
async function queue(user, q = {}) {
  const rg = await rights(user);
  const visible = Object.keys(rg).filter((m) => rg[m].view || rg[m].approve || rg[m].reject);
  const wanted = q.module ? [String(q.module)].filter((m) => visible.includes(m)) : visible;
  if (!wanted.length) return { items: [], rights: rg, counts: {} };
  const st = String(q.status || 'WAITING_APPROVAL').toUpperCase();
  const where = ["t.is_current = 1", "t.stage IN ('RAW_MATERIAL','PRE_BATCH','POST_BATCH','SAMPLE')", "NOT (t.stage = 'RAW_MATERIAL' AND t.submit_state IS NULL)"];
  if (q.test_id) where.push(`t.id = ${Number(q.test_id) || 0}`);
  if (st === 'WAITING_APPROVAL') where.push("t.approved_at IS NULL AND t.result = 'PASS' AND (t.submit_state = 'SUBMITTED' OR t.submit_state IS NULL)");
  else if (st === 'DECIDED') where.push('t.approved_at IS NOT NULL AND t.approved_at >= NOW() - INTERVAL 30 DAY');
  else if (st === 'PENDING') where.push("t.approved_at IS NULL AND (t.submit_state = 'DRAFT' OR (t.submit_state IS NULL AND t.result <> 'PASS'))");
  const [rows] = await pool.query(`${BASE} WHERE ${where.join(' AND ')} ORDER BY COALESCE(t.submitted_at, t.created_at) DESC LIMIT 500`);
  const items = rows.map((r) => shape(r, rg, user.id)).filter((x) => wanted.includes(x.module));
  const counts = {};
  items.forEach((x) => { counts[x.module] = (counts[x.module] || 0) + 1; });
  return { items: items.slice(0, Math.min(Number(q.limit) || 200, 500)), rights: rg, counts };
}

// GET /lab-approvals/:id  -> the test + its full approval history (all attempts of the same test)
async function detail(user, idRaw) {
  const id = v.toId(idRaw, 'lab test');
  const [[r]] = await pool.query(`${BASE} WHERE t.id = ?`, [id]);
  if (!r) throw new AppError('Lab test not found', 404);
  const rg = await rights(user);
  const out = shape(r, rg, user.id);
  if (!(rg[out.module] && (rg[out.module].view || rg[out.module].approve)) && out.module !== 'qc') throw new AppError('You do not have permission to view this test', 403);
  if (r.stage === 'RAW_MATERIAL') {   // every selected purchase test with its reference code and readings, for the Quality Engineer to verify
    const [comps] = await pool.query('SELECT test_code, ref_code, result, inputs_json, results_json, observations FROM lab_test_components WHERE test_id = ? ORDER BY id', [r.id]);
    out.components = comps.map((c) => ({ test_code: c.test_code, ref_code: c.ref_code, result: c.result, inputs: jsonOf(c.inputs_json), results: jsonOf(c.results_json), observations: c.observations }));
  }
  const [ev] = await pool.query(
    `SELECT e.id, e.test_id, t.attempt_no, e.action, e.result, e.remarks, e.created_at, u.full_name AS user_name
       FROM lab_test_events e JOIN users u ON u.id = e.user_id JOIN lab_tests t ON t.id = e.test_id
      WHERE e.root_test_id = ? ORDER BY e.id`, [r.root_test_id || r.id]);
  return { ...out, history: ev };
}

// GET /lab-approvals/rights : what the logged-in person may do per lab module (the app hides buttons with it; the API still checks)
const myRights = async (user) => rights(user);

module.exports = { statusOf, STATUS_TEXT, missingOf, logEvent, need, assertCanSave, afterSave, wantsSubmit, submit, submitIn, approve, reject, queue, detail, myRights, DECIDED_HERE };