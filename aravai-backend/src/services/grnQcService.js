// Quality Check -> Approval -> Stock (tryRelease, once) -> Raw Material Lab Test (when configured). A failed test holds that GRN's remaining stock.
const { pool, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const { audit } = require('../utils/audit');
const stock = require('./stockService');

const event = (conn, lineId, action, userId, remarks = null) =>
  conn.query('INSERT INTO grn_qc_events (grn_detail_id, action, remarks, user_id) VALUES (?,?,?,?)', [lineId, action, remarks, userId]);

async function lockLine(conn, lineId) {
  const [[l]] = await conn.query(
    `SELECT d.*, g.grn_no, g.status AS grn_status, g.po_id, g.vendor_id, g.invoice_no, g.challan_no
       FROM grn_details d JOIN grn_master g ON g.id = d.grn_id WHERE d.id = ? FOR UPDATE`, [lineId]);
  if (!l || !l.physical_status) throw new AppError('GRN item not found in Physical QC', 404);
  if (l.grn_status !== 'POSTED') throw new AppError(`GRN ${l.grn_no} is cancelled`, 409);
  return l;
}

// called by GRN create, in its transaction
async function openLine(conn, { grnDetailId, labRequired }) {
  await conn.query("UPDATE grn_details SET raw_qc_status = 'PENDING', physical_status = 'PENDING', approval_status = 'PENDING', lab_required = ? WHERE id = ?",
    [labRequired ? 1 : 0, grnDetailId]);
}   // no Lab Test yet: it is created after the stock entry

// Lab entry / submit / approve / retest of a raw material test is allowed only after Quality Check approval
async function assertLabOpen(conn, t) {
  if (t.stage !== 'RAW_MATERIAL') return;
  if (!t.grn_detail_id) throw new AppError('This Lab Test was made before GRN. It is kept as history. A new test is created after GRN and Quality Check approval', 409);
  const [[l]] = await conn.query(
    'SELECT d.approval_status, d.raw_qc_status, g.status FROM grn_details d JOIN grn_master g ON g.id = d.grn_id WHERE d.id = ?', [t.grn_detail_id]);
  if (!l || l.status !== 'POSTED' || l.approval_status !== 'APPROVED' || l.raw_qc_status === 'REJECTED') {
    throw new AppError('Lab Test is closed: the GRN item is cancelled, rejected or its Quality Check is not approved', 409);
  }
}

// manual receipts / IN corrections must not add raw material (covers and direct-to-Finished-Goods items as before)
async function assertManualStockAllowed(conn, materialId) {
  const [[m]] = await conn.query('SELECT material_name, material_type FROM materials WHERE id = ?', [materialId]);
  if (!m || m.material_type === 'COVER') return;
  if ((await require('../utils/directFg').labFree(conn, [materialId])).has(materialId)) return;
  throw new AppError(`${m.material_name} is a raw material. Its stock can be added only through GRN and Quality Check approval`, 409);
}

// releases the stock when EVERY condition is met; otherwise does nothing
async function tryRelease(conn, lineId, userId) {
  const l = await lockLine(conn, lineId);
  if (l.stock_txn_id || l.raw_qc_status !== 'PENDING') return false;      // never posted twice
  if (l.physical_status !== 'ACCEPTED' || l.approval_status !== 'APPROVED') return false;
  let qty = Number(l.accepted_qty);
  const test = null;   // Lab Testing happens AFTER stock entry
  const [[po]] = await conn.query('SELECT id, po_number, indent_id FROM purchase_order_master WHERE id = ? FOR UPDATE', [l.po_id]);
  const [[m]] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ? FOR UPDATE', [l.material_id]);
  const [[pd]] = await conn.query('SELECT unit, ordered_qty, line_total, gst_amount FROM purchase_order_details WHERE id = ?', [l.po_detail_id]);
  const [[vn]] = await conn.query('SELECT vendor_name FROM vendors WHERE id = ?', [l.vendor_id]);
  const unit = String(m.unit || '').trim();
  if (!unit) {
    if (!pd.unit) throw new AppError(`${m.material_name} has no unit. Set its unit in Material Master first`);
    await conn.query('UPDATE materials SET unit = ? WHERE id = ?', [pd.unit, m.id]);
  } else if (pd.unit && unit.toUpperCase() !== String(pd.unit).toUpperCase()) {
    throw new AppError(`${m.material_name} is stocked in ${unit} but the PO is in ${pd.unit}`);
  }
  const [[net]] = await conn.query("SELECT COALESCE(SUM(qty_kg), 0) AS k FROM lab_sample_consumption WHERE grn_detail_id = ? AND status = 'NETTED'", [lineId]);
  const factor = String(unit || pd.unit).toUpperCase() === 'GRAM' ? 1000 : 1;
  const stockQty = Math.max(Math.round((qty - Number(net.k) * factor) * 1e6) / 1e6, 0);
  let txnId = null;
  if (stockQty > 0) {
    const ordered = Number(pd.ordered_qty);
    const res = await stock.postTxn(conn, {
      material_id: m.id, direction: 'IN', txn_type: 'INWARD', qty: stockQty, txn_date: v.date(null), vendor_id: l.vendor_id, agency_supplier: vn.vendor_name,
      purpose: `GRN ${l.grn_no} released after QC (PO ${po.po_number})`, reference_type: 'PO', reference_no: l.invoice_no || l.challan_no,
      po_id: l.po_id, indent_id: po.indent_id, grn_no: l.grn_no, entered_by: userId,
      unit_cost: ordered > 0 ? Math.max((Number(pd.line_total) - Number(pd.gst_amount || 0)) / ordered, 0) : 0, skip_lot_sync: true,
    });
    txnId = res.txn_id;
  }
  await conn.query(
    `UPDATE grn_details SET accepted_qty = ?, rejected_qty = ?, line_value = ?, stock_txn_id = ?, raw_qc_status = ?, qc_approved_qty = ?, qc_by = ?, qc_at = NOW(), lab_test_id = ? WHERE id = ?`,
    [qty, P.r3(Number(l.received_qty) - qty), P.r2(qty * Number(l.unit_cost)), txnId, qty >= Number(l.accepted_qty) - P.EPS ? 'APPROVED' : 'PARTIAL', qty, userId, test ? test.id : null, lineId]);
  if (test) await conn.query('UPDATE lab_tests SET consumed_qty = consumed_qty + ? WHERE id = ?', [qty, test.id]);
  if (txnId) await require('./stockLotService').createGrnLot(conn, {
    material_id: l.material_id, grn_detail_id: lineId, lot_no: `${l.grn_no}-${lineId}`, qty: stockQty, lab_test_id: test ? test.id : null, po_approved: 1,
  });
  await refresh(conn, l);
  await event(conn, lineId, 'STOCK_RELEASED', userId, `qty ${qty}`);
  if (txnId) await openLabTest(conn, l, stockQty, userId);
  return true;
}
// Raw Material Lab Test of the received stock, only for materials that have tests configured
async function openLabTest(conn, l, qty, userId) {
  const lab = require('./labTestService');
  if (!(await lab.requiresRawTest(conn, l.material_id))) return;
  const [[has]] = await conn.query("SELECT id FROM lab_tests WHERE grn_detail_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1 LIMIT 1", [l.id]);
  if (has) return;
  await conn.query('UPDATE grn_details SET lab_required = 1 WHERE id = ?', [l.id]);
  await lab.createForGrnLine(conn, { grnDetailId: l.id, poId: l.po_id, poDetailId: l.po_detail_id, materialId: l.material_id, qty, userId });
}

// after the approval is committed; a failure here never undoes it
async function notifyLab(lineId, grnNo, actorId) {
  try {
    const [[t]] = await pool.query("SELECT id, test_no FROM lab_tests WHERE grn_detail_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1 AND result = 'PENDING' LIMIT 1", [lineId]);
    if (!t) return;
    const who = (await require('../utils/permissionUsers').usersWith('lab_raw', 'create')).filter((u) => Number(u) !== Number(actorId));
    if (!who.length) return;
    await require('./notificationService').notify({
      type: 'LAB_TEST_PENDING', severity: 'warning', title: 'Raw material lab test pending',
      message: `${grnNo}: stock added. ${t.test_no} is ready for testing.`,
      screen: 'RawLabTestList', params: { test_id: t.id }, dedupeKey: `lab-new-${t.id}`, userIds: who,
    });
  } catch (e) { console.error('Lab notification failed:', e.message); }
}

// remaining stock of a failed lab test is returned / written off
async function rejectHeld(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'GRN item');
  const remarks = v.reqStr(body.remarks, 'Reason', 255);
  return withTransaction(async (conn) => {
    const l = await lockLine(conn, id);
    const lots = require('./stockLotService');
    const [held] = await lots.heldLots(conn, l.material_id);
    const lot = held.find((h) => Number(h.grn_detail_id) === Number(id));
    if (!lot) throw new AppError('This item has no stock on Hold', 409);
    const qty = Number(lot.remaining_qty);
    await lots.consumeSample(conn, lot.id, qty);
    await stock.postTxn(conn, {
      material_id: l.material_id, direction: 'OUT', txn_type: 'ISSUE', qty, txn_date: v.date(null), vendor_id: l.vendor_id,
      purpose: `Rejected after lab test (${l.grn_no}): ${remarks}`.slice(0, 250), reference_type: 'ADJUSTMENT', reference_no: l.grn_no,
      po_id: l.po_id, grn_no: l.grn_no, grn_detail_id: id, entered_by: userId, skip_lot_sync: true,
    });
    await event(conn, id, 'STOCK_REJECTED', userId, `${qty}: ${remarks}`.slice(0, 250));
    await audit({ userId, action: 'REJECT', table: 'grn_details', recordId: id, newValues: { rejected_stock: qty, remarks }, ip }, conn);
    return { id, qty };
  });
}

async function refresh(conn, l) {
  await conn.query('UPDATE grn_master SET grn_value = (SELECT COALESCE(SUM(line_value), 0) FROM grn_details WHERE grn_id = ?) WHERE id = ?', [l.grn_id, l.grn_id]);
  await require('./purchaseOrderService').refreshReceipt(conn, l.po_id);
}

async function physical(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'GRN item');
  const status = P.enumOf(body.status, ['ACCEPTED', 'REJECTED'], 'QC status');
  const f = ['physical_condition', 'appearance', 'packaging_condition'].map((k) => v.reqStr(body[k], k.replace(/_/g, ' '), 100));
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (status === 'REJECTED' && !remarks) throw new AppError('Enter the reason for rejecting');
  const saved = await withTransaction(async (conn) => {
    const l = await lockLine(conn, id);
    if (l.approval_status !== 'PENDING' || l.raw_qc_status !== 'PENDING') throw new AppError('Already decided by the Production Head', 409);
    await conn.query(
      `UPDATE grn_details SET physical_status = ?, physical_condition = ?, appearance = ?, packaging_condition = ?,
              physical_remarks = ?, checked_by = ?, checked_at = NOW() WHERE id = ?`, [status, ...f, remarks, userId, id]);
    await event(conn, id, `PHYSICAL_${status}`, userId, remarks);
    await audit({ userId, action: 'UPDATE', table: 'grn_details', recordId: id, newValues: { physical_status: status, remarks }, ip }, conn);
    return { id, grnNo: l.grn_no };
  });
  await notifyApprovers(saved, userId);
  return { id };
}

// tells everyone with Quality Check Approval (except the submitter); a failure here never undoes the submission
async function notifyApprovers({ id, grnNo }, actorId) {
  try {
    const who = (await require('../utils/permissionUsers').usersWith('quality_check', 'approve')).filter((u) => Number(u) !== Number(actorId));
    if (!who.length) return;
    await require('./notificationService').notify({
      type: 'QC_SUBMITTED', severity: 'warning', title: 'Quality Check waiting for approval',
      message: `${grnNo}: inspection submitted. Please approve or reject.`,
      screen: 'QualityCheck', params: { id }, dedupeKey: `qc-${id}-${Date.now()}`, userIds: who,
    });
  } catch (e) { console.error('QC notification failed:', e.message); }
}

async function decide(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'GRN item');
  const decision = P.enumOf(body.decision, ['APPROVED', 'REJECTED'], 'Decision');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (decision === 'REJECTED' && !remarks) throw new AppError('Enter the reason for rejecting');
  const out = await withTransaction(async (conn) => {
    const l = await lockLine(conn, id);
    if (l.raw_qc_status !== 'PENDING') throw new AppError('This item is already released or rejected', 409);
    if (l.physical_status === 'PENDING') throw new AppError('Physical QC is not completed', 409);
    if (decision === 'APPROVED') {
      if (l.approval_status !== 'PENDING') throw new AppError('Already approved', 409);
      if (l.physical_status !== 'ACCEPTED') throw new AppError('Physical QC rejected this material. It can only be rejected', 409);
      if (Number(l.checked_by) === Number(userId)) throw new AppError('You submitted this Quality Check, so another person must approve it', 403);
    }
    await conn.query('UPDATE grn_details SET approval_status = ?, approval_by = ?, approval_at = NOW(), approval_remarks = ? WHERE id = ?', [decision, userId, remarks, id]);
    await event(conn, id, `PRODUCTION_${decision}`, userId, remarks);
    await audit({ userId, action: decision === 'APPROVED' ? 'APPROVE' : 'REJECT', table: 'grn_details', recordId: id, newValues: { approval_status: decision, remarks }, ip }, conn);
    if (decision === 'REJECTED') {
      await conn.query("UPDATE grn_details SET raw_qc_status = 'REJECTED', accepted_qty = 0, rejected_qty = received_qty, line_value = 0, qc_approved_qty = 0 WHERE id = ?", [id]);
      await refresh(conn, l);
    } else {
      await tryRelease(conn, id, userId);
    }
    return { id, grnNo: l.grn_no };
  });
  if (decision === 'APPROVED') await notifyLab(id, out.grnNo, userId);
  return { id };
}

async function list(q = {}) {
  const [rows] = await pool.query(
    `SELECT d.id, g.grn_no, g.status AS grn_status, p.po_number, vn.vendor_name, m.material_name, pd.unit, d.received_qty, d.accepted_qty, d.rejected_qty,
            d.raw_qc_status, d.material_id, d.stock_txn_id, d.lab_required, d.physical_status, d.checked_by, m.material_code, g.invoice_no, g.challan_no, DATE_FORMAT(g.grn_date, '%d-%m-%Y') AS grn_date, d.physical_condition, d.appearance, d.packaging_condition,
            d.quantity_condition, d.physical_remarks, cu.full_name AS checked_by_name, d.checked_at, d.approval_status, au.full_name AS approval_by_name,
            d.approval_at, d.approval_remarks, t.test_no, t.result AS lab_result, t.submit_state, t.approved_at AS lab_approved_at, t.qc_approved_qty,
            st.inward_qty AS released_qty
       FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN purchase_order_master p ON p.id = g.po_id
       JOIN vendors vn ON vn.id = g.vendor_id JOIN purchase_order_details pd ON pd.id = d.po_detail_id JOIN materials m ON m.id = d.material_id
       LEFT JOIN users cu ON cu.id = d.checked_by LEFT JOIN users au ON au.id = d.approval_by
       LEFT JOIN lab_tests t ON t.grn_detail_id = d.id AND t.is_current = 1
       LEFT JOIN material_stock_transactions st ON st.id = d.stock_txn_id
      WHERE d.physical_status IS NOT NULL ${q.all ? '' : "AND d.raw_qc_status = 'PENDING' AND g.status = 'POSTED'"}
      ORDER BY d.id DESC LIMIT 200`);
  if (!rows.length) return { items: [] };
  const [ev] = await pool.query(
    'SELECT e.grn_detail_id, e.action, e.remarks, e.created_at, u.full_name AS user_name FROM grn_qc_events e JOIN users u ON u.id = e.user_id WHERE e.grn_detail_id IN (?) ORDER BY e.id',
    [rows.map((r) => r.id)]);
  const lab = (r) => (!Number(r.lab_required) ? 'NOT_REQUIRED' : !r.lab_result || r.lab_result === 'PENDING' ? 'PENDING' : r.lab_result !== 'PASS' ? r.lab_result
    : r.submit_state == null || (r.lab_approved_at && Number(r.qc_approved_qty) > 0) ? 'APPROVED' : r.lab_approved_at ? 'REJECTED' : 'AWAITING_APPROVAL');
  const lots = require('./stockLotService');
  const held = new Map();
  for (const mid of new Set(rows.map((r) => r.material_id))) {
    const [h] = await lots.heldLots(pool, mid);
    h.forEach((x) => held.set(Number(x.grn_detail_id), Number(x.remaining_qty)));
  }
  return { items: rows.map((r) => ({
    ...r, held_qty: held.get(Number(r.id)) || 0, lab_status: lab(r), received_qty: Number(r.received_qty), rejected_qty: Number(r.rejected_qty),
    pending_qty: r.raw_qc_status === 'PENDING' && r.grn_status === 'POSTED' ? Number(r.accepted_qty) : 0,
    available_qty: r.grn_status === 'POSTED' ? Number(r.released_qty || 0) : 0,
    history: ev.filter((e) => e.grn_detail_id === r.id),
  })) };
}

module.exports = { assertLabOpen, assertManualStockAllowed, openLine, tryRelease, physical, decide, rejectHeld, list };