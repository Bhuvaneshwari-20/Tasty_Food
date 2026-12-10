// Finished goods stock (packets per pack size). Packing adds to it (packingService); an Invoice takes it out (oldest batch first).
// Opening stock (packets already in the godown before this system) can be entered by hand with its cost per packet.
// Remaining masala (powder left after packing, in kg) is kept in remaining_masala and given to the canteen for an amount (remaining_masala_sales).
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
  rows.forEach((r) => out.set(r.packing_rate_id, Number(r.q)));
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

/* ---------- remaining masala (kg) with its canteen sales ---------- */
async function looseStock(search) {
  const args = [];
  let w = '';
  if (search) { w = 'WHERE (p.product_name LIKE ? OR b.batch_no LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [rows] = await pool.query(
    `SELECT lm.id, lm.batch_id, COALESCE(b.batch_no, 'Opening stock') AS batch_no, lm.product_id, p.product_name, lm.quantity_kg,
            DATE_FORMAT(lm.created_at, '%Y-%m-%d') AS received_on,
            COALESCE(s.sold_kg, 0) AS sold_kg, COALESCE(s.amount, 0) AS sold_amount, COALESCE(s.pending, 0) AS pending_amount
       FROM remaining_masala lm
       LEFT JOIN batch_master b ON b.id = lm.batch_id
       JOIN product_master p ON p.id = lm.product_id
       LEFT JOIN (SELECT loose_masala_id, SUM(quantity_kg) AS sold_kg, SUM(amount) AS amount,
                         SUM(CASE WHEN payment_status = 'PENDING' THEN amount ELSE 0 END) AS pending
                    FROM remaining_masala_sales GROUP BY loose_masala_id) s ON s.loose_masala_id = lm.id
       ${w} ORDER BY lm.id DESC`, args);
  let sales = [];
  if (rows.length) {
    [sales] = await pool.query(
      `SELECT id, loose_masala_id, DATE_FORMAT(sale_date, '%Y-%m-%d') AS sale_date, quantity_kg, rate_per_kg, amount, payment_status,
              DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, remarks
         FROM remaining_masala_sales WHERE loose_masala_id IN (?) ORDER BY id DESC`, [rows.map((r) => r.id)]);
  }
  const items = rows.map((r) => {
    const qty = Number(r.quantity_kg);
    const sold = Number(r.sold_kg);
    return {
      id: r.id, batch_id: r.batch_id, batch_no: r.batch_no, product_id: r.product_id, product_name: r.product_name, received_on: r.received_on,
      quantity_kg: qty, sold_kg: sold, balance_kg: Math.max(S.r3(qty - sold), 0),
      sold_amount: Number(r.sold_amount), pending_amount: Number(r.pending_amount),
      sales: sales.filter((x) => x.loose_masala_id === r.id).map((x) => ({
        ...x, quantity_kg: Number(x.quantity_kg), rate_per_kg: Number(x.rate_per_kg), amount: Number(x.amount),
      })),
    };
  });
  const [products] = await pool.query('SELECT id, product_name FROM product_master ORDER BY product_name');
  return {
    items,
    products: products.map((p) => ({ value: p.id, label: p.product_name })),
    totals: {
      balance_kg: S.r3(items.reduce((a, i) => a + i.balance_kg, 0)),
      sold_amount: S.r2(items.reduce((a, i) => a + i.sold_amount, 0)),
      pending_amount: S.r2(items.reduce((a, i) => a + i.pending_amount, 0)),
    },
  };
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
  const loose = await looseStock(search);
  return {
    items,
    totals: {
      packets: items.reduce((a, i) => a + i.available, 0), value: S.r2(items.reduce((a, i) => a + i.stock_value, 0)),
      short_skus: items.filter((i) => i.shortage > 0).length,
      loose_kg: loose.totals.balance_kg,
    },
    loose,
  };
}

// stock card of one remaining-masala batch: received, then every canteen handover, with running balance (kg)
async function looseLedger(idRaw) {
  const id = v.toId(idRaw, 'remaining masala');
  const [[lm]] = await pool.query(
    `SELECT lm.id, lm.batch_id, lm.quantity_kg, DATE_FORMAT(lm.created_at, '%Y-%m-%d') AS received_on, COALESCE(b.batch_no, 'Opening stock') AS batch_no, p.product_name
       FROM remaining_masala lm LEFT JOIN batch_master b ON b.id = lm.batch_id JOIN product_master p ON p.id = lm.product_id WHERE lm.id = ?`, [id]);
  if (!lm) throw new AppError('Remaining masala not found', 404);
  const [sales] = await pool.query(
    `SELECT s.id, DATE_FORMAT(s.sale_date, '%Y-%m-%d') AS txn_date, s.quantity_kg, s.rate_per_kg, s.amount, s.payment_status, s.remarks, u.full_name AS entered_by_name
       FROM remaining_masala_sales s LEFT JOIN users u ON u.id = s.created_by
      WHERE s.loose_masala_id = ? ORDER BY s.sale_date, s.id`, [id]);
  let bal = 0;
  const items = [{ key: 'in', type: 'IN', purpose: lm.batch_id ? 'Received after packing' : 'Opening stock', txn_date: lm.received_on, issue_qty: 0, received_qty: Number(lm.quantity_kg) }]
    .concat(sales.map((x) => ({
      key: `s${x.id}`, type: 'OUT', purpose: 'Given to canteen', txn_date: x.txn_date, issue_qty: Number(x.quantity_kg), received_qty: 0,
      rate_per_kg: Number(x.rate_per_kg), amount: Number(x.amount), payment_status: x.payment_status, remarks: x.remarks, entered_by_name: x.entered_by_name,
    })))
    .map((x, i) => { bal = S.r3(bal + x.received_qty - x.issue_qty); return { ...x, sl: i + 1, balance: bal }; });
  const received = S.r3(items.reduce((a, x) => a + x.received_qty, 0));
  const issued = S.r3(items.reduce((a, x) => a + x.issue_qty, 0));
  return { batch_no: lm.batch_no, product_name: lm.product_name, opening: 0, received, issued, closing: S.r3(received - issued), items };
}

/* ---------- opening stock of remaining masala (kg), before this system was used ---------- */
async function addLooseOpening(body, userId, ip) {
  const productId = v.toId(body.product_id, 'product');
  const qty = v.num(body.quantity_kg, 'Quantity (kg)', { max: 1000000, decimals: 3 });
  if (!(qty > 0)) throw new AppError('Enter the kg');
  const date = v.date(body.txn_date, 'Date');
  const remarks = v.optStr(body.remarks, 'Remarks', 255) || 'Opening stock';
  return withTransaction(async (conn) => {
    const [[p]] = await conn.query('SELECT id, product_name FROM product_master WHERE id = ?', [productId]);
    if (!p) throw new AppError('Product not found', 404);
    const [r] = await conn.query(
      'INSERT INTO remaining_masala (batch_id, product_id, quantity_kg, remarks, created_by, created_at) VALUES (NULL,?,?,?,?,?)',
      [productId, qty, remarks, userId, date]);
    const result = { id: r.insertId, product_name: p.product_name, quantity_kg: qty };
    await audit({ userId, action: 'CREATE', table: 'remaining_masala', recordId: r.insertId, newValues: { ...result, remarks }, ip }, conn);
    return result;
  });
}

/* ---------- give remaining masala to the canteen for an amount ---------- */
async function sellLoose(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'remaining masala');
  const qty = v.num(body.quantity_kg, 'Quantity (kg)', { max: 1000000, decimals: 3 });
  if (!(qty > 0)) throw new AppError('Enter the kg given');
  const rate = v.num(body.rate_per_kg, 'Rate per kg', { max: 1000000, decimals: 2 });
  if (!(rate > 0)) throw new AppError('Enter the rate per kg');
  const date = v.date(body.sale_date, 'Date');
  const paid = body.payment_status === 'PAID';
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [[lm]] = await conn.query(
      `SELECT lm.id, lm.quantity_kg, COALESCE(b.batch_no, 'Opening stock') AS batch_no,
              COALESCE((SELECT SUM(x.quantity_kg) FROM remaining_masala_sales x WHERE x.loose_masala_id = lm.id), 0) AS sold
         FROM remaining_masala lm LEFT JOIN batch_master b ON b.id = lm.batch_id WHERE lm.id = ? FOR UPDATE`, [id]);
    if (!lm) throw new AppError('Remaining masala not found', 404);
    const balance = S.r3(Number(lm.quantity_kg) - Number(lm.sold));
    if (qty > balance + 0.0005) throw new AppError(`Only ${balance} kg is left of batch ${lm.batch_no}`);
    const amount = S.r2(qty * rate);
    const [r] = await conn.query(
      `INSERT INTO remaining_masala_sales (loose_masala_id, sale_date, quantity_kg, rate_per_kg, amount, payment_status, paid_on, remarks, created_by)
       VALUES (?,?,?,?,?,?,?,?,?)`, [id, date, qty, rate, amount, paid ? 'PAID' : 'PENDING', paid ? date : null, remarks, userId]);
    const result = { id: r.insertId, batch_no: lm.batch_no, quantity_kg: qty, rate_per_kg: rate, amount, payment_status: paid ? 'PAID' : 'PENDING' };
    await audit({ userId, action: 'CREATE', table: 'remaining_masala_sales', recordId: r.insertId, newValues: result, ip }, conn);
    return result;
  });
}

// canteen paid a "pay later" sale
async function markLoosePaid(idRaw, userId, ip) {
  const id = v.toId(idRaw, 'sale');
  return withTransaction(async (conn) => {
    const [r] = await conn.query(
      "UPDATE remaining_masala_sales SET payment_status = 'PAID', paid_on = CURDATE() WHERE id = ? AND payment_status = 'PENDING'", [id]);
    if (!r.affectedRows) throw new AppError('This sale is already paid or does not exist', 409);
    await audit({ userId, action: 'UPDATE', table: 'remaining_masala_sales', recordId: id, newValues: { payment_status: 'PAID' }, ip }, conn);
    return { id, payment_status: 'PAID' };
  });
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

module.exports = { list, ledger, availableByRate, demandByRate, pick, giveBack, restock, unRestock, addOpening, addLooseOpening, sellLoose, markLoosePaid, looseLedger };