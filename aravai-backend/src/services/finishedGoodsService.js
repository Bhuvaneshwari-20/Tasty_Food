// Finished goods stock (packets per pack size). Packing adds to it (packingService); an Invoice takes it out (oldest batch first).
// Opening stock (packets already in the godown before this system) can be entered by hand with its cost per packet.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const cost = require('./costService');
// stock rows that may be sold: opening stock (no batch) or a batch whose finished-product QC is approved
const QC_FG = `(fg.batch_id IS NULL OR EXISTS (SELECT 1 FROM batch_master qb WHERE qb.id = fg.batch_id
                 AND qb.fp_qc_status IN ('APPROVED','PARTIAL','LEGACY_APPROVED')))`;
// packets available per pack size: Map(packing_rate_id -> qty)
async function availableByRate(db, rateIds) {
  const out = new Map();
  const ids = [...new Set(rateIds.filter(Boolean))];
  if (!ids.length) return out;
  const [rows] = await db.query(
    `SELECT fg.packing_rate_id, SUM(fg.available_qty) AS q FROM finished_goods_stock fg
      WHERE fg.packing_rate_id IN (?) AND ${QC_FG} GROUP BY fg.packing_rate_id`, [ids]);
  return out;
}

// pending quantity of accepted orders per pack size (what customers are still waiting for): Map(rate -> qty)
async function demandByRate(db, rateIds, excludeOrderId = 0) {
  const out = new Map();
  const ids = [...new Set(rateIds.filter(Boolean))];
  if (!ids.length) return out;
  const [rows] = await db.query(
    `SELECT d.packing_rate_id, SUM(GREATEST(d.quantity - COALESCE(x.q, 0), 0)) AS pending
       FROM sales_order_details d JOIN sales_orders o ON o.id = d.order_id
       LEFT JOIN (SELECT id2.order_detail_id, SUM(id2.quantity) AS q FROM sales_invoice_details id2
                    JOIN sales_invoices i ON i.id = id2.invoice_id AND i.status = 'POSTED' GROUP BY id2.order_detail_id) x ON x.order_detail_id = d.id
      WHERE d.packing_rate_id IN (?) AND o.status IN (?) AND o.id <> ? GROUP BY d.packing_rate_id`, [ids, S.ORDER_OPEN, excludeOrderId]);
  rows.forEach((r) => out.set(r.packing_rate_id, Number(r.pending)));
  return out;
}

/* ---------- stock screen ---------- */
async function list(q = {}) {
  const search = v.clean(q.search);
  const args = [];
  let w = 'WHERE r.is_active = 1';
  if (search) { w += ' AND (p.product_name LIKE ? OR r.sku_code LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [skus] = await pool.query(
    `SELECT r.id AS packing_rate_id, r.sku_code, r.packing_size_label, r.weight_grams, r.mrp, p.id AS product_id, p.product_name, p.product_code,
            COALESCE(SUM(fg.available_qty), 0) AS available, COALESCE(SUM(fg.stock_inward), 0) AS produced, COALESCE(SUM(fg.stock_outward), 0) AS sold
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
            LEFT JOIN finished_goods_stock fg ON fg.packing_rate_id = r.id AND ${QC_FG}
       ${w} GROUP BY r.id ORDER BY p.product_name, r.weight_grams`, args);
  const [rows] = await pool.query(
    `SELECT ${cost.FG_COST_SELECT}, fg.available_qty, fg.stock_inward, fg.remarks, b.batch_no, b.production_date, b.status AS batch_status,
            DATE_FORMAT(fg.updated_at, '%Y-%m-%d') AS updated_on
       FROM finished_goods_stock fg JOIN product_packing_rates pr ON pr.id = fg.packing_rate_id LEFT JOIN batch_master b ON b.id = fg.batch_id
       WHERE fg.available_qty > 0 AND ${QC_FG} ORDER BY (fg.batch_id IS NOT NULL), b.production_date, fg.id`);
  const unit = await cost.fgUnitCosts(pool, rows);
  const demand = await demandByRate(pool, skus.map((s) => s.packing_rate_id));
  const items = skus.map((s) => {
    const lots = rows.filter((r) => r.packing_rate_id === s.packing_rate_id).map((r) => ({
      fg_stock_id: r.id, batch_id: r.batch_id, batch_no: r.batch_no || 'Opening stock', production_date: r.production_date ? String(r.production_date).slice(0, 10) : r.updated_on,
      available: Number(r.available_qty), unit_cost: unit.get(r.id) || 0, remarks: r.remarks,
    }));
    const value = S.r2(lots.reduce((a, l) => a + l.available * l.unit_cost, 0));
    const available = Number(s.available);
    const need = demand.get(s.packing_rate_id) || 0;
    return { ...s, weight_grams: Number(s.weight_grams), mrp: Number(s.mrp), available, produced: Number(s.produced), sold: Number(s.sold),
      available_kg: S.r3(available * S.packKg(s.weight_grams)), stock_value: value, order_demand: need, shortage: Math.max(need - available, 0), lots };
  });
  return {
    items,
    totals: {
      packets: items.reduce((a, i) => a + i.available, 0), value: S.r2(items.reduce((a, i) => a + i.stock_value, 0)),
      short_skus: items.filter((i) => i.shortage > 0).length,
    },
  };
}

// what a stock movement was for (stock card "Purpose" column)
function purposeOf(t) {
  if (t.txn_type === 'ADJUSTMENT') return t.reference_no === 'OPENING' ? 'Opening stock' : 'Stock adjustment';
  if (t.packing_id) return 'Production (packing)';
  if (t.credit_note_id) {
    if (t.txn_type === 'INWARD') return 'Sales return';
    return /^Replacement/i.test(t.remarks || '') ? 'Replacement sent' : 'Return cancelled';
  }
  if (t.invoice_id) return t.txn_type === 'OUTWARD' ? 'Sales invoice' : 'Invoice cancelled';
  return t.txn_type === 'INWARD' ? 'Received' : 'Issued';
}

/**
 * Stock card of one pack size: every movement with a running balance (oldest first).
 *   #, date, purpose + reference, issue, received, balance.  ?from / ?to only hide rows: the balance always counts from the first movement.
 */
async function ledger(rateIdRaw, q = {}) {
  const rateId = v.toId(rateIdRaw, 'pack size');
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 100, 1), 500);
  const offset = (page - 1) * limit;
  const from = v.clean(q.from) ? v.date(q.from, 'From', { allowFuture: true }) : null;
  const to = v.clean(q.to) ? v.date(q.to, 'To', { allowFuture: true }) : null;
  const [[sku]] = await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, p.product_name FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?`, [rateId]);
  if (!sku) throw new AppError('Pack size not found', 404);
  const SIGNED = "CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END";
  const card = `
    SELECT t.id, t.txn_date, t.txn_type, t.quantity, t.reference_no, t.remarks, t.invoice_id, t.credit_note_id, t.packing_id,
           b.batch_no, u.full_name AS entered_by_name,
           CASE WHEN t.txn_type = 'OUTWARD' THEN t.quantity WHEN t.quantity < 0 THEN -t.quantity ELSE 0 END AS issue_qty,
           CASE WHEN t.txn_type = 'OUTWARD' THEN 0 WHEN t.quantity > 0 THEN t.quantity ELSE 0 END AS received_qty,
           SUM(${SIGNED}) OVER (ORDER BY t.txn_date, t.id) AS balance,
           ROW_NUMBER() OVER (ORDER BY t.txn_date, t.id) AS sl
      FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      LEFT JOIN batch_master b ON b.id = fg.batch_id LEFT JOIN users u ON u.id = t.entered_by
     WHERE fg.packing_rate_id = ?`;
  const w = 'WHERE (? IS NULL OR x.txn_date >= ?) AND (? IS NULL OR x.txn_date <= ?)';
  const wArgs = [from, from, to, to];
  const [[cnt]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(x.issue_qty), 0) AS issued, COALESCE(SUM(x.received_qty), 0) AS received FROM (${card}) x ${w}`, [rateId, ...wArgs]);
  const [rows] = await pool.query(`SELECT x.* FROM (${card}) x ${w} ORDER BY x.sl LIMIT ? OFFSET ?`, [rateId, ...wArgs, limit, offset]);
  const [[ob]] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END), 0) AS opening
       FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      WHERE fg.packing_rate_id = ? AND (? IS NOT NULL AND t.txn_date < ?)`, [rateId, from, from]);
  const [[cb]] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END), 0) AS closing
       FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      WHERE fg.packing_rate_id = ? AND (? IS NULL OR t.txn_date <= ?)`, [rateId, to, to]);
  const total = Number(cnt.total);
  return {
    sku: { ...sku, weight_grams: Number(sku.weight_grams) }, from, to,
    opening: Number(ob.opening), received: Number(cnt.received), issued: Number(cnt.issued), closing: Number(cb.closing),
    items: rows.map((r) => ({ ...r, txn_date: String(r.txn_date).slice(0, 10), sl: Number(r.sl), issue_qty: Number(r.issue_qty), received_qty: Number(r.received_qty),
      balance: Number(r.balance), purpose: purposeOf(r) })),
    page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Take `qty` packets of one pack size out of stock, oldest first (opening stock, then batches by production date).
 * Inside the invoice transaction. Returns [{ fg_stock_id, batch_id, quantity, unit_cost }].
 */
async function pick(conn, { rateId, qty, label, txnDate, reference, invoiceId, userId, creditNoteId = null, remarks = 'Sales invoice', what = 'invoice' }) {
  const [rows] = await conn.query(
    `SELECT ${cost.FG_COST_SELECT}, fg.available_qty FROM finished_goods_stock fg
       JOIN product_packing_rates pr ON pr.id = fg.packing_rate_id LEFT JOIN batch_master b ON b.id = fg.batch_id
       WHERE fg.packing_rate_id = ? AND fg.available_qty > 0 AND ${QC_FG} ORDER BY (fg.batch_id IS NOT NULL), b.production_date, fg.id FOR UPDATE`, [rateId]);
  const have = rows.reduce((a, r) => a + Number(r.available_qty), 0);
  if (have < qty) throw new AppError(`Only ${have} packets of ${label} are in QC-approved finished goods stock (${what} needs ${qty}). Batches that are pending, on hold or rejected in QC cannot be sold. Make the rest through a production request first`);
  const unit = await cost.fgUnitCosts(conn, rows);
  const picks = [];
  let left = qty;
  for (const r of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(r.available_qty));
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = stock_outward + ?, available_qty = available_qty - ?, closing_stock = closing_stock - ? WHERE id = ?',
      [take, take, take, r.id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'OUTWARD',?,?,?,?,?,?)`, [r.id, txnDate, take, reference, invoiceId, creditNoteId, userId, String(remarks).slice(0, 255)]);
    picks.push({ fg_stock_id: r.id, batch_id: r.batch_id, quantity: take, unit_cost: unit.get(r.id) || 0 });
    left -= take;
  }
  return picks;
}

// Sales return: resaleable packets go back to the lots they were sold from. rows = [{ fg_stock_id, quantity }]
async function restock(conn, rows, { txnDate, reference, invoiceId, creditNoteId, userId, remarks }) {
  for (const p of rows) {
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = GREATEST(stock_outward - ?, 0), available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, creditNoteId, userId, String(remarks || 'Sales return').slice(0, 255)]);
  }
}

// Credit note cancelled: the packets put back by the return leave those lots again (only if they are still there)
async function unRestock(conn, rows, { txnDate, reference, invoiceId, creditNoteId, userId, remarks }) {
  for (const p of rows) {
    const [[fg]] = await conn.query('SELECT available_qty FROM finished_goods_stock WHERE id = ? FOR UPDATE', [p.fg_stock_id]);
    if (!fg || Number(fg.available_qty) < p.quantity) {
      throw new AppError(`${p.label || 'Returned packets'}: only ${fg ? fg.available_qty : 0} of the ${p.quantity} returned packets are still in stock (${p.batch_no || 'lot'}). The return cannot be cancelled`, 409);
    }
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = stock_outward + ?, available_qty = available_qty - ?, closing_stock = closing_stock - ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'OUTWARD',?,?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, creditNoteId, userId, String(remarks || 'Return cancelled').slice(0, 255)]);
  }
}

// Invoice cancelled: the packets go back to the same stock rows.
async function giveBack(conn, picks, { txnDate, reference, invoiceId, userId, reason }) {
  for (const p of picks) {
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = GREATEST(stock_outward - ?, 0), available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, userId, `Invoice cancelled: ${reason}`.slice(0, 255)]);
  }
}

/* ---------- opening stock (packets made before this system was used) ---------- */
async function addOpening(body, userId, ip) {
  const rateId = v.toId(body.packing_rate_id, 'pack size');
  const qty = v.intRange(body.quantity, 'Packets', 1, 100000000);
  if (qty === undefined) throw new AppError('Enter the number of packets');
  const unitCost = v.num(body.unit_cost, 'Cost per packet', { max: 1000000, decimals: 4 });
  const date = v.date(body.txn_date, 'Date');
  const remarks = v.optStr(body.remarks, 'Remarks', 255) || 'Opening stock';
  return withTransaction(async (conn) => {
    const [[rate]] = await conn.query('SELECT id, product_id, sku_code, is_active FROM product_packing_rates WHERE id = ?', [rateId]);
    if (!rate) throw new AppError('Pack size not found', 404);
    if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
    const [r] = await conn.query(
      `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock, unit_cost, remarks)
       VALUES (?,?,NULL,0,?,?,?,?,?)`, [rate.product_id, rateId, qty, qty, qty, unitCost, remarks]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, entered_by, remarks)
       VALUES (?,?,'ADJUSTMENT',?,'OPENING',?,?)`, [r.insertId, date, qty, userId, remarks]);
    await audit({ userId, action: 'CREATE', table: 'finished_goods_stock', recordId: r.insertId, newValues: { packing_rate_id: rateId, qty, unit_cost: unitCost, remarks }, ip }, conn);
    return { fg_stock_id: r.insertId, sku_code: rate.sku_code, quantity: qty };
  });
}

module.exports = { list, ledger, availableByRate, demandByRate, pick, giveBack, restock, unRestock, addOpening };
