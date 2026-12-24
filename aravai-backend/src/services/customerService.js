// Customer master + balance (opening balance + invoices - receipts - REFUND / CREDIT credit notes).
//   customer_type (CUSTOMER / AGENCY / WHOLESALE / DISTRIBUTOR / RETAIL), credit_limit (0 = no limit), pan_number (from the GSTIN)
//   creditCheck(): accepting an order / making an invoice may not push the balance above the credit limit
//                  (a user with the sales order 'approve' right may override).
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const { allowed } = require('../utils/access');

// balance of each customer: opening + posted invoices - posted receipts - posted REFUND / CREDIT credit notes
const BALANCE_SELECT = `
  COALESCE((SELECT SUM(i.total_amount) FROM sales_invoices i WHERE i.customer_id = c.id AND i.status = 'POSTED'), 0) AS invoiced,
  COALESCE((SELECT COUNT(*) FROM sales_invoices i WHERE i.customer_id = c.id AND i.status = 'POSTED'), 0) AS invoice_count,
  COALESCE((SELECT SUM(i.sub_total) FROM sales_invoices i WHERE i.customer_id = c.id AND i.status = 'POSTED'), 0) AS gross_sales,
  COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.customer_id = c.id AND r.status = 'POSTED'), 0) AS received,
  COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.customer_id = c.id AND r.status = 'POSTED' AND r.invoice_id IS NULL), 0) AS received_on_opening,
  COALESCE((SELECT SUM(cn.total_amount) FROM sales_credit_notes cn WHERE cn.customer_id = c.id AND cn.status = 'POSTED' AND ${S.cnBalanceSql('cn')}), 0) AS credited,
  COALESCE((SELECT SUM(cn.sub_total) FROM sales_credit_notes cn WHERE cn.customer_id = c.id AND cn.status = 'POSTED' AND cn.resolution IN ${S.CN_MONEY_SQL}), 0) AS credited_taxable`;

const shape = (c) => {
  const o = { ...c, is_active: !!c.is_active, opening_balance: Number(c.opening_balance), credit_limit: Number(c.credit_limit || 0) };
  if (c.invoiced !== undefined) {
    o.invoiced = Number(c.invoiced); o.received = Number(c.received); o.credited = Number(c.credited);
    o.invoice_count = Number(c.invoice_count);
    o.total_sales = S.r2(Number(c.gross_sales) - Number(c.credited_taxable)); // net sales without GST
    o.opening_outstanding = S.r2(Math.max(o.opening_balance - Number(c.received_on_opening), 0));
    o.outstanding = S.r2(o.opening_balance + o.invoiced - o.received - o.credited);
    o.credit_available = o.credit_limit > 0 ? S.r2(o.credit_limit - o.outstanding) : null;
    delete o.received_on_opening; delete o.gross_sales; delete o.credited_taxable;
  }
  return o;
};

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(c.customer_name LIKE ? OR c.customer_code LIKE ? OR c.mobile LIKE ? OR c.city LIKE ? OR c.gstin LIKE ?)');
    args.push(like, like, like, like, like);
  }
  if (q.active === 'true') where.push('c.is_active = 1');
  else if (q.active === 'false') where.push('c.is_active = 0');
  if (v.clean(q.customer_type)) { where.push('c.customer_type = ?'); args.push(S.enumOf(q.customer_type, S.CUSTOMER_TYPES, 'Customer type')); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM customers c ${w}`, args);
  const [rows] = await pool.query(`SELECT c.*, ${BALANCE_SELECT} FROM customers c ${w} ORDER BY c.customer_name LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [types] = await pool.query('SELECT customer_type AS t, COUNT(*) AS n FROM customers GROUP BY customer_type');
  return { items: rows.map(shape), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: Object.fromEntries(types.map((x) => [x.t, Number(x.n)])) };
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'customer id');
  const [rows] = await db.query(`SELECT c.*, ${BALANCE_SELECT} FROM customers c WHERE c.id = ?`, [id]);
  if (!rows.length) throw new AppError('Customer not found', 404);
  const c = shape(rows[0]);
  const [invoices] = await db.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.due_date, i.total_amount, i.status, o.order_no, ${S.creditedSql('i')} AS credited,
            COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.invoice_id = i.id AND r.status = 'POSTED'), 0) AS received
       FROM sales_invoices i JOIN sales_orders o ON o.id = i.order_id WHERE i.customer_id = ? ORDER BY i.id DESC LIMIT 100`, [id]);
  const [receipts] = await db.query(
    `SELECT r.id, r.receipt_no, r.receipt_date, r.amount, r.payment_mode, r.reference_no, r.status, i.invoice_no
       FROM customer_receipts r LEFT JOIN sales_invoices i ON i.id = r.invoice_id WHERE r.customer_id = ? ORDER BY r.id DESC LIMIT 100`, [id]);
  const [orders] = await db.query(
    'SELECT id, order_no, order_date, status, total_amount FROM sales_orders WHERE customer_id = ? ORDER BY id DESC LIMIT 50', [id]);
  const [returns] = await db.query(
    `SELECT cn.id, cn.credit_note_no, cn.cn_date, cn.resolution, cn.settlement_status, cn.status, cn.total_amount, i.invoice_no,
            (SELECT COALESCE(SUM(d.quantity + d.free_qty), 0) FROM sales_credit_note_details d WHERE d.credit_note_id = cn.id) AS packets
       FROM sales_credit_notes cn JOIN sales_invoices i ON i.id = cn.invoice_id WHERE cn.customer_id = ? ORDER BY cn.id DESC LIMIT 50`, [id]);
  const day = (d) => (d ? String(d).slice(0, 10) : null);
  return {
    ...c,
    invoices: invoices.map((i) => {
      const total = Number(i.total_amount); const rec = Number(i.received); const cr = Number(i.credited);
      return { ...i, invoice_date: day(i.invoice_date), due_date: day(i.due_date),
        total_amount: total, received: rec, credited: cr, outstanding: i.status === 'POSTED' ? S.r2(total - rec - cr) : 0 };
    }),
    receipts: receipts.map((r) => ({ ...r, receipt_date: day(r.receipt_date), amount: Number(r.amount) })),
    orders: orders.map((o) => ({ ...o, order_date: day(o.order_date), total_amount: Number(o.total_amount) })),
    returns: returns.map((r) => ({ ...r, cn_date: day(r.cn_date), total_amount: Number(r.total_amount), packets: Number(r.packets) })),
  };
}

function clean(body) {
  const d = {
    customer_name: v.reqStr(body.customer_name, 'Customer name', 150),
    customer_type: S.enumOf(body.customer_type, S.CUSTOMER_TYPES, 'Customer type', 'CUSTOMER'),
    contact_person: v.optStr(body.contact_person, 'Contact person', 100),
    mobile: v.optStr(body.mobile, 'Mobile', 15),
    email: v.optStr(body.email, 'Email', 100),
    gstin: v.optStr(body.gstin, 'GSTIN', 15),
    address: v.optStr(body.address, 'Address', 255),
    city: v.optStr(body.city, 'City', 80),
    state: v.optStr(body.state, 'State', 80),
    pin_code: v.optStr(body.pin_code, 'PIN code', 10),
    tax_type: S.enumOf(body.tax_type, S.TAX_TYPES, 'GST type', 'INTRA'),
    credit_days: v.intRange(body.credit_days, 'Credit days', 0, 365, 0),
    credit_limit: v.num(body.credit_limit, 'Credit limit', { max: 999999999999, decimals: 2 }),
    opening_balance: v.num(body.opening_balance, 'Opening balance', { decimals: 2 }),
    remarks: v.optStr(body.remarks, 'Remarks', 255),
    is_active: body.is_active === undefined ? true : v.toBool(body.is_active, 'Active'),
  };
  if (d.mobile && !v.MOBILE_RE.test(d.mobile)) throw new AppError('Mobile must be 10 digits');
  if (d.email && !v.EMAIL_RE.test(d.email)) throw new AppError('Email is not valid');
  d.pan_number = null;
  if (d.gstin) {
    d.gstin = d.gstin.toUpperCase();
    if (!v.GST_RE.test(d.gstin)) throw new AppError('GSTIN is not valid (15 characters, e.g. 33ABCDE1234F1Z5)');
    d.pan_number = S.panFromGstin(d.gstin);
    // the state follows the GSTIN state code, unless the user typed a state
    if (!d.state) d.state = S.stateFromGstin(d.gstin);
  }
  if (d.pin_code && !/^[0-9]{6}$/.test(d.pin_code)) throw new AppError('PIN code must be 6 digits');
  return d;
}

const FIELDS = ['customer_name', 'customer_type', 'contact_person', 'mobile', 'email', 'gstin', 'pan_number', 'address', 'city', 'state', 'pin_code',
  'tax_type', 'credit_days', 'credit_limit', 'opening_balance', 'remarks', 'is_active'];

async function create(body, userId, ip) {
  const d = clean(body);
  return withTransaction(async (conn) => {
    const [[dup]] = await conn.query('SELECT id FROM customers WHERE customer_name = ? AND COALESCE(mobile, \'\') = COALESCE(?, \'\')', [d.customer_name, d.mobile]);
    if (dup) throw new AppError(`${d.customer_name} already exists`, 409);
    const code = await nextNumber(conn, 'CUSTOMER');
    const [r] = await conn.query(
      `INSERT INTO customers (customer_code, ${FIELDS.join(', ')}, created_by) VALUES (?, ${FIELDS.map(() => '?').join(',')}, ?)`,
      [code, ...FIELDS.map((f) => (f === 'is_active' ? (d[f] ? 1 : 0) : d[f])), userId]);
    await audit({ userId, action: 'CREATE', table: 'customers', recordId: r.insertId, newValues: { customer_code: code, ...d }, ip }, conn);
    return getById(r.insertId, conn);
  });
}

async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'customer id');
  const d = clean(body);
  return withTransaction(async (conn) => {
    const [[old]] = await conn.query('SELECT * FROM customers WHERE id = ? FOR UPDATE', [id]);
    if (!old) throw new AppError('Customer not found', 404);
    if (Number(old.opening_balance) !== d.opening_balance) {
      const [[rec]] = await conn.query("SELECT COALESCE(SUM(amount), 0) AS r FROM customer_receipts WHERE customer_id = ? AND invoice_id IS NULL AND status = 'POSTED'", [id]);
      if (d.opening_balance < Number(rec.r) - S.EPS) throw new AppError(`${S.r2(rec.r)} is already received against the opening balance. The opening balance cannot be less than that`);
    }
    await conn.query(`UPDATE customers SET ${FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`,
      [...FIELDS.map((f) => (f === 'is_active' ? (d[f] ? 1 : 0) : d[f])), id]);
    await audit({ userId, action: 'UPDATE', table: 'customers', recordId: id, oldValues: old, newValues: d, ip }, conn);
    return getById(id, conn);
  });
}

// What the customer owes now (opening + invoices - receipts - REFUND / CREDIT credit notes)
async function outstandingOf(db, customerId) {
  const [[r]] = await db.query(`SELECT c.opening_balance, c.credit_limit, c.customer_name, ${BALANCE_SELECT} FROM customers c WHERE c.id = ?`, [customerId]);
  if (!r) throw new AppError('Customer not found', 404);
  const o = shape(r);
  return { customer_name: r.customer_name, outstanding: o.outstanding, credit_limit: o.credit_limit };
}

/**
 * Credit limit check (inside the caller's transaction, after the customer row is locked by the caller or here).
 *   adding   = amount the new order / invoice adds to the balance
 *   override = the user asked to go above the limit; allowed only with the sales order 'approve' right
 * Returns null when within the limit (or no limit), or a warning text when overridden. Throws 409 code CREDIT_LIMIT otherwise.
 */
async function creditCheck(conn, customerId, adding, { user, override, what }) {
  const [[c]] = await conn.query('SELECT id, credit_limit FROM customers WHERE id = ? FOR UPDATE', [customerId]);
  if (!c || !(Number(c.credit_limit) > 0)) return null;
  const o = await outstandingOf(conn, customerId);
  const after = S.r2(o.outstanding + Number(adding || 0));
  if (after <= o.credit_limit + 0.004) return null;
  const canOverride = !!user && await allowed(user, 'sales_order', 'approve');
  const text = `${o.customer_name}: credit limit ${o.credit_limit.toFixed(2)}, outstanding ${o.outstanding.toFixed(2)}. ${what} of ${S.r2(adding).toFixed(2)} takes it to ${after.toFixed(2)}`;
  if (override && canOverride) return `${text} (credit limit overridden)`;
  const e = new AppError(`${text}, above the credit limit.${canOverride ? ' Use Override to go ahead.' : ' Ask a user who can accept orders to override.'}`, 409);
  e.errorCode = 'CREDIT_LIMIT';
  e.details = { credit_limit: o.credit_limit, outstanding: o.outstanding, adding: S.r2(adding), after, can_override: canOverride };
  throw e;
}

module.exports = { list, getById, create, update, outstandingOf, creditCheck };
