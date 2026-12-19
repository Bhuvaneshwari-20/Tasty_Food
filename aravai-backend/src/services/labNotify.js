// Bell / mobile push alerts of lab tests. Always called AFTER the transaction has committed, and never throws:
// an alert problem must not fail the save. Recipients are decided by User & Access (utils/permissionUsers.js):
//   waiting for approval -> users holding Approve on that test's module (never the person who submitted it)
//   approved / rejected  -> the person who entered / submitted it + users who can enter that test
//   production blocked   -> users holding Approve on the module that is still pending
const { pool } = require('../config/db');
const notifications = require('./notificationService');
const { usersWith } = require('../utils/permissionUsers');
const { NAME } = require('../utils/labModules');

const SCREEN = 'LabApprovals';   // opens the exact test from params.test_id (kept as a link target; no longer in the sidebar)
// Raw Material tests open in their own screen (Purchase > Raw Material Lab Test), which opens the test from params.test_id
const screenOf = (t) => (t && t.module === 'lab_raw' && t.stage === 'RAW_MATERIAL' ? 'RawLabTestList' : SCREEN);
const ids = (list, except = []) => [...new Set(list.map(Number).filter((n) => Number.isInteger(n) && n > 0 && !except.map(Number).includes(n)))];

// what the alert says about the test: "Pre-Sensory Moisture LAB-2026-0123 - Chilli Powder (lot L-12)"
async function describe(t) {
  const [[r]] = await pool.query(
    `SELECT m.material_name, p.product_name, b.batch_no, l.lot_no, pl.plan_no
       FROM lab_tests t LEFT JOIN materials m ON m.id = t.material_id LEFT JOIN product_master p ON p.id = t.product_id
       LEFT JOIN batch_master b ON b.id = t.batch_id LEFT JOIN stock_lots l ON l.id = t.lot_id LEFT JOIN prebatch_plans pl ON pl.id = t.plan_id
      WHERE t.id = ?`, [t.id]);
  const what = (r && (r.material_name || r.product_name)) || '';
  const where = r ? [r.batch_no && `batch ${r.batch_no}`, r.lot_no && `lot ${r.lot_no}`, r.plan_no && `plan ${r.plan_no}`].filter(Boolean).join(', ') : '';
  return `${t.test_no}${what ? ` - ${what}` : ''}${where ? ` (${where})` : ''}`;
}

async function safe(label, fn) {
  try { return await fn(); } catch (e) { console.error(`Lab alert ${label}:`, e.message); return { created: 0, error: e.message }; }
}

// t: loaded test (utils/labModules.loadTest). resubmitted = attempt after a rejection / retest
function submitted(t, actorId) {
  return safe('submitted', async () => {
    const approvers = ids(await usersWith(t.module, 'approve'), [actorId]);
    if (!approvers.length) return { created: 0, no_approver: true };
    const again = Number(t.attempt_no) > 1;
    return notifications.notify({
      type: again ? 'LAB_RESUBMITTED' : 'LAB_SUBMITTED', severity: 'warning', phone: false,
      title: `${t.test_name} ${again ? 'resubmitted' : 'waiting for approval'}`.slice(0, 120),
      message: `${await describe(t)} was ${again ? `corrected (attempt ${t.attempt_no}) and ` : ''}submitted for approval.`,
      screen: screenOf(t), params: { test_id: t.id }, dedupeKey: `lab-sub-${t.id}`,
      processType: 'LAB_TEST', processId: t.id, batchId: t.batch_id || null, userIds: approvers,
    });
  });
}

function decided(t, approved, actorId, remarks) {
  return safe('decided', async () => {
    const people = ids([t.submitted_by, t.tested_by, t.created_by, ...(await usersWith(t.module, 'create'))], [actorId]);
    if (!people.length) return { created: 0 };
    return notifications.notify({
      type: approved ? 'LAB_APPROVED' : 'LAB_REJECTED', severity: approved ? 'success' : 'danger', phone: false,
      title: `${t.test_name} ${approved ? 'approved' : 'rejected'}`.slice(0, 120),
      message: `${await describe(t)} was ${approved ? 'approved' : `rejected${remarks ? `: ${remarks}` : ''}. Correct it with Retest`}.`,
      screen: screenOf(t), params: { test_id: t.id }, dedupeKey: `lab-dec-${t.id}`,
      processType: 'LAB_TEST', processId: t.id, batchId: t.batch_id || null, userIds: people,
    });
  });
}

// pending: [{ module, text }] from prebatchService.evaluatePlan. One alert per plan, module and day.
function productionBlocked(plan, pending, actorId) {
  return safe('blocked', async () => {
    const day = new Date().toISOString().slice(0, 10);
    let created = 0;
    for (const mod of [...new Set(pending.map((p) => p.module))]) {
      const who = ids(await usersWith(mod, 'approve'), [actorId]);
      if (!who.length) continue;
      const lines = pending.filter((p) => p.module === mod).map((p) => p.text).slice(0, 3).join('; ');
      const r = await notifications.notify({
        type: 'LAB_BLOCKED', severity: 'danger', phone: false,
        title: `Batching blocked: ${NAME[mod]} approval pending`.slice(0, 120),
        message: `Plan ${plan.plan_no} (${plan.product_name}) cannot go to Batching. ${lines}`,
        screen: SCREEN, params: { module: mod }, dedupeKey: `lab-block-${plan.id}-${mod}-${day}`,
        processType: 'PREBATCH', processId: plan.id, userIds: who,
      });
      created += r.created || 0;
    }
    return { created };
  });
}

// Raw material PO test passed in the lab: the GRN QC decision is next (Raw Material Lab Test approvers + old QC approvers)
function rawReady(t, actorId) {
  return safe('raw ready', async () => {
    const who = ids([...(await usersWith('lab_raw', 'approve')), ...(await usersWith('qc', 'approve'))], [actorId]);
    if (!who.length) return { created: 0 };
    return notifications.notify({
      type: 'LAB_SUBMITTED', severity: 'warning', phone: false,
      title: 'Raw Material Lab Test waiting for approval',
      message: `${await describe(t)} passed in the lab and waits for the GRN QC approval.`,
      screen: 'RawLabTestList', params: { test_id: t.id }, dedupeKey: `lab-raw-${t.id}`,
      processType: 'LAB_TEST', processId: t.id, userIds: who,
    });
  });
}

module.exports = { submitted, decided, productionBlocked, rawReady, SCREEN };
