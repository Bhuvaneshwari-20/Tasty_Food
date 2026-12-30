// Sales Order = the customer's order (packets of a pack size).
//   PENDING -> (accept) ACCEPTED -> PARTIALLY_DELIVERED -> DELIVERED      (delivery = invoices)
//           -> (reject) REJECTED (edit = sent again)
//   CLOSED    = the rest will not be supplied (short close)
//   CANCELLED = only while nothing is invoiced
// After accepting: each line is checked against finished goods stock.
//   enough stock -> Invoice (goods go out of stock)
//   short        -> Production Request (product preparation) for the missing kg
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const fg = require('./finishedGoodsService');

const HEAD_SELECT = `
  SELECT o.*, c.customer_code, c.customer_name, c.mobile AS customer_mobile, c.gstin AS customer_gstin, c.city AS customer_city,
         c.tax_type, c.credit_days, c.address AS customer_address,
         u.full_name AS created_by_name, dcd.full_name AS decided_by_name,
         (SELECT COUNT(*) FROM sales_order_details d WHERE d.order_id = o.id) AS item_count,
         (SELECT GROUP_CONCAT(CONCAT(p.product_name, ' ', r.packing_size_label) ORDER BY d.id SEPARATOR ', ')
            FROM sales_order_details d JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
           WHERE d.order_id = o.id AND d.is_free = 0) AS items_text,
         COALESCE((SELECT SUM(i.total_amount) FROM sales_invoices i WHERE i.order_id = o.id AND i.status = 'POSTED'), 0) AS invoiced_amount,
         COALESCE((SELECT SUM(rc.amount) FROM customer_receipts rc JOIN sales_invoices i ON i.id = rc.invoice_id
                    WHERE i.order_id = o.id AND i.status = 'POSTED' AND rc.status = 'POSTED'), 0) AS received_amount,
         COALESCE((SELECT SUM(cn.total_amount) FROM sales_credit_notes cn JOIN sales_invoices i ON i.id = cn.invoice_id
                    WHERE i.order_id = o.id AND cn.status = 'POSTED' AND ${S.cnBalanceSql('cn')}), 0) AS credited_amount
    FROM sales_orders o
    JOIN customers c ON c.id = o.customer_id
    JOIN users u ON u.id = o.created_by
    LEFT JOIN users dcd ON dcd.id = o.decided_by`;

const day = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
const shapeHead = (r) => ({
  ...r, order_date: day(r.order_date), delivery_date: day(r.delivery_date),
  sub_total: Number(r.sub_total), gst_total: Number(r.gst_total), total_amount: Number(r.total_amount),advance_amount: Number(r.advance_amount || 0),
  invoiced_amount: Number(r.invoiced_amount), received_amount: Number(r.received_amount), credited_amount: Number(r.credited_amount || 0), item_count: Number(r.item_count),
});

// delivered (invoiced) per order line: Map(id -> { paid, free, free_value })
async function deliveredSplit(db, lineIds) {
  const out = new Map();
  if (!lineIds.length) return out;
  const [rows] = await db.query(
    `SELECT d.order_detail_id AS id, SUM(d.quantity) AS q, SUM(d.free_qty) AS f, SUM(d.free_value) AS fv FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id
      WHERE d.order_detail_id IN (?) AND i.status = 'POSTED' GROUP BY d.order_detail_id`, [lineIds]);
  rows.forEach((r) => out.set(r.id, { paid: Number(r.q), free: Number(r.f), free_value: Number(r.fv) }));
  return out;
}
// all packets (paid + free) delivered per order line
async function deliveredByLine(db, lineIds) {
  return new Map([...(await deliveredSplit(db, lineIds))].map(([id, x]) => [id, x.paid + x.free]));
}

async function loadLines(db, orderId) {
  const [rows] = await db.query(
    `SELECT d.*, p.product_code, p.product_name, r.sku_code, r.packing_size_label, r.weight_grams, r.mrp, r.pcs_per_bundle, ${S.HSN_SQL} AS hsn_code
       FROM sales_order_details d JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE d.order_id = ? ORDER BY d.id`, [orderId]);
  const del = await deliveredSplit(db, rows.map((r) => r.id));
  const stock = await fg.availableByRate(db, rows.map((r) => r.packing_rate_id));
  const godown = await fg.godownByRate(db, rows.map((r) => r.packing_rate_id));   // bundled + still to be bundled
  // batches the packets of each line were delivered from
  const [batches] = rows.length ? await db.query(
    `SELECT x.order_detail_id AS id, ${codeSql('k.batch_id', 'x.packing_rate_id')} AS batch_no, SUM(k.quantity) AS q FROM sales_invoice_picks k JOIN sales_invoice_details x ON x.id = k.invoice_detail_id
       JOIN sales_invoices i ON i.id = x.invoice_id AND i.status = 'POSTED' LEFT JOIN batch_master b ON b.id = k.batch_id
      WHERE x.order_detail_id IN (?) GROUP BY x.order_detail_id, k.batch_id, x.packing_rate_id, b.batch_no ORDER BY MIN(k.id)`, [rows.map((r) => r.id)]) : [[]];
  const num = ['rate', 'disc_percent', 'gst_percent', 'gross_amount', 'discount_amount', 'taxable_amount', 'gst_amount', 'line_total', 'weight_grams', 'mrp'];
  // an older order can have a pack size twice (paid line, then its free line): the first line takes the stock first
  const left = new Map(stock);
  const leftAll = new Map(godown);
  return rows.map((r) => {
    const o = { ...r, ...S.bagFields(r) };
    num.forEach((k) => { o[k] = Number(r[k]); });
    const d = del.get(r.id) || { paid: 0, free: 0, free_value: 0 };
    o.pcs_per_bundle = Number(r.pcs_per_bundle) || null;      // packets per bag now (pcs_per_bag = when the order was taken)
    o.total_kg = S.r3(o.total_qty * S.packKg(o.weight_grams));
    o.delivered_qty = d.paid;
    o.delivered_free = d.free;
    o.pending_qty = Math.max(o.quantity - d.paid, 0);         // paid packets still to deliver
    o.pending_free = Math.max(o.free_qty - d.free, 0);
    o.pending_free_value = Math.max(S.r2(o.free_value - d.free_value), 0);
    o.pending_total = o.pending_qty + o.pending_free;
    o.is_free = Number(r.is_free) === 1;
    o.stock_total = stock.get(r.packing_rate_id) || 0;       // whole stock of the pack size
    o.in_stock = left.get(r.packing_rate_id) || 0;           // what this line can still take
    left.set(r.packing_rate_id, Math.max(o.in_stock - o.pending_total, 0));
    o.in_godown = leftAll.get(r.packing_rate_id) || 0;       // bundled + not bundled
    leftAll.set(r.packing_rate_id, Math.max(o.in_godown - o.pending_total, 0));
    o.godown_total = godown.get(r.packing_rate_id) || 0;
    o.shortage = Math.max(o.pending_total - o.in_godown, 0);                                  // has to be made
    o.to_bundle = Math.max(o.pending_total - o.shortage - o.in_stock, 0);                     // packed already, only the bags are missing
    o.shortage_kg = S.r3(o.shortage * S.packKg(o.weight_grams));
    o.can_supply = Math.min(o.pending_qty, o.in_stock);
    o.can_supply_free = Math.min(o.pending_free, Math.max(o.in_stock - o.can_supply, 0));
    o.batches = batches.filter((b) => b.id === r.id).map((b) => ({ batch_no: b.batch_no || 'Opening stock', quantity: Number(b.q) }));
    return o;
  });
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'order id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE o.id = ?`, [id]);
  if (!rows.length) throw new AppError('Sales order not found', 404);
  const head = shapeHead(rows[0]);
  const lines = await loadLines(db, id);
  const [invoices] = await db.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.total_amount, i.status, u.full_name AS created_by_name, ${S.creditedSql('i')} AS credited,
            COALESCE((SELECT SUM(r.amount) FROM customer_receipts r WHERE r.invoice_id = i.id AND r.status = 'POSTED'), 0) AS received
       FROM sales_invoices i JOIN users u ON u.id = i.created_by WHERE i.order_id = ? ORDER BY i.id`, [id]);
  const [requests] = await db.query(
    `SELECT q.id, q.request_no, q.request_date, q.planned_kg, q.status, q.indent_id, q.batch_id, p.product_name, b.batch_no, b.status AS batch_status, im.indent_no, im.status AS indent_status
       FROM production_requests q JOIN product_master p ON p.id = q.product_id
       LEFT JOIN batch_master b ON b.id = q.batch_id LEFT JOIN indent_master im ON im.id = q.indent_id
      WHERE q.order_id = ? ORDER BY q.id`, [id]);
  const stages = requests.length ? await require('./productionRequestService').stagesOf(db, requests.map((q) => q.id)) : new Map();   // lazy: avoids a circular import
  const open = S.ORDER_OPEN.includes(head.status);
  const pendingLines = lines.filter((l) => l.pending_total > 0);
  return {
    ...head,
    lines,
    invoices: invoices.map((i) => ({ ...i, invoice_date: day(i.invoice_date), total_amount: Number(i.total_amount), received: Number(i.received), credited: Number(i.credited),
      outstanding: i.status === 'POSTED' ? S.r2(Number(i.total_amount) - Number(i.received) - Number(i.credited)) : 0 })),
    production_requests: requests.map((q) => ({ ...q, stage: stages.get(q.id) || null, request_date: day(q.request_date), planned_kg: Number(q.planned_kg) })),
    // what can happen next (only for an accepted order)
    fulfilment: open ? {
      pending_lines: pendingLines.length,
      can_invoice: pendingLines.some((l) => l.can_supply + l.can_supply_free > 0),
      all_in_stock: pendingLines.length > 0 && pendingLines.every((l) => l.shortage === 0 && l.to_bundle === 0),
      to_bundle: pendingLines.reduce((a, l) => a + l.to_bundle, 0),   // packets to put in bags before the whole order can be invoiced
      short_lines: pendingLines.filter((l) => l.shortage > 0).length,
    } : null,
    outstanding: S.r2(head.invoiced_amount - head.received_amount - head.credited_amount),
  };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(o.order_no LIKE ? OR c.customer_name LIKE ? OR o.customer_ref LIKE ?)');
    args.push(like, like, like);
  }
  if (q.status) { where.push('o.status IN (?)'); args.push(String(q.status).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean)); }
  if (q.customer_id) { where.push('o.customer_id = ?'); args.push(v.toId(q.customer_id, 'customer')); }
  if (q.open === 'true') { where.push('o.status IN (?)'); args.push(S.ORDER_OPEN); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM sales_orders o JOIN customers c ON c.id = o.customer_id ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY o.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [counts] = await pool.query('SELECT status, COUNT(*) AS n FROM sales_orders GROUP BY status');
  // stock check for the open orders on this page (one query per order is fine for a page of 20)
  const items = [];
  for (const r of rows) {
    const h = shapeHead(r);
    if (S.ORDER_OPEN.includes(h.status)) {
      const lines = await loadLines(pool, h.id);
      const pend = lines.filter((l) => l.pending_total > 0);
      h.stock_state = !pend.length ? 'NONE' : pend.every((l) => l.shortage === 0 && l.to_bundle === 0) ? 'IN_STOCK' : pend.every((l) => l.shortage === 0) ? 'TO_BUNDLE' : pend.some((l) => l.can_supply + l.can_supply_free > 0) ? 'PART' : 'SHORT';
    }
    items.push(h);
  }
  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])) };
}

/* ---------- write ---------- */
async function cleanInput(db, body) {
  const d = {
    order_date: v.date(body.order_date, 'Order date'),
    customer_id: v.toId(body.customer_id, 'customer'),
    customer_ref: v.optStr(body.customer_ref, 'Customer PO / reference', 60),
    delivery_date: v.clean(body.delivery_date) ? v.date(body.delivery_date, 'Delivery date', { allowFuture: true }) : null,
    delivery_address: v.optStr(body.delivery_address, 'Delivery address', 255),
    remarks: v.optStr(body.remarks, 'Remarks', 255),
  };
  if (d.delivery_date && d.delivery_date < d.order_date) throw new AppError('Delivery date cannot be before the order date');
   d.advance_amount = S.r2(Number(body.advance_amount) || 0);
  if (d.advance_amount < 0) throw new AppError('Advance payment cannot be negative');
  const [[c]] = await db.query('SELECT id, customer_name, is_active FROM customers WHERE id = ?', [d.customer_id]);
  if (!c) throw new AppError('Customer not found', 404);
  if (!c.is_active) throw new AppError(`${c.customer_name} is inactive`);
  const seen = new Set();
  d.lines = [];
  for (const [i, l] of S.cleanLines(body.lines, 'item').entries()) {
    const label = `Item ${i + 1}`;
    const rateId = v.toId(l && l.packing_rate_id, `${label}: product / pack size`);
    if (seen.has(rateId)) throw new AppError(`${label}: the same pack size is added twice. Change the quantity of the first line instead`);
    seen.add(rateId);
    const [[r]] = await db.query(
      `SELECT r.id, r.product_id, r.sku_code, r.is_active, r.pcs_per_bundle, p.product_name, p.is_active AS product_active
         FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?`, [rateId]);
    if (!r) throw new AppError(`${label}: pack size not found`, 404);
    if (!r.is_active || !r.product_active) throw new AppError(`${label}: ${r.product_name} ${r.sku_code} is inactive`);
    const pcs = Number(r.pcs_per_bundle) || null;            // packets per bag, kept on the line as it is today
    const byBag = l.bag_rate !== undefined && l.bag_rate !== null && String(l.bag_rate).trim() !== '';
    if (byBag && !pcs) throw new AppError(`${label}: bag size not set for ${r.product_name} ${r.sku_code}. Enter packets and the rate per packet`);
    const qty = S.readPaid(l, pcs, label, v, AppError);
    if (qty < 1) throw new AppError(`${label}: enter the bags or packets`);
    const bagRate = byBag ? v.num(l.bag_rate, `${label}: rate per bag`, { max: 99999999, decimals: 4 }) : null;
    // rate per packet: typed when there is no bag size (or by an older app); otherwise only for information, amounts never use it
    const rate = byBag ? S.r4(bagRate / pcs) : v.num(l.rate, `${label}: rate`, { max: 99999999, decimals: 4 });
    if ((byBag ? bagRate : rate) <= 0) throw new AppError(`${label}: rate must be greater than 0`);
    const disc = v.num(l.disc_percent, `${label}: discount %`, { max: 100, decimals: 2 });
    const gst = v.num(l.gst_percent, `${label}: GST %`, { max: 100, decimals: 2 });
    const freeQty = v.intRange(l.free_qty ?? l.free_quantity, `${label}: free packets`, 0, 10000000, 0);
    if (freeQty) {
      // free packets are customer-wise: only a customer with a rule for this pack size may get them
      const [[rule]] = await db.query(
        "SELECT buy_qty, DATE_FORMAT(valid_from, '%Y-%m-%d') AS valid_from, DATE_FORMAT(valid_to, '%Y-%m-%d') AS valid_to FROM customer_free_rules WHERE customer_id = ? AND packing_rate_id = ?", [d.customer_id, rateId]);
      if (!rule) throw new AppError(`${label}: ${c.customer_name} has no free packet rule for ${r.product_name} ${r.sku_code}. Remove the free packets, or add the rule in Free pcs rules`);
      // the offer counts by the ORDER date
      if ((rule.valid_from && d.order_date < rule.valid_from) || (rule.valid_to && d.order_date > rule.valid_to)) {
        const dmy = (x) => (x ? x.split('-').reverse().join('-') : '');
        throw new AppError(`${label}: the free packet offer of ${r.product_name} ${r.sku_code} is from ${dmy(rule.valid_from)} to ${dmy(rule.valid_to)}. The order date ${dmy(d.order_date)} is outside it, so remove the free packets`);
      }
    }
    const typed = l.free_value !== undefined && l.free_value !== null && String(l.free_value).trim() !== '';
    const freeValue = !freeQty ? 0 : typed ? v.num(l.free_value, `${label}: free value`, { max: 99999999, decimals: 2 }) : S.defaultFreeValue(freeQty, pcs);
    const snap = byBag ? pcs : null;
    d.lines.push({ product_id: r.product_id, packing_rate_id: r.id, quantity: qty, rate, disc, gst, remarks: v.optStr(l.remarks, `${label}: remarks`, 255),
      ...S.splitBags(qty, snap), free_qty: freeQty, free_value: freeValue, pcs_per_bag: snap, bag_rate: bagRate,
      pr: S.priceSaleLine({ qty, bagRate, pcs: snap, rate, disc, gst, freeValue }) });
  }
  d.sub_total = S.r2(d.lines.reduce((a, l) => a + l.pr.taxable, 0));
  d.gst_total = S.r2(d.lines.reduce((a, l) => a + l.pr.gst, 0));
  d.total_amount = S.r2(d.sub_total + d.gst_total);
    if (d.advance_amount > d.total_amount + 0.001) throw new AppError('Advance payment cannot be more than the order total');
  return d;
}

async function insertLines(conn, orderId, lines) {
  for (const l of lines) {
    await conn.query(
      `INSERT INTO sales_order_details (order_id, product_id, packing_rate_id, quantity, rate, disc_percent, gst_percent,
         gross_amount, discount_amount, taxable_amount, gst_amount, line_total, bags, loose_pkts, free_qty, free_value, pcs_per_bag, bag_rate, remarks)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [orderId, l.product_id, l.packing_rate_id, l.quantity, l.rate, l.disc, l.gst, l.pr.gross, l.pr.discount, l.pr.taxable, l.pr.gst, l.pr.total,
        l.bags, l.loose_pkts, l.free_qty, l.free_value, l.pcs_per_bag, l.bag_rate, l.remarks]);
  }
}

async function create(body, userId, ip) {
  return withTransaction(async (conn) => {
    const d = await cleanInput(conn, body);
    const no = await nextNumber(conn, 'SALES_ORDER');
    const [r] = await conn.query(
      `INSERT INTO sales_orders (order_no, order_date, customer_id, customer_ref, delivery_date, delivery_address, status, sub_total, gst_total, total_amount, advance_amount, remarks, created_by)
       VALUES (?,?,?,?,?,?,'PENDING',?,?,?,?,?,?)`,
      [no, d.order_date, d.customer_id, d.customer_ref, d.delivery_date, d.delivery_address, d.sub_total, d.gst_total, d.total_amount, d.advance_amount, d.remarks, userId]);
          await insertLines(conn, r.insertId, d.lines);
    await audit({ userId, action: 'CREATE', table: 'sales_orders', recordId: r.insertId, newValues: { order_no: no, customer_id: d.customer_id, total: d.total_amount, lines: d.lines.length }, ip }, conn);
    return getById(r.insertId, conn);
  });
}

async function lockOrder(conn, id) {
  const [[o]] = await conn.query('SELECT * FROM sales_orders WHERE id = ? FOR UPDATE', [id]);
  if (!o) throw new AppError('Sales order not found', 404);
  return o;
}
const said = (s) => s.toLowerCase().replace(/_/g, ' ');

// Edit only before it is accepted (PENDING) or after a rejection (REJECTED -> sent again)
async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'order id');
  return withTransaction(async (conn) => {
    const o = await lockOrder(conn, id);
    if (!['PENDING', 'REJECTED'].includes(o.status)) throw new AppError(`Order ${o.order_no} is ${said(o.status)} and cannot be edited`);
    const d = await cleanInput(conn, body);
    await conn.query(
      `UPDATE sales_orders SET order_date=?, customer_id=?, customer_ref=?, delivery_date=?, delivery_address=?, sub_total=?, gst_total=?, total_amount=?, advance_amount=?, remarks=?,
         status='PENDING', decided_by=NULL, decided_at=NULL, decision_remarks=NULL WHERE id=?`,
      [d.order_date, d.customer_id, d.customer_ref, d.delivery_date, d.delivery_address, d.sub_total, d.gst_total, d.total_amount, d.advance_amount, d.remarks, id]);
          await conn.query('DELETE FROM sales_order_details WHERE order_id = ?', [id]);
    await insertLines(conn, id, d.lines);
    await audit({ userId, action: 'UPDATE', table: 'sales_orders', recordId: id, oldValues: { status: o.status, total: Number(o.total_amount) }, newValues: { status: 'PENDING', total: d.total_amount }, ip }, conn);
    return getById(id, conn);
  });
}

// user = req.user (the credit limit override needs the user's rights); a plain id still works (no override possible)
async function decide(idRaw, body, user, ip) {
  const id = v.toId(idRaw, 'order id');
  const userId = typeof user === 'object' && user ? user.id : user;
  const approve = v.toBool(body.approve, 'Accept');
  let remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  const override = body.override === true || body.override === 'true';
  const result = await withTransaction(async (conn) => {
    const o = await lockOrder(conn, id);
    if (o.status !== 'PENDING') throw new AppError(`Order ${o.order_no} is not waiting to be accepted`);
    const status = approve ? 'ACCEPTED' : 'REJECTED';
    let creditWarning = null;
    if (approve) {
      // credit limit: only a note on the order, it never stops the accept
      creditWarning = await require('./customerService').creditCheck(conn, o.customer_id, Number(o.total_amount),
        { user: typeof user === 'object' ? user : null, override, what: `Order ${o.order_no}` });
      if (creditWarning) remarks = [remarks, 'Above the credit limit'].filter(Boolean).join(' · ').slice(0, 255);
    }
    await conn.query('UPDATE sales_orders SET status = ?, decided_by = ?, decided_at = NOW(), decision_remarks = ? WHERE id = ?', [status, userId, remarks, id]);
    await audit({ userId, action: approve ? 'APPROVE' : 'REJECT', table: 'sales_orders', recordId: id, oldValues: { status: o.status }, newValues: { status, remarks, credit_warning: creditWarning }, ip }, conn);
    return { ...(await getById(id, conn)), warnings: creditWarning ? [creditWarning] : [] };
  });
  // after commit; an alert problem must not fail the accept
  if (approve) notifyAccepted(result).catch((e) => console.error('Order alert:', e.message));
  return result;
}

// What the accepted orders still need of a product, after the packets in stock. Used in Batching: "orders need 20 kg".
// The operator types what he really puts in (e.g. 23 kg); the difference is the extra for wastage.
async function batchNeed(productIdRaw) {
  const productId = v.toId(productIdRaw, 'product');
  const [packs] = await pool.query('SELECT id, packing_size_label, weight_grams FROM product_packing_rates WHERE product_id = ?', [productId]);
  const ids = packs.map((p) => p.id);
  const stock = await fg.godownByRate(pool, ids);   // packed packets that wait for bundling do not have to be made again
  const demand = await fg.demandByRate(pool, ids);
  const sizes = packs.map((p) => {
    const packets = Math.max((demand.get(p.id) || 0) - (stock.get(p.id) || 0), 0);
    return { packing_size_label: p.packing_size_label, packets, kg: S.r3(packets * S.packKg(p.weight_grams)) };
  }).filter((x) => x.packets > 0);
  // batches of this product that are already running: maybe nothing more has to be made
  const [[run]] = await pool.query("SELECT COALESCE(SUM(planned_qty_kg), 0) AS kg, COUNT(*) AS c FROM batch_master WHERE product_id = ? AND status = 'IN_PROGRESS'", [productId]);
  return { need_kg: S.r3(sizes.reduce((a, x) => a + x.kg, 0)), sizes, running_kg: S.r3(run.kg), running_batches: Number(run.c) };
}

// Accepted order: stock short -> tell production how many kg to make, otherwise tell sales to invoice.
// Packets that other accepted orders are waiting for are not counted as free stock.
async function notifyAccepted(o) {
  const { notify } = require('./notificationService');
  const short = new Map(); // product -> { packets, kg }
  const others = await fg.demandByRate(pool, o.lines.map((l) => l.packing_rate_id), o.id);
  const left = new Map(); // pack size -> packets this order can really take
  o.lines.forEach((l) => {
    const k = l.packing_rate_id;
    if (!left.has(k)) left.set(k, Math.max(l.godown_total - (others.get(k) || 0), 0));
    const packets = Math.max(l.pending_total - left.get(k), 0);
    left.set(k, Math.max(left.get(k) - l.pending_total, 0));
    if (!packets) return;
    const x = short.get(l.product_name) || { packets: 0, kg: 0 };
    x.packets += packets; x.kg = S.r3(x.kg + packets * S.packKg(l.weight_grams));
    short.set(l.product_name, x);
  });
  const base = { screen: 'SalesOrderDetail', params: { id: o.id } };
  if (!short.size) {
    return notify({ ...base, type: 'ORDER_IN_STOCK', severity: 'success', module: 'sales_order',
      title: `${o.order_no}: stock is ready`, message: o.fulfilment && o.fulfilment.to_bundle ? `Packets are in stock. Bundle ${o.fulfilment.to_bundle} packets, then make the invoice.` : 'Packets are in stock. Make the invoice.', dedupeKey: `so-stock-${o.id}` });
  }
  const list = [...short].map(([name, x]) => `${name} ${x.kg} kg (${x.packets} packets)`).join(', ');
  return notify({ ...base, type: 'ORDER_NEEDS_BATCH', severity: 'danger', module: 'batching',
    title: `${o.order_no}: batch needed`, message: `Make ${list}${o.delivery_date ? ` by ${o.delivery_date}` : ''}.`, dedupeKey: `so-make-${o.id}` });
}

// Delivery status from the invoices. Call inside the transaction that posted / cancelled an invoice.
async function refreshDelivery(conn, orderId) {
  const [[o]] = await conn.query('SELECT id, status FROM sales_orders WHERE id = ? FOR UPDATE', [orderId]);
  if (!o || !['ACCEPTED', 'PARTIALLY_DELIVERED', 'DELIVERED'].includes(o.status)) return o && o.status;
  const [lines] = await conn.query('SELECT id, quantity, free_qty FROM sales_order_details WHERE order_id = ?', [orderId]);
  const del = await deliveredSplit(conn, lines.map((l) => l.id));
  const got = (l) => del.get(l.id) || { paid: 0, free: 0 };
  const done = lines.every((l) => got(l).paid >= l.quantity && got(l).free >= l.free_qty);
  const any = lines.some((l) => got(l).paid + got(l).free > 0);
  const status = done && lines.length ? 'DELIVERED' : any ? 'PARTIALLY_DELIVERED' : 'ACCEPTED';
  if (status !== o.status) await conn.query('UPDATE sales_orders SET status = ? WHERE id = ?', [status, orderId]);
  return status;
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'order id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const o = await lockOrder(conn, id);
    if (['CANCELLED', 'CLOSED', 'DELIVERED'].includes(o.status)) throw new AppError(`Order ${o.order_no} is ${said(o.status)}`);
    const [[inv]] = await conn.query("SELECT COUNT(*) AS n FROM sales_invoices WHERE order_id = ? AND status = 'POSTED'", [id]);
    if (Number(inv.n)) throw new AppError('This order has invoices. Cancel those invoices first, or use Close instead');
    await conn.query("UPDATE production_requests SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE order_id = ? AND status = 'ACTIVE' AND batch_id IS NULL",
      [`Order ${o.order_no} cancelled`, userId, id]);
    await conn.query("UPDATE sales_orders SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CANCEL', table: 'sales_orders', recordId: id, oldValues: { status: o.status }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// Short close: what is not delivered yet will not be supplied
async function close(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'order id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const o = await lockOrder(conn, id);
    if (!S.ORDER_OPEN.includes(o.status)) throw new AppError(`Order ${o.order_no} is ${said(o.status)} and cannot be closed`);
    await conn.query("UPDATE production_requests SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE order_id = ? AND status = 'ACTIVE' AND batch_id IS NULL",
      [`Order ${o.order_no} closed`, userId, id]);
    await conn.query("UPDATE sales_orders SET status = 'CLOSED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CLOSE', table: 'sales_orders', recordId: id, oldValues: { status: o.status }, newValues: { status: 'CLOSED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

module.exports = { list, getById, create, update, decide, cancel, close, refreshDelivery, loadLines, deliveredByLine, batchNeed };
