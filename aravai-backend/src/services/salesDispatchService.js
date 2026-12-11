// Dispatch / delivery challan (our tables: sales_dispatches / sales_dispatch_details).
//   Stock leaves finished goods when the invoice is posted. A dispatch records what physically left, how (own vehicle / transport /
//   courier / customer pickup) and when it reached the customer. An invoice line can be sent in parts (qty <= what is left to send).
//   DISPATCHED -> DELIVERED (received by) | CANCELLED (reason).  "Payment collected at delivery" posts a customer receipt in the same transaction.
//   Invoice delivery status:  PENDING (nothing sent) -> PARTIAL (some packets not sent) -> IN_TRANSIT (all sent, not all delivered) -> DELIVERED
//   An invoice with a dispatch that is not cancelled cannot be cancelled.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const receipts = require('./customerReceiptService');

const MODES = ['OWN_VEHICLE', 'TRANSPORT', 'COURIER', 'CUSTOMER_PICKUP'];
const day = (d) => (d ? String(d).slice(0, 10) : null);
const n = (x) => Number(x) || 0;

// packets sent / delivered per invoice line (cancelled dispatches do not count)
const SENT_PER_LINE = `(SELECT dd.invoice_detail_id, SUM(dd.quantity) AS sent, SUM(IF(d.status = 'DELIVERED', dd.quantity, 0)) AS delivered
                          FROM sales_dispatch_details dd JOIN sales_dispatches d ON d.id = dd.dispatch_id
                         WHERE d.status <> 'CANCELLED' GROUP BY dd.invoice_detail_id)`;
// packets returned before they were ever dispatched, per invoice line: nothing to send for these
const UNSENT_RETURNED = `(SELECT cd.invoice_detail_id, SUM(cd.undispatched_qty) AS q
                            FROM sales_credit_note_details cd JOIN sales_credit_notes cn ON cn.id = cd.credit_note_id
                           WHERE cn.status = 'POSTED' GROUP BY cd.invoice_detail_id)`;

function statusOf(total, sent, delivered) {
  if (total <= 0 && sent <= 0) return null; // everything came back before it was sent
  if (sent <= 0) return 'PENDING';
  if (sent < total) return 'PARTIAL';
  return delivered >= total ? 'DELIVERED' : 'IN_TRANSIT';
}

// Map(invoiceId -> { total, sent, delivered, status })
async function statusForInvoices(ids, db = pool) {
  const map = new Map();
  if (!ids || !ids.length) return map;
  const [rows] = await db.query(
    `SELECT d.invoice_id, SUM(d.quantity - COALESCE(u.q, 0)) AS total, COALESCE(SUM(s.sent), 0) AS sent, COALESCE(SUM(s.delivered), 0) AS delivered
       FROM sales_invoice_details d LEFT JOIN ${SENT_PER_LINE} s ON s.invoice_detail_id = d.id
       LEFT JOIN ${UNSENT_RETURNED} u ON u.invoice_detail_id = d.id
      WHERE d.invoice_id IN (?) GROUP BY d.invoice_id`, [ids]);
  rows.forEach((r) => map.set(r.invoice_id, { total: n(r.total), sent: n(r.sent), delivered: n(r.delivered), status: statusOf(n(r.total), n(r.sent), n(r.delivered)) }));
  return map;
}

/* ---------- invoices that still have packets to send ---------- */
async function pendingInvoices(q = {}) {
  const w = ["i.status = 'POSTED'"]; const a = [];
  const s = v.clean(q.search);
  if (s) { w.push('(i.invoice_no LIKE ? OR c.customer_name LIKE ?)'); a.push(`%${s}%`, `%${s}%`); }
  if (q.invoice_id) { w.push('i.id = ?'); a.push(v.toId(q.invoice_id, 'invoice')); }
  const [lines] = await pool.query(
    `SELECT i.id AS invoice_id, i.invoice_no, i.invoice_date, i.vehicle_no, i.transport, c.id AS customer_id, c.customer_name, c.mobile,
            NULLIF(o.delivery_address, '') AS order_address, c.address, c.city, c.state, c.pin_code,
            d.id AS invoice_detail_id, d.packing_rate_id, p.product_name, r.sku_code, r.packing_size_label, r.weight_grams,
            d.quantity, COALESCE(x.sent, 0) AS sent, COALESCE(u.q, 0) AS unsent_returned
       FROM sales_invoices i JOIN customers c ON c.id = i.customer_id JOIN sales_orders o ON o.id = i.order_id
       JOIN sales_invoice_details d ON d.invoice_id = i.id
       JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
       LEFT JOIN ${SENT_PER_LINE} x ON x.invoice_detail_id = d.id
       LEFT JOIN ${UNSENT_RETURNED} u ON u.invoice_detail_id = d.id
      WHERE ${w.join(' AND ')} AND d.quantity - COALESCE(x.sent, 0) - COALESCE(u.q, 0) > 0
      ORDER BY i.invoice_date DESC, i.id DESC, d.id LIMIT 1000`, a);
  const out = []; const idx = new Map();
  for (const l of lines) {
    if (!idx.has(l.invoice_id)) {
      const address = l.order_address || [l.address, l.city, l.state, l.pin_code].filter(Boolean).join(', ');
      const inv = { invoice_id: l.invoice_id, invoice_no: l.invoice_no, invoice_date: day(l.invoice_date), customer_id: l.customer_id, customer_name: l.customer_name,
        mobile: l.mobile, address, vehicle_no: l.vehicle_no, transport: l.transport, remaining_packets: 0, remaining_kg: 0, lines: [] };
      idx.set(l.invoice_id, inv); out.push(inv);
    }
    const inv = idx.get(l.invoice_id);
    const remaining = n(l.quantity) - n(l.sent) - n(l.unsent_returned);
    const kg = S.r3((remaining * n(l.weight_grams)) / 1000);
    inv.lines.push({ invoice_detail_id: l.invoice_detail_id, packing_rate_id: l.packing_rate_id, product_name: l.product_name, sku_code: l.sku_code,
      packing_size_label: l.packing_size_label, weight_grams: n(l.weight_grams), quantity: n(l.quantity), sent: n(l.sent), remaining, remaining_kg: kg });
    inv.remaining_packets += remaining; inv.remaining_kg = S.r3(inv.remaining_kg + kg);
  }
  return { items: out.slice(0, 100), modes: MODES };
}

/* ---------- read ---------- */
const HEAD_SELECT = `
  SELECT d.*, i.invoice_no, i.invoice_date, i.total_amount AS invoice_total, c.customer_code, c.customer_name, c.mobile AS customer_mobile,
         c.gstin AS customer_gstin, c.state AS customer_state, u.full_name AS created_by_name, cu.full_name AS cancelled_by_name, r.receipt_no, r.amount AS receipt_amount,
         r.payment_mode AS receipt_mode, r.status AS receipt_status,
         (SELECT COALESCE(SUM(dd.quantity * pr.weight_grams), 0) / 1000 FROM sales_dispatch_details dd JOIN sales_invoice_details id2 ON id2.id = dd.invoice_detail_id
            JOIN product_packing_rates pr ON pr.id = id2.packing_rate_id WHERE dd.dispatch_id = d.id) AS total_kg
    FROM sales_dispatches d
    JOIN sales_invoices i ON i.id = d.invoice_id
    JOIN customers c ON c.id = d.customer_id
    JOIN users u ON u.id = d.created_by
    LEFT JOIN users cu ON cu.id = d.cancelled_by
    LEFT JOIN customer_receipts r ON r.id = d.receipt_id`;
const shape = (r) => ({ ...r, dispatch_date: day(r.dispatch_date), invoice_date: day(r.invoice_date), total_qty: n(r.total_qty), total_kg: S.r3(r.total_kg),
  invoice_total: n(r.invoice_total), receipt_amount: r.receipt_amount === null || r.receipt_amount === undefined ? null : n(r.receipt_amount) });

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'dispatch id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE d.id = ?`, [id]);
  if (!rows.length) throw new AppError('Dispatch not found', 404);
  const [lines] = await db.query(
    `SELECT dd.id, dd.invoice_detail_id, dd.quantity, x.rate, x.disc_percent, x.gst_percent, x.quantity AS invoiced_qty,
            p.product_name, p.hsn_code, r.sku_code, r.packing_size_label, r.weight_grams, dd.quantity * r.weight_grams / 1000 AS kg
       FROM sales_dispatch_details dd JOIN sales_invoice_details x ON x.id = dd.invoice_detail_id
       JOIN product_master p ON p.id = x.product_id JOIN product_packing_rates r ON r.id = x.packing_rate_id
      WHERE dd.dispatch_id = ? ORDER BY dd.id`, [id]);
  const shaped = lines.map((l) => ({ ...l, rate: n(l.rate), disc_percent: n(l.disc_percent), gst_percent: n(l.gst_percent), weight_grams: n(l.weight_grams), kg: S.r3(l.kg),
    value: S.priceLine(l.quantity, n(l.rate), n(l.disc_percent), n(l.gst_percent)).total }));
  return { ...shape(rows[0]), lines: shaped, dispatch_value: S.r2(shaped.reduce((a, l) => a + l.value, 0)) };
}

async function list(q = {}) {
  const { page, limit, offset } = v.paging(q);
  const w = []; const a = [];
  if (v.clean(q.status)) { w.push('d.status = ?'); a.push(S.enumOf(q.status, ['DISPATCHED', 'DELIVERED', 'CANCELLED'], 'Status')); }
  if (q.from) { w.push('d.dispatch_date >= ?'); a.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (q.to) { w.push('d.dispatch_date <= ?'); a.push(v.date(q.to, 'To', { allowFuture: true })); }
  if (q.customer_id) { w.push('d.customer_id = ?'); a.push(v.toId(q.customer_id, 'customer')); }
  if (q.invoice_id) { w.push('d.invoice_id = ?'); a.push(v.toId(q.invoice_id, 'invoice')); }
  const s = v.clean(q.search);
  if (s) { const like = `%${s}%`; w.push('(d.dispatch_no LIKE ? OR i.invoice_no LIKE ? OR c.customer_name LIKE ? OR d.vehicle_no LIKE ? OR d.lr_no LIKE ?)'); a.push(like, like, like, like, like); }
  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const from = 'FROM sales_dispatches d JOIN sales_invoices i ON i.id = d.invoice_id JOIN customers c ON c.id = d.customer_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${where}`, a);
  const [rows] = await pool.query(`${HEAD_SELECT} ${where} ORDER BY d.dispatch_date DESC, d.id DESC LIMIT ? OFFSET ?`, [...a, limit, offset]);
  return { items: rows.map(shape), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary: await summary() };
}

// KPI tiles: in transit / delivered (today, this month) / cancelled / invoices still to send
async function summary(db = pool) {
  const [[t]] = await db.query(
    `SELECT COALESCE(SUM(status = 'DISPATCHED'), 0) AS in_transit, COALESCE(SUM(status = 'DELIVERED'), 0) AS delivered,
            COALESCE(SUM(status = 'CANCELLED'), 0) AS cancelled,
            COALESCE(SUM(status = 'DELIVERED' AND DATE(delivered_at) = CURDATE()), 0) AS delivered_today,
            COALESCE(SUM(status <> 'CANCELLED' AND dispatch_date >= DATE_FORMAT(CURDATE(), '%Y-%m-01')), 0) AS month_dispatches
       FROM sales_dispatches`);
  const [[p]] = await db.query(
    `SELECT COUNT(DISTINCT d.invoice_id) AS invoices, COALESCE(SUM(d.quantity - COALESCE(x.sent, 0) - COALESCE(u.q, 0)), 0) AS packets
       FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id
       LEFT JOIN ${SENT_PER_LINE} x ON x.invoice_detail_id = d.id
       LEFT JOIN ${UNSENT_RETURNED} u ON u.invoice_detail_id = d.id
      WHERE i.status = 'POSTED' AND d.quantity - COALESCE(x.sent, 0) - COALESCE(u.q, 0) > 0`);
  return { DISPATCHED: n(t.in_transit), DELIVERED: n(t.delivered), CANCELLED: n(t.cancelled), in_transit: n(t.in_transit), delivered: n(t.delivered), cancelled: n(t.cancelled),
    delivered_today: n(t.delivered_today), month_dispatches: n(t.month_dispatches), pending_invoices: n(p.invoices), pending_packets: n(p.packets) };
}

/* ---------- new dispatch ---------- */
function clean(b) {
  const mode = S.enumOf(b.transport_mode, MODES, 'Transport', 'OWN_VEHICLE');
  const mobile = v.optStr(b.driver_mobile, 'Driver mobile', 15);
  if (mobile && !v.MOBILE_RE.test(mobile)) throw new AppError('Driver mobile must be 10 digits');
  const vehicle = v.optStr(b.vehicle_no, 'Vehicle no', 20);
  if (vehicle && !/^[A-Za-z0-9][A-Za-z0-9 -]*$/.test(vehicle)) throw new AppError('Vehicle no can have only letters, numbers, space and -');
  if (mode === 'OWN_VEHICLE' && !vehicle) throw new AppError('Enter the vehicle no (own vehicle)');
  return {
    invoice_id: v.toId(b.invoice_id, 'invoice'),
    dispatch_date: v.date(b.dispatch_date, 'Dispatch date'),
    transport_mode: mode, vehicle_no: vehicle ? vehicle.toUpperCase() : null,
    driver_name: v.optStr(b.driver_name, 'Driver name', 100), driver_mobile: mobile,
    lr_no: v.optStr(b.lr_no, 'LR / docket no', 50), delivery_address: v.optStr(b.delivery_address, 'Delivery address', 500),
    remarks: v.optStr(b.remarks, 'Remarks', 255),
    lines: Array.isArray(b.lines) ? b.lines : null, // null = send everything that is left
  };
}

async function create(body, userId, ip) {
  const d = clean(body || {});
  return withTransaction(async (conn) => {
    const [[inv]] = await conn.query(
      `SELECT i.id, i.invoice_no, i.invoice_date, i.status, i.customer_id, c.address, c.city, c.state, c.pin_code, o.delivery_address AS order_address
         FROM sales_invoices i JOIN customers c ON c.id = i.customer_id JOIN sales_orders o ON o.id = i.order_id WHERE i.id = ? FOR UPDATE`, [d.invoice_id]);
    if (!inv) throw new AppError('Invoice not found', 404);
    if (inv.status !== 'POSTED') throw new AppError(`Invoice ${inv.invoice_no} is cancelled and cannot be dispatched`);
    if (d.dispatch_date < day(inv.invoice_date)) throw new AppError('Dispatch date cannot be before the invoice date');
    const [lines] = await conn.query(
      `SELECT x.id, x.quantity - COALESCE(u.q, 0) AS quantity, COALESCE(s.sent, 0) AS sent, p.product_name, r.packing_size_label
         FROM sales_invoice_details x JOIN product_master p ON p.id = x.product_id JOIN product_packing_rates r ON r.id = x.packing_rate_id
         LEFT JOIN ${SENT_PER_LINE} s ON s.invoice_detail_id = x.id
         LEFT JOIN ${UNSENT_RETURNED} u ON u.invoice_detail_id = x.id WHERE x.invoice_id = ? ORDER BY x.id`, [inv.id]);

        // second guard: nothing from a batch that is not QC-approved can leave the godown
    const [badQc] = await conn.query(
      `SELECT b.batch_no, b.fp_qc_status FROM sales_invoice_picks k
         JOIN sales_invoice_details x ON x.id = k.invoice_detail_id JOIN batch_master b ON b.id = k.batch_id
        WHERE x.invoice_id = ? AND b.fp_qc_status NOT IN ('APPROVED','PARTIAL','LEGACY_APPROVED') LIMIT 1`, [inv.id]);
    if (badQc.length) throw new AppError(`Batch ${badQc[0].batch_no} is not QC-approved (${String(badQc[0].fp_qc_status).replace(/_/g, ' ').toLowerCase()}). It cannot be dispatched`, 409);
    const byId = new Map(lines.map((l) => [l.id, l]));
    let want;
    if (d.lines === null) want = lines.map((l) => ({ id: l.id, qty: n(l.quantity) - n(l.sent) })).filter((x) => x.qty > 0);
    else {
      const seen = new Set(); want = [];
      d.lines.forEach((x, k) => {
        if (!x) throw new AppError(`Line ${k + 1} is empty`);
        const lid = v.toId(x.invoice_detail_id, `Line ${k + 1}: invoice item`);
        if (seen.has(lid)) throw new AppError(`Line ${k + 1}: the same item is listed twice`);
        seen.add(lid);
        const qty = v.intRange(x.quantity ?? x.qty, `Line ${k + 1}: packets to send`, 0, 10000000, 0);
        if (qty > 0) want.push({ id: lid, qty });
      });
    }
    if (!want.length) throw new AppError('Nothing left to send on this invoice');
    for (const x of want) {
      const l = byId.get(x.id);
      if (!l) throw new AppError('An item does not belong to this invoice');
      const left = n(l.quantity) - n(l.sent);
      if (x.qty > left) throw new AppError(`${l.product_name} ${l.packing_size_label}: only ${left} packet(s) are left to send (you entered ${x.qty})`);
    }
    const no = await nextNumber(conn, 'DISPATCH');
    const totalQty = want.reduce((a, x) => a + x.qty, 0);
    const address = d.delivery_address || inv.order_address || [inv.address, inv.city, inv.state, inv.pin_code].filter(Boolean).join(', ') || null;
    const [r] = await conn.query(
      `INSERT INTO sales_dispatches (dispatch_no, dispatch_date, invoice_id, customer_id, transport_mode, vehicle_no, driver_name, driver_mobile, lr_no,
         delivery_address, total_qty, status, remarks, created_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,'DISPATCHED',?,?)`,
      [no, d.dispatch_date, inv.id, inv.customer_id, d.transport_mode, d.vehicle_no, d.driver_name, d.driver_mobile, d.lr_no,
        address ? address.slice(0, 500) : null, totalQty, d.remarks, userId]);
    for (const x of want) await conn.query('INSERT INTO sales_dispatch_details (dispatch_id, invoice_detail_id, quantity) VALUES (?,?,?)', [r.insertId, x.id, x.qty]);
    await audit({ userId, action: 'CREATE', table: 'sales_dispatches', recordId: r.insertId,
      newValues: { dispatch_no: no, invoice_id: inv.id, total_qty: totalQty, mode: d.transport_mode, vehicle: d.vehicle_no }, ip }, conn);
    return getById(r.insertId, conn);
  });
}

/* ---------- delivered / cancelled ---------- */
async function setStatus(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'dispatch id');
  const b = body || {};
  const to = S.enumOf(b.status, ['DELIVERED', 'CANCELLED'], 'Status');
  const receivedBy = to === 'DELIVERED' ? v.optStr(b.received_by, 'Received by', 100) : null;
  const reason = to === 'CANCELLED' ? v.reqStr(b.reason, 'Reason', 255) : null;
  const remarks = v.optStr(b.remarks, 'Remarks', 255);
  const pay = to === 'DELIVERED' && b.payment && Number(b.payment.amount) > 0 ? b.payment : null;
  return withTransaction(async (conn) => {
    const [[d]] = await conn.query('SELECT * FROM sales_dispatches WHERE id = ? FOR UPDATE', [id]);
    if (!d) throw new AppError('Dispatch not found', 404);
    if (d.status !== 'DISPATCHED') throw new AppError(`${d.dispatch_no} is already ${d.status.toLowerCase()}`);
    let receipt = null;
    if (to === 'DELIVERED') {
      if (!receivedBy) throw new AppError('Enter who received the goods');
      if (pay) {
        // money collected at the door: a normal customer receipt against this invoice (same checks: not above what is outstanding)
        receipt = await receipts.createIn(conn, {
          customer_id: d.customer_id, invoice_id: d.invoice_id, receipt_date: v.date(pay.receipt_date, 'Receipt date'), amount: pay.amount,
          payment_mode: pay.payment_mode, reference_no: pay.reference_no, received_in: pay.received_in,
          remarks: `Collected at delivery ${d.dispatch_no}`,
        }, userId, ip);
      }
      await conn.query(
        "UPDATE sales_dispatches SET status = 'DELIVERED', delivered_at = NOW(), received_by = ?, receipt_id = ?, remarks = COALESCE(?, remarks) WHERE id = ?",
        [receivedBy, receipt ? receipt.id : null, remarks, id]);
    } else {
      // packets of this challan that were already returned: cancelling it would let them be sent again
      await conn.query('SELECT id FROM sales_invoices WHERE id = ? FOR UPDATE', [d.invoice_id]);
      const [short] = await conn.query(
        `SELECT dd.invoice_detail_id FROM sales_dispatch_details dd WHERE dd.dispatch_id = ?
            AND (SELECT COALESCE(SUM(o.quantity), 0) FROM sales_dispatch_details o JOIN sales_dispatches s ON s.id = o.dispatch_id
                  WHERE o.invoice_detail_id = dd.invoice_detail_id AND s.status <> 'CANCELLED' AND s.id <> dd.dispatch_id)
              < (SELECT COALESCE(SUM(c.quantity - c.undispatched_qty), 0) FROM sales_credit_note_details c JOIN sales_credit_notes cn ON cn.id = c.credit_note_id
                  WHERE c.invoice_detail_id = dd.invoice_detail_id AND cn.status = 'POSTED') LIMIT 1`, [id]);
      if (short.length) throw new AppError(`Packets of ${d.dispatch_no} are already returned. Cancel those sales returns first`, 409);
      await conn.query("UPDATE sales_dispatches SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    }
    await audit({ userId, action: to === 'CANCELLED' ? 'CANCEL' : 'STATUS_CHANGE', table: 'sales_dispatches', recordId: id, oldValues: { status: d.status },
      newValues: { status: to, received_by: receivedBy, reason, receipt_no: receipt ? receipt.receipt_no : null }, ip }, conn);
    return { ...(await getById(id, conn)), receipt: receipt && { id: receipt.id, receipt_no: receipt.receipt_no, amount: receipt.amount, customer_outstanding: receipt.customer_outstanding } };
  });
}

// dispatches of one invoice (invoice detail)
async function forInvoice(invoiceId, db = pool) {
  const [rows] = await db.query(`${HEAD_SELECT} WHERE d.invoice_id = ? ORDER BY d.id`, [invoiceId]);
  return rows.map(shape);
}

// true when the invoice has a dispatch that is not cancelled
async function hasLive(conn, invoiceId) {
  const [[r]] = await conn.query("SELECT COUNT(*) AS c FROM sales_dispatches WHERE invoice_id = ? AND status <> 'CANCELLED'", [invoiceId]);
  return n(r.c) > 0;
}

module.exports = { MODES, statusForInvoices, pendingInvoices, list, summary, getById, create, setStatus, forInvoice, hasLive };
