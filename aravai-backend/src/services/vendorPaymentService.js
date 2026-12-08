// Order Payment: what was paid to the vendor against a PO (advance / partial / final).
//   PO amount, GRN value (accepted goods), paid so far and outstanding come from purchaseOrderService.
//   Payment status per PO: UNPAID / PARTIALLY_PAID / PAID.  A payment can never be more than the outstanding amount.
//   FINAL must settle the outstanding amount exactly.  Cancel = the amount is outstanding again.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const orders = require('./purchaseOrderService');

const HEAD_SELECT = `
  SELECT vp.*, p.po_number, p.total_amount AS po_amount, p.status AS po_status, vn.vendor_code, vn.vendor_name,
         u.full_name AS created_by_name, cu.full_name AS cancelled_by_name
    FROM vendor_payments vp
    JOIN purchase_order_master p ON p.id = vp.po_id
    JOIN vendors vn ON vn.id = vp.vendor_id
    JOIN users u ON u.id = vp.created_by
    LEFT JOIN users cu ON cu.id = vp.cancelled_by`;

const shape = (r) => ({ ...r, payment_date: String(r.payment_date).slice(0, 10), amount: Number(r.amount), po_amount: Number(r.po_amount) });

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'payment id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE vp.id = ?`, [id]);
  if (!rows.length) throw new AppError('Payment not found', 404);
  return shape(rows[0]);
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(vp.payment_no LIKE ? OR p.po_number LIKE ? OR vn.vendor_name LIKE ? OR vp.reference_no LIKE ?)');
    args.push(like, like, like, like);
  }
  if (q.po_id) { where.push('vp.po_id = ?'); args.push(v.toId(q.po_id, 'PO id')); }
  if (q.vendor_id) { where.push('vp.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  if (q.status) { where.push('vp.status = ?'); args.push(P.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status')); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM vendor_payments vp JOIN purchase_order_master p ON p.id = vp.po_id JOIN vendors vn ON vn.id = vp.vendor_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY vp.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [[sum]] = await pool.query(`SELECT COALESCE(SUM(CASE WHEN vp.status = 'POSTED' THEN vp.amount END), 0) AS paid ${from} ${w}`, args);
  return { items: rows.map(shape), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary: { paid: Number(sum.paid) } };
}

// Totals of every PO a vendor has (for the payment screen)
async function vendorSummary(vendorIdRaw) {
  const vendorId = v.toId(vendorIdRaw, 'vendor id');
  const res = await orders.list({ vendor_id: vendorId, payable: 'true', limit: 100 });
  const pos = res.items;
  const sum = (k) => P.r2(pos.reduce((s, p) => s + p[k], 0));
  return { vendor_id: vendorId, po_count: pos.length, po_amount: sum('total_amount'), grn_value: sum('grn_value'), paid: sum('paid_amount'),
    outstanding: sum('outstanding'), orders: pos };
}

async function create(body, userId, ip) {
  const poId = v.toId(body.po_id, 'purchase order');
  const amount = v.positive(body.amount, 'Amount', { max: 999999999999, decimals: 2 });
  const date = v.date(body.payment_date, 'Payment date');
  const type = P.enumOf(body.payment_type, P.PAYMENT_TYPES, 'Payment type');
  const mode = P.enumOf(body.payment_mode, P.PAYMENT_MODES, 'Payment mode');
  const paidFrom = v.optStr(body.paid_from, 'Paid from (account)', 100);
  const refNo = v.optStr(body.reference_no, 'Reference / transaction number', 60);
  if (mode !== 'CASH' && !refNo) throw new AppError('Enter the reference / transaction / cheque number');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);

  return withTransaction(async (conn) => {
    await conn.query('SELECT id FROM purchase_order_master WHERE id = ? FOR UPDATE', [poId]); // one payment at a time per PO
    const po = await orders.getById(poId, conn);
    if (!P.PO_PAYABLE.includes(po.status)) throw new AppError(`PO ${po.po_number} is ${po.status.toLowerCase().replace(/_/g, ' ')}. Payments can be recorded only for an approved PO`);
    if (body.vendor_id && Number(body.vendor_id) !== po.vendor_id) throw new AppError(`PO ${po.po_number} belongs to ${po.vendor_name}`);
    if (date < po.po_date) throw new AppError('Payment date cannot be before the PO date');
    if (amount > po.outstanding + 0.004) throw new AppError(`Only ${po.outstanding.toFixed(2)} is outstanding on PO ${po.po_number}`);
    if (type === 'FINAL' && Math.abs(amount - po.outstanding) > 0.004) throw new AppError(`A final payment must settle the outstanding amount (${po.outstanding.toFixed(2)})`);
    if (type === 'ADVANCE' && po.grn_count > 0) throw new AppError('Goods were already received against this PO. Record a partial or final payment instead of an advance');

    const no = await nextNumber(conn, 'VPAY');
    const [r] = await conn.query(
      `INSERT INTO vendor_payments (payment_no, payment_date, vendor_id, po_id, payment_type, amount, payment_mode, paid_from, reference_no, remarks, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      [no, date, po.vendor_id, poId, type, amount, mode, paidFrom, refNo, remarks, userId]);
    await audit({ userId, action: 'CREATE', table: 'vendor_payments', recordId: r.insertId, newValues: { payment_no: no, po_id: poId, amount, type, mode }, ip }, conn);
    const after = await orders.getById(poId, conn);
    return { ...(await getById(r.insertId, conn)), po_paid: after.paid_amount, po_outstanding: after.outstanding, po_payment_status: after.payment_status };
  });
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'payment id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[p]] = await conn.query('SELECT * FROM vendor_payments WHERE id = ? FOR UPDATE', [id]);
    if (!p) throw new AppError('Payment not found', 404);
    if (p.status !== 'POSTED') throw new AppError(`Payment ${p.payment_no} is already cancelled`);
    await conn.query("UPDATE vendor_payments SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CANCEL', table: 'vendor_payments', recordId: id, oldValues: { status: 'POSTED', amount: Number(p.amount) }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

module.exports = { list, getById, vendorSummary, create, cancel };
