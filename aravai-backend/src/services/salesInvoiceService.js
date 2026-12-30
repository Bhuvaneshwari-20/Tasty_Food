// Sales Invoice = goods delivered against an accepted sales order. Many invoices per order (part deliveries).
//   Packets come out of finished goods stock, oldest batch first. Price / discount / GST come from the order line.
//   GST: INTRA customer (same state) = CGST + SGST, INTER = IGST. Total is rounded to the rupee.
//   The cost of the packets (material + pouch + packing) is stored with each line, for the profit report.
//   Cancel: packets go back to stock. Not allowed while receipts are posted against the invoice.
const { pool, withTransaction } = require('../config/db');
const { nextNumber, fyStart, fyLabel } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const fg = require('./finishedGoodsService');
const orders = require('./salesOrderService');
const dispatches = require('./salesDispatchService');
const returns = require('./salesReturnService');
const customers = require('./customerService');

const HEAD_SELECT = `
  SELECT i.*, o.order_no, o.order_date, o.customer_ref, c.customer_code, c.customer_name, c.gstin AS customer_gstin, c.mobile AS customer_mobile,
         c.address AS customer_address, c.city AS customer_city, c.state AS customer_state, c.pin_code AS customer_pin,
         o.delivery_address,
         u.full_name AS created_by_name, cu.full_name AS cancelled_by_name,
         (SELECT COUNT(*) FROM sales_invoice_details d WHERE d.invoice_id = i.id) AS item_count,
         COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.invoice_id = i.id AND r.status = 'POSTED'), 0) AS received,
         ${S.creditedSql('i')} AS credited
    FROM sales_invoices i
    JOIN sales_orders o ON o.id = i.order_id
    JOIN customers c ON c.id = i.customer_id
    JOIN users u ON u.id = i.created_by
    LEFT JOIN users cu ON cu.id = i.cancelled_by`;

const day = (d) => (d ? String(d).slice(0, 10) : null);
const MONEY = ['sub_total', 'cgst_amount', 'sgst_amount', 'igst_amount', 'gst_total', 'round_off', 'total_amount', 'cost_value', 'received', 'credited'];
// outstanding = total - receipts - REFUND / CREDIT credit notes
const shapeHead = (r) => {
  const o = { ...r, invoice_date: day(r.invoice_date), order_date: day(r.order_date), due_date: day(r.due_date), item_count: Number(r.item_count) };
  MONEY.forEach((k) => { o[k] = Number(r[k] || 0); });
  o.outstanding = o.status === 'POSTED' ? S.r2(o.total_amount - o.received - o.credited) : 0;
  o.payment_status = o.status !== 'POSTED' ? null : o.outstanding <= 0.004 ? 'PAID' : (o.received > 0 || o.credited > 0) ? 'PARTIALLY_PAID' : 'UNPAID';
  o.profit = S.r2(o.sub_total - o.cost_value);
  o.customer_state_code = S.stateCode(r.customer_gstin, r.customer_state);
  return o;
};

// delivery status of each invoice (PENDING / PARTIAL / IN_TRANSIT / DELIVERED) from its dispatches
async function withDelivery(db, heads) {
  const st = await dispatches.statusForInvoices(heads.filter((h) => h.status === 'POSTED').map((h) => h.id), db);
  return heads.map((h) => {
    const x = st.get(h.id);
    return { ...h, delivery_status: h.status === 'POSTED' && x ? x.status : null, packets_sent: x ? x.sent : 0, packets_delivered: x ? x.delivered : 0 };
  });
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'invoice id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE i.id = ?`, [id]);
  if (!rows.length) throw new AppError('Invoice not found', 404);
  const [lines] = await db.query(
    `SELECT d.*, p.product_code, p.product_name, ${S.HSN_SQL} AS hsn_code, r.sku_code, r.packing_size_label, r.weight_grams,
            COALESCE(d.mrp, r.mrp) AS mrp, r.pcs_per_bundle
       FROM sales_invoice_details d JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE d.invoice_id = ? ORDER BY d.id`, [id]);
  const [picks] = lines.length ? await db.query(
    `SELECT k.invoice_detail_id, k.quantity, k.unit_cost, ${codeSql('k.batch_id', 'kd.packing_rate_id')} AS batch_no
       FROM sales_invoice_picks k JOIN sales_invoice_details kd ON kd.id = k.invoice_detail_id LEFT JOIN batch_master b ON b.id = k.batch_id
      WHERE k.invoice_detail_id IN (?) ORDER BY k.id`, [lines.map((l) => l.id)]) : [[]];
  const [receipts] = await db.query(
    `SELECT r.id, r.receipt_no, r.receipt_date, r.amount, r.payment_mode, r.reference_no, r.status, u.full_name AS created_by_name
       FROM customer_receipts r JOIN users u ON u.id = r.created_by WHERE r.invoice_id = ? ORDER BY r.id`, [id]);
  const num = ['rate', 'disc_percent', 'gst_percent', 'gross_amount', 'discount_amount', 'taxable_amount', 'gst_amount', 'line_total', 'unit_cost', 'cost_value', 'weight_grams', 'mrp'];
  const ret = await returns.returnedByDetail(db, lines.map((l) => l.id));
  const [sent] = lines.length ? await db.query(
    `SELECT dd.invoice_detail_id AS id, SUM(dd.quantity) AS q FROM sales_dispatch_details dd JOIN sales_dispatches d ON d.id = dd.dispatch_id
      WHERE dd.invoice_detail_id IN (?) AND d.status <> 'CANCELLED' GROUP BY dd.invoice_detail_id`, [lines.map((l) => l.id)]) : [[]];
  const sentMap = new Map(sent.map((x) => [x.id, Number(x.q)]));
  const [unsent] = lines.length ? await db.query(
    `SELECT cd.invoice_detail_id AS id, SUM(cd.undispatched_qty) AS q FROM sales_credit_note_details cd JOIN sales_credit_notes cn ON cn.id = cd.credit_note_id
      WHERE cd.invoice_detail_id IN (?) AND cn.status = 'POSTED' GROUP BY cd.invoice_detail_id`, [lines.map((l) => l.id)]) : [[]];
  const unsentMap = new Map(unsent.map((x) => [x.id, Number(x.q)]));
  const [head] = await withDelivery(db, [shapeHead(rows[0])]);
  const shaped = lines.map((l) => {
      const o = { ...l, ...S.bagFields(l) };
      num.forEach((k) => { o[k] = Number(l[k]); });
      o.is_free = Number(l.is_free) === 1;
      o.pcs_per_bundle = Number(l.pcs_per_bundle) || null;
      o.batches = picks.filter((p) => p.invoice_detail_id === l.id).map((p) => ({ batch_no: p.batch_no || 'Opening stock', quantity: p.quantity, unit_cost: Number(p.unit_cost) }));
      o.returned_qty = ret.get(l.id) || 0;
      o.sent_qty = sentMap.get(l.id) || 0;
      o.total_kg = S.r3(o.total_qty * S.packKg(l.weight_grams));
      o.to_send = Math.max(o.total_qty - o.sent_qty - (unsentMap.get(l.id) || 0), 0);
      return o;
  });
  return {
    ...head,
    lines: shaped,
    hsn_summary: hsnSummary(shaped, head.tax_type),
    receipts: receipts.map((r) => ({ ...r, receipt_date: day(r.receipt_date), amount: Number(r.amount) })),
    returns: await returns.forInvoice(id, db),
    dispatches: await dispatches.forInvoice(id, db),
  };
}

const { hsnSummary } = S;

// the number the next invoice will get (preview only - the real number is taken when it is saved)
async function nextNo() {
  const [[s]] = await pool.query("SELECT prefix, year_scope, last_number, pad_length FROM document_sequences WHERE series_code = 'INVOICE'");
  if (!s) return { invoice_no: null };
  // same rule as utils/numbering.nextNumber: financial year (1 April - 31 March), label 2026-27
  const year = fyStart();
  const next = s.year_scope !== null && Number(s.year_scope) !== year ? 1 : Number(s.last_number) + 1;
  const num = String(next).padStart(Number(s.pad_length), '0');
  return { invoice_no: s.year_scope !== null ? `${s.prefix}${fyLabel(year)}-${num}` : `${s.prefix}${num}`, preview: true };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) { const like = `%${search}%`; where.push('(i.invoice_no LIKE ? OR o.order_no LIKE ? OR c.customer_name LIKE ?)'); args.push(like, like, like); }
  if (q.status) { where.push('i.status = ?'); args.push(S.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status')); }
  if (q.customer_id) { where.push('i.customer_id = ?'); args.push(v.toId(q.customer_id, 'customer')); }
  if (q.order_id) { where.push('i.order_id = ?'); args.push(v.toId(q.order_id, 'order')); }
  if (q.from) { where.push('i.invoice_date >= ?'); args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (q.to) { where.push('i.invoice_date <= ?'); args.push(v.date(q.to, 'To', { allowFuture: true })); }
  const RECEIVED = "COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.invoice_id = i.id AND r.status = 'POSTED'), 0)";
  if (q.unpaid === 'true') where.push(`i.status = 'POSTED' AND i.total_amount - ${RECEIVED} - ${S.creditedSql('i')} > 0.004`);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM sales_invoices i JOIN sales_orders o ON o.id = i.order_id JOIN customers c ON c.id = i.customer_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY i.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [[sum]] = await pool.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(i.total_amount), 0) AS billed,
            COALESCE(SUM(i.total_amount - ${RECEIVED} - ${S.creditedSql('i')}), 0) AS outstanding
       ${from} ${w ? `${w} AND` : 'WHERE'} i.status = 'POSTED'`, args);
  return { items: await withDelivery(pool, rows.map(shapeHead)), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: { count: Number(sum.n), billed: S.r2(sum.billed), outstanding: S.r2(sum.outstanding) } };
}

const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// user = req.user (credit limit override needs the user's rights); a plain id still works
async function create(body, user, ip) {
  const userId = typeof user === 'object' && user ? user.id : user;
  const override = body.override === true || body.override === 'true';
  const orderId = v.toId(body.order_id, 'sales order');
  const date = v.date(body.invoice_date, 'Invoice date');
  const vehicle = v.optStr(body.vehicle_no, 'Vehicle number', 30);
  const transport = v.optStr(body.transport, 'Transport', 100);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [[o]] = await conn.query(
      `SELECT o.*, c.customer_name, c.tax_type, c.credit_days, c.is_active AS customer_active FROM sales_orders o JOIN customers c ON c.id = o.customer_id
        WHERE o.id = ? FOR UPDATE`, [orderId]);
    if (!o) throw new AppError('Sales order not found', 404);
    if (!S.ORDER_OPEN.includes(o.status)) throw new AppError(`Order ${o.order_no} is ${o.status.toLowerCase().replace(/_/g, ' ')}. Only an accepted order can be invoiced`);
    if (date < String(o.order_date).slice(0, 10)) throw new AppError('Invoice date cannot be before the order date');

    const lines = await orders.loadLines(conn, orderId);
    const byId = new Map(lines.map((l) => [l.id, l]));
    const seen = new Set();
    const want = S.cleanLines(body.lines, 'item').map((x, i) => {
      const l = byId.get(v.toId(x && x.order_detail_id, `Item ${i + 1}: order item`));
      if (!l) throw new AppError(`Item ${i + 1} is not an item of order ${o.order_no}`);
      if (seen.has(l.id)) throw new AppError(`${l.product_name} ${l.packing_size_label} is added twice`);
      seen.add(l.id);
      const label = `${l.product_name} ${l.packing_size_label}`;
      const qty = S.readPaid(x, l.pcs_per_bag, label, v, AppError);
      const free = v.intRange(x.free_qty, `${label}: free packets`, 0, 10000000, 0);
      if (qty > l.pending_qty) throw new AppError(`${label}: only ${l.pending_qty} packets are pending on this order`);
      if (free > l.pending_free) throw new AppError(`${label}: only ${l.pending_free} free packets are pending on this order`);
      return { l, qty, free, all: qty + free };
    }).filter((x) => x.all > 0);
    if (!want.length) throw new AppError('Enter the packets to deliver for at least one item');

    const no = await nextNumber(conn, 'INVOICE');
    const [ins] = await conn.query(
      `INSERT INTO sales_invoices (invoice_no, invoice_date, order_id, customer_id, tax_type, due_date, vehicle_no, transport, remarks, status, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,'POSTED',?)`,
      [no, date, orderId, o.customer_id, o.tax_type, addDays(date, Number(o.credit_days) || 0), vehicle, transport, remarks, userId]);
    const invoiceId = ins.insertId;

    const priced = [];
    const warnings = [];
    let costTotal = 0;
    for (const { l, qty, free, all } of want) {
      const freeValue = S.freeValuePart(l, free, l.pending_free, l.pending_free_value);
      const pr = S.pricePart(l, qty, freeValue);
      // paid and free packets leave stock together, and the cost of both is in the cost of this line
      const picks = await fg.pick(conn, { rateId: l.packing_rate_id, qty: all, label: `${l.product_name} ${l.packing_size_label}`, txnDate: date, reference: no, invoiceId, userId });
      const costValue = S.r2(picks.reduce((a, p) => a + p.quantity * p.unit_cost, 0));
      costTotal += costValue;
      // selling below cost is allowed, but the user is told (net selling price per packet = taxable / packets)
      if (!l.is_free && costValue > 0 && pr.taxable + 0.004 < costValue) {
        warnings.push(`${l.product_name} ${l.packing_size_label}: sold at ${S.r2(pr.taxable / all).toFixed(2)} per packet (without GST${free ? ', free packets included' : ''}), below its cost ${S.r2(costValue / all).toFixed(2)}`);
      }
      const [d] = await conn.query(
        `INSERT INTO sales_invoice_details (invoice_id, order_detail_id, product_id, packing_rate_id, quantity, rate, disc_percent, gst_percent,
           gross_amount, discount_amount, taxable_amount, gst_amount, line_total, unit_cost, cost_value, is_free, mrp,
           bags, loose_pkts, free_qty, free_value, pcs_per_bag, bag_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [invoiceId, l.id, l.product_id, l.packing_rate_id, qty, l.rate, l.disc_percent, l.gst_percent, pr.gross, pr.discount, pr.taxable, pr.gst, pr.total,
          S.r4(costValue / all), costValue, l.is_free ? 1 : 0, l.mrp, ...Object.values(S.splitBags(qty, l.pcs_per_bag)), free, freeValue, l.pcs_per_bag, l.bag_rate]);
      for (const p of picks) {
        await conn.query('INSERT INTO sales_invoice_picks (invoice_detail_id, fg_stock_id, batch_id, quantity, unit_cost) VALUES (?,?,?,?,?)',
          [d.insertId, p.fg_stock_id, p.batch_id, p.quantity, p.unit_cost]);
      }
      priced.push(pr);
    }
    const t = S.invoiceTotals(priced, o.tax_type);
    // credit limit: only kept in the audit log, it never stops the invoice (counted before this invoice is added to the balance)
    const creditWarning = await customers.creditCheck(conn, o.customer_id, t.total_amount,
      { user: typeof user === 'object' ? user : null, override, what: 'This invoice' });
    await conn.query(
      `UPDATE sales_invoices SET sub_total=?, cgst_amount=?, sgst_amount=?, igst_amount=?, gst_total=?, round_off=?, total_amount=?, cost_value=? WHERE id=?`,
      [t.sub_total, t.cgst, t.sgst, t.igst, t.gst_total, t.round_off, t.total_amount, S.r2(costTotal), invoiceId]);
    const orderStatus = await orders.refreshDelivery(conn, orderId);
    await audit({ userId, action: 'CREATE', table: 'sales_invoices', recordId: invoiceId,
      newValues: { invoice_no: no, order_id: orderId, total: t.total_amount, lines: want.map((x) => ({ order_detail_id: x.l.id, qty: x.qty, free: x.free })), warnings, credit_note: creditWarning }, ip }, conn);
    return { ...(await getById(invoiceId, conn)), order_status: orderStatus, warnings };
  });
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'invoice id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[inv]] = await conn.query('SELECT * FROM sales_invoices WHERE id = ? FOR UPDATE', [id]);
    if (!inv) throw new AppError('Invoice not found', 404);
    if (inv.status !== 'POSTED') throw new AppError(`Invoice ${inv.invoice_no} is already cancelled`);
    const [[o]] = await conn.query('SELECT order_no, status FROM sales_orders WHERE id = ? FOR UPDATE', [inv.order_id]);
    if (o.status === 'CLOSED') throw new AppError(`Order ${o.order_no} is closed. An invoice of a closed order cannot be cancelled`);
    const [[rc]] = await conn.query("SELECT COUNT(*) AS n FROM customer_receipts WHERE invoice_id = ? AND status = 'POSTED'", [id]);
    if (Number(rc.n)) throw new AppError('Receipts are posted against this invoice. Cancel those receipts first');
    const [[cn]] = await conn.query("SELECT COUNT(*) AS n, GROUP_CONCAT(credit_note_no) AS nos FROM sales_credit_notes WHERE invoice_id = ? AND status = 'POSTED'", [id]);
    if (Number(cn.n)) throw new AppError(`Sales returns ${cn.nos} are posted against this invoice. Cancel those credit notes first`, 409);
    if (await dispatches.hasLive(conn, id)) throw new AppError('This invoice has been dispatched. Cancel its dispatches first', 409);
    const [picks] = await conn.query(
      'SELECT k.* FROM sales_invoice_picks k JOIN sales_invoice_details d ON d.id = k.invoice_detail_id WHERE d.invoice_id = ?', [id]);
    await fg.giveBack(conn, picks, { txnDate: v.date(null), reference: inv.invoice_no, invoiceId: id, userId, reason });
    await conn.query("UPDATE sales_invoices SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await orders.refreshDelivery(conn, inv.order_id);
    await audit({ userId, action: 'CANCEL', table: 'sales_invoices', recordId: id, oldValues: { status: 'POSTED' }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

module.exports = { list, getById, create, cancel, nextNo, hsnSummary };
