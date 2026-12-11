// Customer Receipt = money received from a customer: against one invoice, or against the customer's opening balance.
// Never more than what is outstanding. Non-cash receipts need a reference (UTR / cheque no).
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');

const HEAD_SELECT = `
  SELECT r.*, c.customer_code, c.customer_name, i.invoice_no, i.invoice_date, u.full_name AS created_by_name, cu.full_name AS cancelled_by_name
    FROM customer_receipts r
    JOIN customers c ON c.id = r.customer_id
    JOIN users u ON u.id = r.created_by
    LEFT JOIN sales_invoices i ON i.id = r.invoice_id
    LEFT JOIN users cu ON cu.id = r.cancelled_by`;
const day = (d) => (d ? String(d).slice(0, 10) : null);
const shape = (r) => ({ ...r, receipt_date: day(r.receipt_date), invoice_date: day(r.invoice_date), amount: Number(r.amount) });

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'receipt id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE r.id = ?`, [id]);
  if (!rows.length) throw new AppError('Receipt not found', 404);
  return shape(rows[0]);
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) { const like = `%${search}%`; where.push('(r.receipt_no LIKE ? OR c.customer_name LIKE ? OR i.invoice_no LIKE ? OR r.reference_no LIKE ?)'); args.push(like, like, like, like); }
  if (q.status) { where.push('r.status = ?'); args.push(S.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status')); }
  if (q.customer_id) { where.push('r.customer_id = ?'); args.push(v.toId(q.customer_id, 'customer')); }
  if (q.from) { where.push('r.receipt_date >= ?'); args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (q.to) { where.push('r.receipt_date <= ?'); args.push(v.date(q.to, 'To', { allowFuture: true })); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM customer_receipts r JOIN customers c ON c.id = r.customer_id LEFT JOIN sales_invoices i ON i.id = r.invoice_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY r.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [[sum]] = await pool.query(`SELECT COALESCE(SUM(r.amount), 0) AS t ${from} ${w ? `${w} AND` : 'WHERE'} r.status = 'POSTED'`, args);
  return { items: rows.map(shape), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary: { received: S.r2(sum.t) } };
}

// what is still to be collected: per open invoice + the opening balance
// (an invoice owes its total - receipts - REFUND / CREDIT credit notes posted against it)
async function dues(customerIdRaw, db = pool) {
  const id = v.toId(customerIdRaw, 'customer');
  const [[c]] = await db.query('SELECT id, customer_name, opening_balance FROM customers WHERE id = ?', [id]);
  if (!c) throw new AppError('Customer not found', 404);
  const [[op]] = await db.query("SELECT COALESCE(SUM(amount), 0) AS r FROM customer_receipts WHERE customer_id = ? AND invoice_id IS NULL AND status = 'POSTED'", [id]);
  const [inv] = await db.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.due_date, i.total_amount, ${S.creditedSql('i')} AS credited,
            COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.invoice_id = i.id AND r.status = 'POSTED'), 0) AS received
       FROM sales_invoices i WHERE i.customer_id = ? AND i.status = 'POSTED' ORDER BY i.invoice_date, i.id`, [id]);
  const invoices = inv.map((i) => ({ id: i.id, invoice_no: i.invoice_no, invoice_date: day(i.invoice_date), due_date: day(i.due_date),
    total_amount: Number(i.total_amount), received: Number(i.received), credited: Number(i.credited),
    outstanding: S.r2(Number(i.total_amount) - Number(i.received) - Number(i.credited)) })).filter((i) => i.outstanding > 0.004);
  const opening = S.r2(Math.max(Number(c.opening_balance) - Number(op.r), 0));
  return { customer_id: c.id, customer_name: c.customer_name, opening_outstanding: opening, invoices,
    total_outstanding: S.r2(opening + invoices.reduce((a, i) => a + i.outstanding, 0)) };
}

async function create(body, userId, ip) {
  return withTransaction((conn) => createIn(conn, body, userId, ip));
}

// Inside the caller's transaction (also used by Dispatch -> "payment collected at delivery")
async function createIn(conn, body, userId, ip) {
  const customerId = v.toId(body.customer_id, 'customer');
  const invoiceId = body.invoice_id ? v.toId(body.invoice_id, 'invoice') : null;
  const date = v.date(body.receipt_date, 'Receipt date');
  const amount = v.positive(body.amount, 'Amount', { decimals: 2 });
  const mode = S.enumOf(body.payment_mode, S.PAYMENT_MODES, 'Payment mode');
  const ref = v.optStr(body.reference_no, 'Reference number', 60);
  if (mode !== 'CASH' && !ref) throw new AppError('Enter the UTR / cheque / transaction number');
  const receivedIn = v.optStr(body.received_in, 'Received in (account)', 100);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  {
    const [[c]] = await conn.query('SELECT id, customer_name FROM customers WHERE id = ? FOR UPDATE', [customerId]);
    if (!c) throw new AppError('Customer not found', 404);
    const d = await dues(customerId, conn);
    if (invoiceId) {
      const [[inv]] = await conn.query('SELECT id, invoice_no, invoice_date, customer_id, status FROM sales_invoices WHERE id = ? FOR UPDATE', [invoiceId]);
      if (!inv || inv.customer_id !== customerId) throw new AppError('Invoice not found for this customer', 404);
      if (inv.status !== 'POSTED') throw new AppError(`Invoice ${inv.invoice_no} is cancelled`);
      if (date < day(inv.invoice_date)) throw new AppError('Receipt date cannot be before the invoice date');
      const open = d.invoices.find((x) => x.id === invoiceId);
      const due = open ? open.outstanding : 0;
      if (due <= 0) throw new AppError(`Invoice ${inv.invoice_no} is fully paid`);
      if (amount > due + 0.004) throw new AppError(`Only ${due} is outstanding on invoice ${inv.invoice_no}`);
    } else {
      if (d.opening_outstanding <= 0) throw new AppError('Select the invoice this money is for (there is no opening balance to collect)');
      if (amount > d.opening_outstanding + 0.004) throw new AppError(`Only ${d.opening_outstanding} of the opening balance is outstanding. Select an invoice for the rest`);
    }
    const no = await nextNumber(conn, 'RECEIPT');
    const [r] = await conn.query(
      `INSERT INTO customer_receipts (receipt_no, receipt_date, customer_id, invoice_id, amount, payment_mode, received_in, reference_no, remarks, status, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,'POSTED',?)`, [no, date, customerId, invoiceId, amount, mode, receivedIn, ref, remarks, userId]);
    await audit({ userId, action: 'CREATE', table: 'customer_receipts', recordId: r.insertId, newValues: { receipt_no: no, customer_id: customerId, invoice_id: invoiceId, amount, mode }, ip }, conn);
    const after = await dues(customerId, conn);
    return { ...(await getById(r.insertId, conn)), customer_outstanding: after.total_outstanding };
  }
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'receipt id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[r]] = await conn.query('SELECT * FROM customer_receipts WHERE id = ? FOR UPDATE', [id]);
    if (!r) throw new AppError('Receipt not found', 404);
    if (r.status !== 'POSTED') throw new AppError(`Receipt ${r.receipt_no} is already cancelled`);
    if (r.invoice_id) {
      await conn.query('SELECT id FROM sales_invoices WHERE id = ? FOR UPDATE', [r.invoice_id]); // a refund return locks the same row
      const [[rec]] = await conn.query("SELECT COALESCE(SUM(amount), 0) AS n FROM customer_receipts WHERE invoice_id = ? AND status = 'POSTED'", [r.invoice_id]);
      const [[rf]] = await conn.query("SELECT COALESCE(SUM(total_amount), 0) AS n FROM sales_credit_notes WHERE invoice_id = ? AND status = 'POSTED' AND resolution = 'REFUND'", [r.invoice_id]);
      if (S.r2(Number(rec.n) - Number(r.amount)) < S.r2(rf.n) - 0.004) {
        throw new AppError(`Refund credit notes of ${S.r2(rf.n).toFixed(2)} are posted against this invoice and depend on this receipt. Cancel those sales returns first`, 409);
      }
    }
    await conn.query("UPDATE customer_receipts SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CANCEL', table: 'customer_receipts', recordId: id, oldValues: { status: 'POSTED' }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

module.exports = { list, getById, dues, create, createIn, cancel };
