// Sales return = GST credit note against one posted invoice (our tables: sales_credit_notes / _details / _picks).
//   Each returned line is priced like the invoice line (same rate, discount, GST) and the totals use the invoice rules (CGST + SGST or IGST,
//   rounded to the rupee), so the credit note is a proper GST document.
//   RESALEABLE packets go back to finished goods stock, to the same lots they were sold from (newest pick first) - RESTOCK picks.
//   DAMAGED packets do not move stock: their cost stays in the cost of goods sold (a loss).
//   Paid and free packets are returned separately (quantity / free_qty). Free packets take back only their own small value.
//   Resolution:
//     CREDIT       the amount is taken off what the customer owes (settled at once)
//     REFUND       money is paid back - PENDING until Settle (refund paid)
//     REPLACEMENT  new packets are sent - PENDING until Settle, which takes them from stock oldest first (REPLACE picks); money does not change
//   Customer outstanding and net sales count REFUND / CREDIT credit notes only.
//   Cancel: the packets put back are taken out again only if they are still in stock; a settled replacement cannot be cancelled.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const fg = require('./finishedGoodsService');

const RESOLUTIONS = ['REFUND', 'REPLACEMENT', 'CREDIT'];
const CONDITIONS = ['RESALEABLE', 'DAMAGED'];
const REASONS = ['Damaged / torn pack', 'Expired / near expiry', 'Quality complaint', 'Wrong item supplied', 'Excess stock returned', 'Other'];
const day = (d) => (d ? String(d).slice(0, 10) : null);
const MONEY = ['sub_total', 'cgst_amount', 'sgst_amount', 'igst_amount', 'gst_total', 'round_off', 'total_amount', 'cost_value'];

// already returned per invoice line (posted credit notes): Map(id -> { paid, free, free_value })
async function returnedSplit(db, detailIds) {
  const out = new Map();
  if (!detailIds.length) return out;
  const [rows] = await db.query(
    `SELECT d.invoice_detail_id AS id, SUM(d.quantity) AS q, SUM(d.free_qty) AS f, SUM(d.free_value) AS fv FROM sales_credit_note_details d JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE d.invoice_detail_id IN (?) AND cn.status = 'POSTED' GROUP BY d.invoice_detail_id`, [detailIds]);
  rows.forEach((r) => out.set(r.id, { paid: Number(r.q), free: Number(r.f), free_value: Number(r.fv) }));
  return out;
}
// all packets (paid + free) returned per invoice line
async function returnedByDetail(db, detailIds) {
  return new Map([...(await returnedSplit(db, detailIds))].map(([id, x]) => [id, x.paid + x.free]));
}

// invoice lines with sold / returned / can return
async function invoiceLines(db, invoiceId) {
  const [lines] = await db.query(
    `SELECT d.id, d.product_id, d.packing_rate_id, d.quantity, d.rate, d.disc_percent, d.gst_percent, d.unit_cost, d.taxable_amount, d.line_total, d.is_free,
            d.free_qty, d.free_value, d.pcs_per_bag, d.bag_rate, p.product_name, ${S.HSN_SQL} AS hsn_code, r.sku_code, r.packing_size_label, r.weight_grams
       FROM sales_invoice_details d JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE d.invoice_id = ? ORDER BY d.id`, [invoiceId]);
  const ret = await returnedSplit(db, lines.map((l) => l.id));
  return lines.map((l) => {
    const back = ret.get(l.id) || { paid: 0, free: 0, free_value: 0 };
    const returned = back.paid;
    return { invoice_detail_id: l.id, product_id: l.product_id, packing_rate_id: l.packing_rate_id, product_name: l.product_name, hsn_code: l.hsn_code, is_free: Number(l.is_free) === 1,
      sku_code: l.sku_code, packing_size_label: l.packing_size_label, weight_grams: Number(l.weight_grams),
      sold: Number(l.quantity), returned, can_return: Math.max(Number(l.quantity) - returned, 0),
      free_qty: Number(l.free_qty), free_value: Number(l.free_value), returned_free: back.free, can_return_free: Math.max(Number(l.free_qty) - back.free, 0),
      free_value_left: Math.max(S.r2(Number(l.free_value) - back.free_value), 0), pcs_per_bag: Number(l.pcs_per_bag) || null, bag_rate: l.bag_rate === null ? null : Number(l.bag_rate),
      rate: Number(l.rate), disc_percent: Number(l.disc_percent), gst_percent: Number(l.gst_percent), unit_cost: Number(l.unit_cost) };
  });
}

// invoice value that no other money credit note has taken yet
async function creditable(db, invoiceId, invoiceTotal, exceptCnId = 0) {
  const [[r]] = await db.query(
    `SELECT COALESCE(SUM(total_amount), 0) AS r FROM sales_credit_notes WHERE invoice_id = ? AND status = 'POSTED' AND resolution IN ${S.CN_MONEY_SQL} AND id <> ?`, [invoiceId, exceptCnId]);
  return Math.max(S.r2(Number(invoiceTotal) - Number(r.r)), 0);
}

// A REFUND hands money back, so it can never be more than the money received on the invoice that has not been refunded already.
async function refundRoom(db, invoiceId, exceptCnId = 0) {
  const [[rc]] = await db.query("SELECT COALESCE(SUM(amount), 0) AS r FROM customer_receipts WHERE invoice_id = ? AND status = 'POSTED'", [invoiceId]);
  const [[rf]] = await db.query(
    "SELECT COALESCE(SUM(total_amount), 0) AS r FROM sales_credit_notes WHERE invoice_id = ? AND status = 'POSTED' AND resolution = 'REFUND' AND id <> ?", [invoiceId, exceptCnId]);
  const received = S.r2(rc.r); const refunded = S.r2(rf.r);
  return { received, refunded, refundable: Math.max(S.r2(received - refunded), 0) };
}

/* ---------- invoices that still have packets which can be returned ---------- */
async function returnableInvoices(q = {}) {
  if (q.invoice_id) {
    const id = v.toId(q.invoice_id, 'invoice');
    const [[inv]] = await pool.query(
      `SELECT i.id, i.invoice_no, i.invoice_date, i.status, i.tax_type, i.total_amount, i.customer_id, c.customer_name
         FROM sales_invoices i JOIN customers c ON c.id = i.customer_id WHERE i.id = ?`, [id]);
    if (!inv) throw new AppError('Invoice not found', 404);
    const refund = await refundRoom(pool, id);
    return { items: [{ ...inv, invoice_date: day(inv.invoice_date), total_amount: Number(inv.total_amount), received: refund.received, refunded: refund.refunded, refundable: refund.refundable, creditable: await creditable(pool, id, inv.total_amount), lines: await invoiceLines(pool, id) }],
      resolutions: RESOLUTIONS, conditions: CONDITIONS, reasons: REASONS };
  }
  const w = ["i.status = 'POSTED'"]; const a = [];
  if (q.customer_id) { w.push('i.customer_id = ?'); a.push(v.toId(q.customer_id, 'customer')); }
  const s = v.clean(q.search);
  if (s) { w.push('(i.invoice_no LIKE ? OR c.customer_name LIKE ?)'); a.push(`%${s}%`, `%${s}%`); }
  const [rows] = await pool.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.total_amount, c.customer_name,
            SUM(d.quantity + d.free_qty) - COALESCE((SELECT SUM(x.quantity + x.free_qty) FROM sales_credit_note_details x JOIN sales_credit_notes cn ON cn.id = x.credit_note_id
                                          JOIN sales_invoice_details y ON y.id = x.invoice_detail_id
                                         WHERE y.invoice_id = i.id AND cn.status = 'POSTED'), 0) AS returnable
       FROM sales_invoices i JOIN customers c ON c.id = i.customer_id JOIN sales_invoice_details d ON d.invoice_id = i.id
      WHERE ${w.join(' AND ')} GROUP BY i.id HAVING returnable > 0 ORDER BY i.invoice_date DESC, i.id DESC LIMIT 50`, a);
  return { items: rows.map((r) => ({ ...r, invoice_date: day(r.invoice_date), total_amount: Number(r.total_amount), returnable: Number(r.returnable) })),
    resolutions: RESOLUTIONS, conditions: CONDITIONS, reasons: REASONS };
}

/* ---------- read ---------- */
const HEAD_SELECT = `
  SELECT cn.*, i.invoice_no, i.invoice_date, i.order_id, c.customer_code, c.customer_name, c.gstin AS customer_gstin, c.mobile AS customer_mobile,
         c.address AS customer_address, c.city AS customer_city, c.state AS customer_state,
         u.full_name AS created_by_name, cu.full_name AS cancelled_by_name,
         (SELECT COALESCE(SUM(d.quantity + d.free_qty), 0) FROM sales_credit_note_details d WHERE d.credit_note_id = cn.id) AS packets,
         (SELECT GROUP_CONCAT(DISTINCT r.sku_code ORDER BY r.sku_code SEPARATOR ', ') FROM sales_credit_note_details d
            JOIN product_packing_rates r ON r.id = d.packing_rate_id WHERE d.credit_note_id = cn.id) AS skus,
         (SELECT GROUP_CONCAT(DISTINCT d.reason SEPARATOR '; ') FROM sales_credit_note_details d WHERE d.credit_note_id = cn.id) AS reasons
    FROM sales_credit_notes cn
    JOIN sales_invoices i ON i.id = cn.invoice_id
    JOIN customers c ON c.id = cn.customer_id
    JOIN users u ON u.id = cn.created_by
    LEFT JOIN users cu ON cu.id = cn.cancelled_by`;

const shapeHead = (r) => {
  const o = { ...r, cn_date: day(r.cn_date), invoice_date: day(r.invoice_date), packets: Number(r.packets) };
  MONEY.forEach((k) => { o[k] = Number(r[k]); });
  o.money_effect = S.CN_MONEY.includes(r.resolution); // lowers what the customer owes and the net sales
  return o;
};

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'credit note id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE cn.id = ?`, [id]);
  if (!rows.length) throw new AppError('Sales return not found', 404);
  const [lines] = await db.query(
    `SELECT d.*, x.is_free, p.product_code, p.product_name, ${S.HSN_SQL} AS hsn_code, r.sku_code, r.packing_size_label, r.weight_grams
       FROM sales_credit_note_details d JOIN sales_invoice_details x ON x.id = d.invoice_detail_id
       JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE d.credit_note_id = ? ORDER BY d.id`, [id]);
  const [picks] = lines.length ? await db.query(
    `SELECT k.credit_note_detail_id, k.quantity, k.unit_cost, k.kind, ${codeSql('k.batch_id', 'kd.packing_rate_id')} AS batch_no
       FROM sales_credit_note_picks k JOIN sales_credit_note_details kd ON kd.id = k.credit_note_detail_id LEFT JOIN batch_master b ON b.id = k.batch_id
      WHERE k.credit_note_detail_id IN (?) ORDER BY k.id`, [lines.map((l) => l.id)]) : [[]];
  const num = ['rate', 'disc_percent', 'gst_percent', 'taxable_amount', 'gst_amount', 'line_total', 'unit_cost', 'cost_value', 'weight_grams'];
  const head = shapeHead(rows[0]);
  const shaped = lines.map((l) => {
    const o = { ...l, ...S.bagFields(l), is_free: Number(l.is_free) === 1 };
    num.forEach((k) => { o[k] = Number(l[k]); });
    const mine = picks.filter((p) => p.credit_note_detail_id === l.id);
    o.restocked = mine.filter((p) => p.kind === 'RESTOCK').map((p) => ({ batch_no: p.batch_no || 'Opening stock', quantity: p.quantity, unit_cost: Number(p.unit_cost) }));
    o.replaced = mine.filter((p) => p.kind === 'REPLACE').map((p) => ({ batch_no: p.batch_no || 'Opening stock', quantity: p.quantity, unit_cost: Number(p.unit_cost) }));
    return o;
  });
  const replacedCost = S.r2(picks.filter((p) => p.kind === 'REPLACE').reduce((a, p) => a + p.quantity * Number(p.unit_cost), 0));
  head.customer_state_code = S.stateCode(head.customer_gstin, head.customer_state);
  return { ...head, lines: shaped, hsn_summary: S.hsnSummary(shaped, head.tax_type), restocked_packets: shaped.reduce((a, l) => a + l.restocked.reduce((x, p) => x + p.quantity, 0), 0),
    replaced_packets: shaped.reduce((a, l) => a + l.replaced.reduce((x, p) => x + p.quantity, 0), 0), replacement_cost: replacedCost };
}

async function list(q = {}) {
  const { page, limit, offset } = v.paging(q);
  const w = []; const a = [];
  const s = v.clean(q.search);
  if (s) { const like = `%${s}%`; w.push('(cn.credit_note_no LIKE ? OR i.invoice_no LIKE ? OR c.customer_name LIKE ?)'); a.push(like, like, like); }
  if (q.customer_id) { w.push('cn.customer_id = ?'); a.push(v.toId(q.customer_id, 'customer')); }
  if (q.invoice_id) { w.push('cn.invoice_id = ?'); a.push(v.toId(q.invoice_id, 'invoice')); }
  if (v.clean(q.resolution)) { w.push('cn.resolution = ?'); a.push(S.enumOf(q.resolution, RESOLUTIONS, 'Resolution')); }
  if (v.clean(q.status)) { w.push('cn.status = ?'); a.push(S.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status')); }
  if (v.clean(q.settlement_status)) { w.push("cn.settlement_status = ? AND cn.status = 'POSTED'"); a.push(S.enumOf(q.settlement_status, ['PENDING', 'COMPLETED'], 'Settlement')); }
  if (q.from) { w.push('cn.cn_date >= ?'); a.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (q.to) { w.push('cn.cn_date <= ?'); a.push(v.date(q.to, 'To', { allowFuture: true })); }
  const where = w.length ? `WHERE ${w.join(' AND ')}` : '';
  const from = 'FROM sales_credit_notes cn JOIN sales_invoices i ON i.id = cn.invoice_id JOIN customers c ON c.id = cn.customer_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${where}`, a);
  const [rows] = await pool.query(`${HEAD_SELECT} ${where} ORDER BY cn.cn_date DESC, cn.id DESC LIMIT ? OFFSET ?`, [...a, limit, offset]);
  const [[sum]] = await pool.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(cn.status = 'POSTED' AND cn.settlement_status = 'PENDING'), 0) AS pending,
            COALESCE(SUM(cn.status = 'POSTED' AND cn.settlement_status = 'COMPLETED'), 0) AS settled,
            COALESCE(SUM(cn.status = 'CANCELLED'), 0) AS cancelled,
            COALESCE(SUM(IF(cn.status = 'POSTED' AND cn.resolution IN ${S.CN_MONEY_SQL}, cn.total_amount, 0)), 0) AS credited,
            COALESCE(SUM(IF(cn.status = 'POSTED', (SELECT SUM(d.quantity + d.free_qty) FROM sales_credit_note_details d WHERE d.credit_note_id = cn.id), 0)), 0) AS packets
       ${from} ${where}`, a);
  return { items: rows.map(shapeHead), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: { count: Number(sum.n), PENDING: Number(sum.pending), COMPLETED: Number(sum.settled), CANCELLED: Number(sum.cancelled),
      credited: S.r2(sum.credited), packets: Number(sum.packets) } };
}

/* ---------- write ---------- */
function cleanInput(b) {
  const d = {
    invoice_id: v.toId(b.invoice_id, 'invoice'),
    cn_date: v.date(b.cn_date || b.return_date, 'Return date'),
    resolution: S.enumOf(b.resolution, RESOLUTIONS, 'Resolution'),
    settle_now: b.settle_now === true || b.settle_now === 'true',
    remarks: v.optStr(b.remarks, 'Remarks', 255),
  };
  d.lines = S.cleanLines(b.lines || b.items, 'returned item').map((l, i) => {
    if (!l) throw new AppError(`Line ${i + 1} is empty`);
    const label = `Line ${i + 1}`;
    const qty = v.intRange(l.quantity ?? l.qty, `${label}: packets returned`, 0, 10000000, 0);
    const free = v.intRange(l.free_qty, `${label}: free packets returned`, 0, 10000000, 0);
    return {
      invoice_detail_id: v.toId(l.invoice_detail_id, `${label}: invoice item`), qty, free, all: qty + free,
      condition: S.enumOf(l.condition ?? l.item_condition, CONDITIONS, `${label}: condition`, 'RESALEABLE'),
      reason: qty + free > 0 ? v.reqStr(l.reason, `${label}: reason`, 150) : null,
    };
  }).filter((l) => l.all > 0);
  if (!d.lines.length) throw new AppError('Enter the packets returned for at least one item');
  return d;
}

// RESTOCK picks of one invoice line still "out" (sold picks minus what earlier returns put back), newest pick first
async function restockable(conn, invoiceDetailId) {
  const [picks] = await conn.query('SELECT id, fg_stock_id, batch_id, quantity, unit_cost FROM sales_invoice_picks WHERE invoice_detail_id = ? ORDER BY id DESC', [invoiceDetailId]);
  const [back] = await conn.query(
    `SELECT k.fg_stock_id, SUM(k.quantity) AS q FROM sales_credit_note_picks k
       JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE d.invoice_detail_id = ? AND k.kind = 'RESTOCK' AND cn.status = 'POSTED' GROUP BY k.fg_stock_id`, [invoiceDetailId]);
  const used = new Map(back.map((r) => [r.fg_stock_id, Number(r.q)]));
  // earlier returns used the newest picks first, so take what they used off the newest picks of that lot
  return picks.map((p) => {
    const u = Math.min(used.get(p.fg_stock_id) || 0, p.quantity);
    used.set(p.fg_stock_id, (used.get(p.fg_stock_id) || 0) - u);
    return { ...p, left: p.quantity - u, unit_cost: Number(p.unit_cost) };
  }).filter((p) => p.left > 0);
}

async function create(body, userId, ip) {
  const d = cleanInput(body);
  return withTransaction(async (conn) => {
    const [[inv]] = await conn.query('SELECT * FROM sales_invoices WHERE id = ? FOR UPDATE', [d.invoice_id]);
    if (!inv) throw new AppError('Invoice not found', 404);
    if (inv.status !== 'POSTED') throw new AppError(`Invoice ${inv.invoice_no} is cancelled. Nothing can be returned against it`);
    if (d.cn_date < day(inv.invoice_date)) throw new AppError('Return date cannot be before the invoice date');

    const lines = await invoiceLines(conn, inv.id);
    const byId = new Map(lines.map((l) => [l.invoice_detail_id, l]));
    const asked = new Map();
    d.lines.forEach((x) => {
      const l = byId.get(x.invoice_detail_id);
      if (!l) throw new AppError(`Item ${x.invoice_detail_id} is not on invoice ${inv.invoice_no}`);
      const t0 = asked.get(l.invoice_detail_id) || { qty: 0, free: 0 };
      asked.set(l.invoice_detail_id, { qty: t0.qty + x.qty, free: t0.free + x.free });
    });
    for (const [lid, { qty, free }] of asked) {
      const l = byId.get(lid);
      if (qty > l.can_return) throw new AppError(`${l.product_name} ${l.packing_size_label}: only ${l.can_return} packet(s) can be returned (sold ${l.sold}, already returned ${l.returned}), but ${qty} entered`);
      if (free > l.can_return_free) throw new AppError(`${l.product_name} ${l.packing_size_label}: only ${l.can_return_free} free packet(s) can be returned (given ${l.free_qty}, already returned ${l.returned_free}), but ${free} entered`);
    }

    const no = await nextNumber(conn, 'CREDIT_NOTE');
    const settledAtOnce = d.resolution === 'CREDIT';
    const [hd] = await conn.query(
      `INSERT INTO sales_credit_notes (credit_note_no, cn_date, invoice_id, customer_id, tax_type, resolution, settlement_status, settled_at, remarks, status, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,'POSTED',?)`,
      [no, d.cn_date, inv.id, inv.customer_id, inv.tax_type, d.resolution, settledAtOnce ? 'COMPLETED' : 'PENDING', settledAtOnce ? new Date() : null, d.remarks, userId]);
    const cnId = hd.insertId;

    const priced = [];
    let costTotal = 0;
    for (const x of d.lines) {
      const l = byId.get(x.invoice_detail_id);
      const freeValue = S.freeValuePart(l, x.free, l.can_return_free, l.free_value_left);
      l.can_return_free -= x.free; l.free_value_left = S.r2(l.free_value_left - freeValue);   // the same item can be on two lines (good / damaged)
      const pr = S.pricePart(l, x.qty, freeValue);
      let restock = [];
      if (x.condition === 'RESALEABLE') {
        let left = x.all;
        for (const p of await restockable(conn, l.invoice_detail_id)) {
          if (left <= 0) break;
          const take = Math.min(left, p.left);
          restock.push({ fg_stock_id: p.fg_stock_id, batch_id: p.batch_id, quantity: take, unit_cost: p.unit_cost });
          left -= take;
        }
        if (left > 0) throw new AppError(`${l.product_name} ${l.packing_size_label}: the sold lots could not be found to put ${left} packet(s) back`);
        restock = restock.filter((p) => p.quantity > 0);
      }
      const costValue = S.r2(restock.reduce((a, p) => a + p.quantity * p.unit_cost, 0));
      costTotal += costValue;
      const [dl] = await conn.query(
        `INSERT INTO sales_credit_note_details (credit_note_id, invoice_detail_id, product_id, packing_rate_id, quantity, rate, disc_percent, gst_percent,
           taxable_amount, gst_amount, line_total, item_condition, reason, unit_cost, cost_value, free_qty, free_value, pcs_per_bag, bag_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [cnId, l.invoice_detail_id, l.product_id, l.packing_rate_id, x.qty, l.rate, l.disc_percent, l.gst_percent,
          pr.taxable, pr.gst, pr.total, x.condition, x.reason, l.unit_cost, costValue, x.free, freeValue, l.pcs_per_bag, l.bag_rate]);
      if (restock.length) {
        await fg.restock(conn, restock, { txnDate: d.cn_date, reference: no, invoiceId: inv.id, creditNoteId: cnId, userId, remarks: `Sales return ${no} (${inv.invoice_no})` });
        for (const p of restock) {
          await conn.query('INSERT INTO sales_credit_note_picks (credit_note_detail_id, fg_stock_id, batch_id, quantity, unit_cost, kind) VALUES (?,?,?,?,?,\'RESTOCK\')',
            [dl.insertId, p.fg_stock_id, p.batch_id, p.quantity, p.unit_cost]);
        }
      }
      // packets already dispatched are returned first; the rest never left, so take them off "to send"
      const [[dp]] = await conn.query(
        `SELECT (SELECT COALESCE(SUM(dd.quantity), 0) FROM sales_dispatch_details dd JOIN sales_dispatches s ON s.id = dd.dispatch_id
                  WHERE dd.invoice_detail_id = ? AND s.status <> 'CANCELLED') AS sent,
                (SELECT COALESCE(SUM(d.quantity + d.free_qty - d.undispatched_qty), 0) FROM sales_credit_note_details d JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
                  WHERE d.invoice_detail_id = ? AND cn.status = 'POSTED' AND d.id <> ?) AS back`, [l.invoice_detail_id, l.invoice_detail_id, dl.insertId]);
      const fromSent = Math.min(x.all, Math.max(Number(dp.sent) - Number(dp.back), 0));
      if (x.all > fromSent) await conn.query('UPDATE sales_credit_note_details SET undispatched_qty = ? WHERE id = ?', [x.all - fromSent, dl.insertId]);
      priced.push(pr);
    }
    const t = S.invoiceTotals(priced, inv.tax_type);
    // rupee round-off: all money credit notes of an invoice together can never exceed it, and a full return equals it
    if (S.CN_MONEY.includes(d.resolution)) {
      const left = await creditable(conn, inv.id, inv.total_amount, cnId);
      const [[q]] = await conn.query(
        `SELECT (SELECT SUM(quantity + free_qty) FROM sales_invoice_details WHERE invoice_id = ?) AS sold,
                (SELECT COALESCE(SUM(x.quantity + x.free_qty), 0) FROM sales_credit_note_details x JOIN sales_credit_notes cn ON cn.id = x.credit_note_id
                  WHERE cn.invoice_id = ? AND cn.status = 'POSTED' AND cn.resolution IN ${S.CN_MONEY_SQL}) AS back`, [inv.id, inv.id]);
      const total = Number(q.back) >= Number(q.sold) ? left : Math.min(t.total_amount, left);
      t.round_off = S.r2(t.round_off + total - t.total_amount);
      t.total_amount = total;
    }
    await conn.query(
      'UPDATE sales_credit_notes SET sub_total=?, cgst_amount=?, sgst_amount=?, igst_amount=?, gst_total=?, round_off=?, total_amount=?, cost_value=? WHERE id=?',
      [t.sub_total, t.cgst, t.sgst, t.igst, t.gst_total, t.round_off, t.total_amount, S.r2(costTotal), cnId]);
    if (d.resolution === 'REFUND') {
      const room = await refundRoom(conn, inv.id, cnId);
      if (t.total_amount > room.refundable + 0.004) {
        throw new AppError(`Refund of ${t.total_amount.toFixed(2)} is more than the money received on invoice ${inv.invoice_no} that is not refunded yet (${room.refundable.toFixed(2)}). Use Credit (it is taken off what the customer owes) instead`, 409);
      }
    }
    if (d.settle_now && !settledAtOnce) await settleIn(conn, cnId, userId);
    await audit({ userId, action: 'CREATE', table: 'sales_credit_notes', recordId: cnId,
      newValues: { credit_note_no: no, invoice_id: inv.id, resolution: d.resolution, total: t.total_amount, lines: d.lines }, ip }, conn);
    return getById(cnId, conn);
  });
}

// Settle inside a transaction: REPLACEMENT sends new packets (oldest stock first); REFUND = the money was paid back
async function settleIn(conn, id, userId) {
  const [[cn]] = await conn.query('SELECT * FROM sales_credit_notes WHERE id = ? FOR UPDATE', [id]);
  if (!cn) throw new AppError('Sales return not found', 404);
  if (cn.status !== 'POSTED') throw new AppError(`${cn.credit_note_no} is cancelled`);
  if (cn.settlement_status === 'COMPLETED') throw new AppError(`${cn.credit_note_no} is already settled`);
  if (cn.resolution === 'REPLACEMENT') {
    const [lines] = await conn.query(
      `SELECT d.id, d.packing_rate_id, d.quantity + d.free_qty AS quantity, p.product_name, r.packing_size_label FROM sales_credit_note_details d
         JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
        WHERE d.credit_note_id = ? ORDER BY d.packing_rate_id, d.id`, [id]);
    for (const l of lines) {
      const picks = await fg.pick(conn, { rateId: l.packing_rate_id, qty: l.quantity, label: `${l.product_name} ${l.packing_size_label}`, txnDate: v.date(null),
        reference: cn.credit_note_no, invoiceId: cn.invoice_id, creditNoteId: id, userId, remarks: `Replacement for ${cn.credit_note_no}`, what: 'replacement' });
      for (const p of picks) {
        await conn.query('INSERT INTO sales_credit_note_picks (credit_note_detail_id, fg_stock_id, batch_id, quantity, unit_cost, kind) VALUES (?,?,?,?,?,\'REPLACE\')',
          [l.id, p.fg_stock_id, p.batch_id, p.quantity, p.unit_cost]);
      }
    }
  }
  await conn.query("UPDATE sales_credit_notes SET settlement_status = 'COMPLETED', settled_at = NOW() WHERE id = ?", [id]);
  return cn;
}

async function settle(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'credit note id');
  const remarks = v.optStr(body && body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const cn = await settleIn(conn, id, userId);
    await audit({ userId, action: 'STATUS_CHANGE', table: 'sales_credit_notes', recordId: id,
      oldValues: { settlement_status: 'PENDING' }, newValues: { settlement_status: 'COMPLETED', resolution: cn.resolution, remarks }, ip }, conn);
    return getById(id, conn);
  });
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'credit note id');
  const reason = v.reqStr(body && body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[cn]] = await conn.query('SELECT * FROM sales_credit_notes WHERE id = ? FOR UPDATE', [id]);
    if (!cn) throw new AppError('Sales return not found', 404);
    if (cn.status !== 'POSTED') throw new AppError(`${cn.credit_note_no} is already cancelled`);
    if (cn.resolution === 'REPLACEMENT' && cn.settlement_status === 'COMPLETED') {
      throw new AppError(`The replacement packets of ${cn.credit_note_no} were already sent. A settled replacement cannot be cancelled`, 409);
    }
    if (cn.resolution === 'REFUND' && cn.settlement_status === 'COMPLETED') {
      throw new AppError(`The money of ${cn.credit_note_no} was already refunded. A paid refund cannot be cancelled`, 409);
    }
    const [restock] = await conn.query(
      `SELECT k.fg_stock_id, k.quantity, b.batch_no, CONCAT(p.product_name, ' ', r.packing_size_label) AS label
         FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id
         JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
         LEFT JOIN batch_master b ON b.id = k.batch_id
        WHERE d.credit_note_id = ? AND k.kind = 'RESTOCK' ORDER BY k.fg_stock_id`, [id]);
    await fg.unRestock(conn, restock, { txnDate: v.date(null), reference: cn.credit_note_no, invoiceId: cn.invoice_id, creditNoteId: id, userId,
      remarks: `Return cancelled: ${reason}` });
    await conn.query("UPDATE sales_credit_notes SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CANCEL', table: 'sales_credit_notes', recordId: id, oldValues: { status: 'POSTED' }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// credit notes of one invoice (invoice detail screen)
async function forInvoice(invoiceId, db = pool) {
  const [rows] = await db.query(`${HEAD_SELECT} WHERE cn.invoice_id = ? ORDER BY cn.id`, [invoiceId]);
  return rows.map(shapeHead);
}

module.exports = { RESOLUTIONS, CONDITIONS, REASONS, returnableInvoices, returnedByDetail, list, getById, create, settle, cancel, forInvoice };
