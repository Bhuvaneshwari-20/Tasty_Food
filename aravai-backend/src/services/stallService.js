// Stall Management: finished goods taken to a stall / exhibition, sold there, and the rest brought back.
//   create / issue  -> packets leave Finished Goods (finishedGoodsService.issueToStall, lots recorded in stall_stock_picks)
//   sales           -> money taken at the stall (stall_sales_entries). NOT a customer invoice: no GST, no customer credit, no stock movement
//   return          -> unsold packets go back to the exact lots they came from (finishedGoodsService.returnFromStall)
//   close / cancel  -> close needs issued = sold + returned AND the full sales amount received (approved); cancel puts everything back, only while nothing was sold or returned
// Stock arithmetic lives in finishedGoodsService; this file only decides how much, and keeps the stall's own books.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const { nextNumber } = require('../utils/numbering');
const fg = require('./finishedGoodsService');
const approvals = require('./paymentApprovalService');   // a payment counts as paid after approval 1, 2 and 3 (status POSTED)

const ACTIVE = ['OPEN', 'PARTIALLY_RETURNED'];            // stock can still move
const STATUSES = ['OPEN', 'PARTIALLY_RETURNED', 'CLOSED', 'CANCELLED'];
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const MAX_LINES = 100;
const MAX_QTY = 100000000;

// this system has one company today (company_id stays NULL); the null-safe compare keeps stalls apart as soon as users carry a company
const companyOf = (user) => (user && user.company_id ? Number(user.company_id) : null);

/* ---------- input helpers ---------- */
const qty = (x, label) => {
  const n = v.intRange(x, label, 1, MAX_QTY);
  if (n === undefined) throw new AppError(`Enter ${label}`);
  return n;
};
const price = (x, label = 'Selling price') => {
  const n = v.num(x, label, { max: 10000000, decimals: 2 });
  if (!(n > 0)) throw new AppError(`${label} must be greater than 0`);
  return n;
};
// discount in rupees on one sales entry (empty = 0)
const discountOf = (x, gross, label) => {
  const d = x === undefined || x === null || x === '' ? 0 : v.num(x, 'Discount', { max: 1000000000, decimals: 2 }) || 0;
  if (d > gross + 0.004) throw new AppError(`${label}: discount (${d}) cannot be more than the sales amount (${gross})`);
  return d;
};
const phone = (x) => {
  const s = v.optStr(x, 'Contact number', 15);
  if (s && !/^[0-9+\-\s]{7,15}$/.test(s)) throw new AppError('Contact number is not valid');
  return s;
};
const reqKey = (x) => {
  const s = v.optStr(x, 'Request key', 64);
  return s || null;
};
const lines = (body) => {
  const arr = Array.isArray(body && body.items) ? body.items : null;
  if (!arr || !arr.length) throw new AppError('Add at least one item');
  if (arr.length > MAX_LINES) throw new AppError(`At most ${MAX_LINES} items at a time`);
  return arr;
};

/* ---------- payments: money received for the stall's sales ---------- */
const PAY_MODES = ['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE', 'OTHER'];
// sales - paid, read inside the stall's transaction (the stall row is locked, so two payments cannot both pass)
async function moneyOf(conn, stallId) {
  const [[x]] = await conn.query(
    `SELECT (SELECT COALESCE(SUM(total_amount),0) FROM stall_sales_entries WHERE stall_id = ?) AS sales,
            (SELECT COALESCE(SUM(amount),0) FROM stall_payments WHERE stall_id = ? AND status = 'POSTED') AS paid,
            (SELECT COALESCE(SUM(amount),0) FROM stall_payments WHERE stall_id = ? AND status = 'PENDING') AS pending`, [stallId, stallId, stallId]);
  return { sales: r2(x.sales), paid: r2(x.paid), pending: r2(x.pending), balance: r2(Number(x.sales) - Number(x.paid)) };
}
// p = { payment_date, payment_mode, amount, reference_no, received_by, request_key, remarks }
async function insertPayment(conn, stall, p, userId) {
  const amount = price(p.amount, 'Amount received');
  const mode = String(p.payment_mode || 'CASH').toUpperCase();
  if (!PAY_MODES.includes(mode)) throw new AppError(`Payment mode must be one of ${PAY_MODES.join(', ')}`);
  const date = v.date(p.payment_date, 'Payment date');
  const ref = v.optStr(p.reference_no, 'Reference number', 60);
  const by = v.optStr(p.received_by, 'Received by', 100);
  const remarks = v.optStr(p.remarks, 'Remarks', 255);
  const key = reqKey(p.request_key);
  if (key) {
    const [[dup]] = await conn.query('SELECT id FROM stall_payments WHERE stall_id = ? AND request_key = ?', [stall.id, key]);
    if (dup) throw new AppError('This payment was already saved (duplicate request)', 409);
  }
  const m = await moneyOf(conn, stall.id);
  const left = r2(m.balance - m.pending);
  if (amount > left + 0.004) throw new AppError(`Amount received (${amount}) is more than the balance to be paid (${left}). Sales ${m.sales}, already paid ${m.paid}${m.pending ? `, waiting for approval ${m.pending}` : ''}`);
  const [[twin]] = await conn.query(
    `SELECT id FROM stall_payments WHERE stall_id = ? AND payment_date = ? AND payment_mode = ? AND amount = ? AND created_by = ? AND created_at >= DATE_SUB(NOW(), INTERVAL 5 SECOND) LIMIT 1`,
    [stall.id, date, mode, amount, userId]);
  if (twin) throw new AppError('The same payment was just saved. Not saved again', 409);
  const [r] = await conn.query(
    'INSERT INTO stall_payments (stall_id, payment_date, payment_mode, amount, reference_no, received_by, request_key, remarks, status, created_by) VALUES (?,?,?,?,?,?,?,?,\'PENDING\',?)',
    [stall.id, date, mode, amount, ref, by, key, remarks, userId]);
  return { id: r.insertId, payment_date: date, payment_mode: mode, amount, status: 'PENDING', sales_amount: m.sales, paid_amount: m.paid, pending_payment: r2(m.pending + amount), balance_amount: m.balance };
}

/* ---------- loading ---------- */
// lock the stall row: every stock operation on one stall runs one after the other
async function lockStall(conn, idRaw, user) {
  const id = v.toId(idRaw, 'stall');
  const [[s]] = await conn.query('SELECT * FROM stalls WHERE id = ? AND company_id <=> ? FOR UPDATE', [id, companyOf(user)]);
  if (!s) throw new AppError('Stall not found', 404);
  return s;
}
const mustBeActive = (s, what) => {
  if (!ACTIVE.includes(s.status)) throw new AppError(`Stall ${s.stall_no} is ${s.status.toLowerCase().replace('_', ' ')}. ${what} is not allowed`, 409);
};

// the item a line points to (by stall_item_id, or by pack size + optional batch), locked, and of THIS stall only
async function findItem(conn, stallId, line) {
  let rows;
  if (line.stall_item_id) {
    [rows] = await conn.query(
      `SELECT i.*, p.product_name, r.sku_code, r.packing_size_label FROM stall_items i
         JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id
        WHERE i.id = ? AND i.stall_id = ? FOR UPDATE`, [v.toId(line.stall_item_id, 'stall item'), stallId]);
  } else if (line.packing_rate_id) {
    const rateId = v.toId(line.packing_rate_id, 'pack size');
    const batchId = line.batch_id ? v.toId(line.batch_id, 'batch') : null;
    [rows] = await conn.query(
      `SELECT i.*, p.product_name, r.sku_code, r.packing_size_label FROM stall_items i
         JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id
        WHERE i.stall_id = ? AND i.rate_id = ? AND (? IS NULL OR i.batch_id = ?) ORDER BY i.id FOR UPDATE`, [stallId, rateId, batchId, batchId]);
    if (rows.length > 1) throw new AppError('This pack size was issued from more than one batch. Send stall_item_id');
  } else throw new AppError('Choose the item (stall_item_id or packing_rate_id)');
  if (!rows.length) throw new AppError('That item was not issued to this stall', 404);
  return rows[0];
}
const itemName = (i) => `${i.product_name} ${i.packing_size_label || ''}`.trim();
const pendingOf = (i) => Number(i.issued_qty) - Number(i.sold_qty) - Number(i.returned_qty);

// status follows the quantities and the money: all packets reconciled AND balance 0 (approved payments = sales) -> CLOSED,
// something returned -> PARTIALLY_RETURNED, else OPEN
async function refreshStatus(conn, stallId, userId) {
  const [[t]] = await conn.query(
    'SELECT COALESCE(SUM(issued_qty),0) AS issued, COALESCE(SUM(sold_qty),0) AS sold, COALESCE(SUM(returned_qty),0) AS returned FROM stall_items WHERE stall_id = ?', [stallId]);
  const issued = Number(t.issued), sold = Number(t.sold), returned = Number(t.returned);
  const pending = issued - sold - returned;
  const { balance } = await moneyOf(conn, stallId);
  let status = 'OPEN';
  if (issued > 0 && pending === 0 && balance <= 0.004) status = 'CLOSED';
  else if (returned > 0) status = 'PARTIALLY_RETURNED';
  if (status === 'CLOSED') {
    await conn.query("UPDATE stalls SET status = 'CLOSED', closed_by = ?, closed_at = NOW(), updated_by = ? WHERE id = ?", [userId, userId, stallId]);
    await conn.query("UPDATE stall_items SET status = 'CLOSED' WHERE stall_id = ?", [stallId]);
  } else {
    await conn.query('UPDATE stalls SET status = ?, closed_by = NULL, closed_at = NULL, updated_by = ? WHERE id = ?', [status, userId, stallId]);
    await conn.query("UPDATE stall_items SET status = 'OPEN' WHERE stall_id = ? AND status = 'CLOSED'", [stallId]);
  }
  return { status, issued, sold, returned, pending, balance };
}

/* ---------- issue stock (shared by create-with-items and POST /:id/issue) ---------- */
async function issueLines(conn, stall, body, userId, ip) {
  const issueDate = v.date(body.issue_date, 'Issue date');
  const key = reqKey(body.request_key);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (key) {
    const [[dup]] = await conn.query('SELECT id FROM stall_issues WHERE stall_id = ? AND request_key = ?', [stall.id, key]);
    if (dup) throw new AppError('This issue was already saved (duplicate request)', 409);
  }
  // clean the lines; the same pack size + batch twice is one line. Fixed order (by pack size) so two stalls never lock stock rows in opposite order.
  const merged = new Map();
  for (const l of lines(body)) {
    const rateId = v.toId(l.packing_rate_id, 'pack size');
    const batchId = l.batch_id ? v.toId(l.batch_id, 'batch') : null;
    const lotId = l.fg_stock_id ? v.toId(l.fg_stock_id, 'stock lot') : null;
    const k = `${rateId}:${batchId || 0}:${lotId || 0}`;
    const q = qty(l.quantity, 'Quantity');
    const sp = l.selling_price === undefined || l.selling_price === null || l.selling_price === '' ? null : price(l.selling_price);
    const prev = merged.get(k);
    if (prev) { prev.quantity += q; if (sp) prev.selling_price = sp; } else merged.set(k, { rateId, batchId, lotId, quantity: q, selling_price: sp });
  }
  const work = [...merged.values()].sort((a, b) => a.rateId - b.rateId || (a.batchId || 0) - (b.batchId || 0) || (a.lotId || 0) - (b.lotId || 0));
  const total = work.reduce((a, l) => a + l.quantity, 0);

  const [h] = await conn.query('INSERT INTO stall_issues (stall_id, issue_date, total_qty, request_key, remarks, created_by) VALUES (?,?,?,?,?,?)',
    [stall.id, issueDate, total, key, remarks, userId]);
  const done = [];
  for (const l of work) {
    const [[rate]] = await conn.query(
      `SELECT r.id, r.product_id, r.sku_code, r.packing_size_label, r.mrp, r.is_active, p.product_name
         FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?`, [l.rateId]);
    if (!rate) throw new AppError('Pack size not found', 404);
    if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
    const label = `${rate.product_name} ${rate.packing_size_label || ''}`.trim();
    if (l.batchId) {
      const [[b]] = await conn.query('SELECT id, product_id FROM batch_master WHERE id = ?', [l.batchId]);
      if (!b || Number(b.product_id) !== Number(rate.product_id)) throw new AppError(`That batch is not a batch of ${rate.product_name}`);
    }
    // stock out of Finished Goods (locks the lots, checks QC and availability, writes the OUTWARD ledger rows)
    const picks = await fg.issueToStall(conn, { rateId: l.rateId, qty: l.quantity, batchId: l.batchId, stockLotId: l.lotId, label, txnDate: issueDate, stallId: stall.id, stallNo: stall.stall_no, userId,
      remarks: `Issued to stall ${stall.stall_no}` });
    // the stall's own line for this pack size (+ batch)
    const [[ex]] = await conn.query('SELECT id, selling_price FROM stall_items WHERE stall_id = ? AND rate_id = ? AND batch_id <=> ? FOR UPDATE', [stall.id, l.rateId, l.batchId]);
    let itemId;
    if (ex) {
      itemId = ex.id;
      await conn.query('UPDATE stall_items SET issued_qty = issued_qty + ?, selling_price = ?, status = ? WHERE id = ?', [l.quantity, l.selling_price || ex.selling_price, 'OPEN', itemId]);
    } else {
      const [ins] = await conn.query('INSERT INTO stall_items (stall_id, product_id, rate_id, batch_id, issued_qty, selling_price) VALUES (?,?,?,?,?,?)',
        [stall.id, rate.product_id, l.rateId, l.batchId, l.quantity, l.selling_price || Number(rate.mrp) || 0]);
      itemId = ins.insertId;
    }
    for (const p of picks) {
      await conn.query('INSERT INTO stall_stock_picks (stall_item_id, issue_id, stock_lot_id, batch_id, issued_qty, unit_cost) VALUES (?,?,?,?,?,?)',
        [itemId, h.insertId, p.fg_stock_id, p.batch_id, p.quantity, p.unit_cost]);
    }
    done.push({ stall_item_id: itemId, packing_rate_id: l.rateId, product_name: rate.product_name, sku_code: rate.sku_code, quantity: l.quantity,
      lots: picks.map((p) => ({ stock_lot_id: p.fg_stock_id, batch_id: p.batch_id, quantity: p.quantity })) });
  }
  // a stall that had everything reconciled is CLOSED: more stock cannot be added to it (stall was locked as active before this call)
  const st = await refreshStatus(conn, stall.id, userId);
  const result = { issue_id: h.insertId, stall_id: stall.id, stall_no: stall.stall_no, issue_date: issueDate, total_qty: total, items: done, status: st.status };
  await audit({ userId, action: 'ISSUE', table: 'stalls', recordId: stall.id, newValues: result, ip }, conn);
  return result;
}

/* ---------- list ---------- */
const TOTALS = `COALESCE((SELECT SUM(i.issued_qty) FROM stall_items i WHERE i.stall_id = s.id), 0) AS issued_qty,
       COALESCE((SELECT SUM(i.sold_qty) FROM stall_items i WHERE i.stall_id = s.id), 0) AS sold_qty,
       COALESCE((SELECT SUM(i.returned_qty) FROM stall_items i WHERE i.stall_id = s.id), 0) AS returned_qty,
       COALESCE((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_id = s.id), 0) AS sales_amount,
       COALESCE((SELECT SUM(py.amount) FROM stall_payments py WHERE py.stall_id = s.id AND py.status = 'POSTED'), 0) AS paid_amount,
       COALESCE((SELECT SUM(py.amount) FROM stall_payments py WHERE py.stall_id = s.id AND py.status = 'PENDING'), 0) AS pending_payment`;

const withPending = (r) => {
  const issued = Number(r.issued_qty), sold = Number(r.sold_qty), returned = Number(r.returned_qty);
  return { ...r, issued_qty: issued, sold_qty: sold, returned_qty: returned, pending_qty: r.status === 'CANCELLED' ? 0 : issued - sold - returned, sales_amount: Number(r.sales_amount),
    paid_amount: Number(r.paid_amount), pending_payment: Number(r.pending_payment || 0), balance_amount: r2(Number(r.sales_amount) - Number(r.paid_amount)) };
};

async function list(q = {}, user) {
  const { page, limit, offset } = v.paging(q);
  const args = [companyOf(user)];
  let w = 'WHERE s.company_id <=> ?';
  const search = v.clean(q.search);
  if (search) {
    w += ' AND (s.stall_no LIKE ? OR s.company_name LIKE ? OR s.stall_name LIKE ? OR s.location LIKE ? OR s.responsible_person LIKE ?)';
    args.push(...Array(5).fill(`%${search}%`));
  }
  const status = v.clean(q.status);
  if (status) {
    if (status === 'ACTIVE') w += " AND s.status IN ('OPEN','PARTIALLY_RETURNED')";
    else {
      if (!STATUSES.includes(status)) throw new AppError(`Status must be one of ${STATUSES.join(', ')}`);
      w += ' AND s.status = ?'; args.push(status);
    }
  }
  if (v.clean(q.from)) { w += ' AND s.stall_date >= ?'; args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (v.clean(q.to)) { w += ' AND s.stall_date <= ?'; args.push(v.date(q.to, 'To', { allowFuture: true })); }
  // due=1: only stalls with packets left to sell, or money left to enter (payments waiting for approval are already entered)
  if (v.clean(q.due) === '1') {
    w += ` AND s.status <> 'CANCELLED' AND ((s.status <> 'CLOSED' AND EXISTS (SELECT 1 FROM stall_items i WHERE i.stall_id = s.id AND i.issued_qty > i.sold_qty + i.returned_qty))
            OR (SELECT COALESCE(SUM(e.total_amount), 0) FROM stall_sales_entries e WHERE e.stall_id = s.id)
             - (SELECT COALESCE(SUM(py.amount), 0) FROM stall_payments py WHERE py.stall_id = s.id AND py.status IN ('POSTED','PENDING')) > 0.004)`;
  }
  const [[c]] = await pool.query(`SELECT COUNT(*) AS n FROM stalls s ${w}`, args);
  const [rows] = await pool.query(
    `SELECT s.id, s.stall_no, s.company_name, s.stall_name, s.location, s.stall_date, s.responsible_person, s.contact_number, s.remarks, s.status, s.created_at,
            u.full_name AS created_by_name, ${TOTALS}
       FROM stalls s LEFT JOIN users u ON u.id = s.created_by ${w} ORDER BY s.stall_date DESC, s.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  return { items: rows.map(withPending), page, limit, total: Number(c.n), total_pages: Math.max(Math.ceil(Number(c.n) / limit), 1) };
}

/* ---------- stall return list (all returns of all stalls; opened from the Stall menu) ---------- */
// GET /stalls/returns/list?search&from&to&page&limit  -> one row per stall return (SRT-...) with what came back and the stall's money position
async function listReturns(q = {}, user) {
  const { page, limit, offset } = v.paging(q);
  const args = [companyOf(user)];
  let w = 'WHERE s.company_id <=> ?';
  const search = v.clean(q.search);
  if (search) { w += ' AND (t.return_no LIKE ? OR s.stall_no LIKE ? OR s.stall_name LIKE ? OR s.company_name LIKE ?)'; args.push(...Array(4).fill(`%${search}%`)); }
  if (v.clean(q.from)) { w += ' AND t.return_date >= ?'; args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (v.clean(q.to)) { w += ' AND t.return_date <= ?'; args.push(v.date(q.to, 'To', { allowFuture: true })); }
  const [[c]] = await pool.query(`SELECT COUNT(*) AS n FROM stall_returns t JOIN stalls s ON s.id = t.stall_id ${w}`, args);
  const [rows] = await pool.query(
    `SELECT t.id, t.return_no, t.return_date, t.total_return_qty, t.remarks, t.status, t.created_at, s.id AS stall_id, s.stall_no, s.company_name, s.stall_name, u.full_name AS created_by_name,
            COALESCE((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_id = s.id), 0) AS sales_amount,
            COALESCE((SELECT SUM(py.amount) FROM stall_payments py WHERE py.stall_id = s.id AND py.status = 'POSTED'), 0) AS paid_amount
       FROM stall_returns t JOIN stalls s ON s.id = t.stall_id LEFT JOIN users u ON u.id = t.created_by
       ${w} ORDER BY t.return_date DESC, t.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [lines] = rows.length ? await pool.query(
    `SELECT ri.return_id, p.product_name, r.packing_size_label, SUM(ri.return_qty) AS qty
       FROM stall_return_items ri JOIN product_master p ON p.id = ri.product_id JOIN product_packing_rates r ON r.id = ri.rate_id
      WHERE ri.return_id IN (?) GROUP BY ri.return_id, ri.product_id, ri.rate_id ORDER BY ri.return_id`, [rows.map((x) => x.id)]) : [[]];
  const items = rows.map((x) => ({
    ...x, total_return_qty: Number(x.total_return_qty), sales_amount: Number(x.sales_amount), paid_amount: Number(x.paid_amount),
    balance_amount: r2(Number(x.sales_amount) - Number(x.paid_amount)),
    products: lines.filter((l) => l.return_id === x.id).map((l) => ({ product_name: l.product_name, packing_size_label: l.packing_size_label, qty: Number(l.qty) })),
  }));
  return { items, page, limit, total: Number(c.n), total_pages: Math.max(Math.ceil(Number(c.n) / limit), 1) };
}

/* ---------- one stall with everything under it ---------- */
async function getById(idRaw, user) {
  const id = v.toId(idRaw, 'stall');
  const [[s]] = await pool.query(
    `SELECT s.*, cu.full_name AS created_by_name, ${TOTALS} FROM stalls s LEFT JOIN users cu ON cu.id = s.created_by WHERE s.id = ? AND s.company_id <=> ?`, [id, companyOf(user)]);
  if (!s) throw new AppError('Stall not found', 404);
  const [items] = await pool.query(
    `SELECT i.id, i.product_id, i.rate_id AS packing_rate_id, i.batch_id, ${codeSql('i.batch_id', 'i.rate_id')} AS batch_no, p.product_name, r.sku_code, r.packing_size_label,
            i.issued_qty, i.sold_qty, i.returned_qty, (i.issued_qty - i.sold_qty - i.returned_qty) AS pending_qty, i.selling_price, i.status,
            COALESCE((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_item_id = i.id), 0) AS sales_amount
       FROM stall_items i JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id LEFT JOIN batch_master b ON b.id = i.batch_id
      WHERE i.stall_id = ? ORDER BY i.id`, [id]);
  const [picks] = await pool.query(
    `SELECT k.id, k.stall_item_id, k.issue_id, k.stock_lot_id, k.batch_id, ${codeSql('k.batch_id', 'i.rate_id')} AS batch_no, k.issued_qty, k.returned_qty, k.unit_cost
       FROM stall_stock_picks k JOIN stall_items i ON i.id = k.stall_item_id LEFT JOIN batch_master b ON b.id = k.batch_id WHERE i.stall_id = ? ORDER BY k.id`, [id]);
  const [issues] = await pool.query(
    `SELECT x.id, x.issue_date, x.total_qty, x.remarks, x.created_at, u.full_name AS created_by_name FROM stall_issues x LEFT JOIN users u ON u.id = x.created_by
      WHERE x.stall_id = ? ORDER BY x.id`, [id]);
  const [sales] = await pool.query(
    `SELECT e.id, e.stall_item_id, e.sales_date, e.sold_qty, e.selling_price, e.discount_amount, e.total_amount, e.remarks, e.created_at, u.full_name AS created_by_name,
            p.product_name, r.sku_code, r.packing_size_label
       FROM stall_sales_entries e JOIN stall_items i ON i.id = e.stall_item_id JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id
       LEFT JOIN users u ON u.id = e.created_by WHERE e.stall_id = ? ORDER BY e.sales_date DESC, e.id DESC`, [id]);
  const [returns] = await pool.query(
    `SELECT t.id, t.return_no, t.return_date, t.total_return_qty, t.remarks, t.status, t.created_at, u.full_name AS created_by_name
       FROM stall_returns t LEFT JOIN users u ON u.id = t.created_by WHERE t.stall_id = ? ORDER BY t.id DESC`, [id]);
  const [retItems] = returns.length ? await pool.query(
    `SELECT ri.return_id, ri.stall_item_id, ri.product_id, ri.rate_id AS packing_rate_id, ri.batch_id, ${codeSql('ri.batch_id', 'ri.rate_id')} AS batch_no, ri.stock_lot_id, ri.return_qty, p.product_name, r.sku_code
       FROM stall_return_items ri JOIN product_master p ON p.id = ri.product_id JOIN product_packing_rates r ON r.id = ri.rate_id LEFT JOIN batch_master b ON b.id = ri.batch_id
      WHERE ri.return_id IN (?) ORDER BY ri.id`, [returns.map((x) => x.id)]) : [[]];
  const [payments] = await pool.query(
    `SELECT y.id, y.payment_date, y.payment_mode, y.amount, y.reference_no, y.received_by, y.remarks, y.status, y.created_at, u.full_name AS created_by_name
       FROM stall_payments y LEFT JOIN users u ON u.id = y.created_by WHERE y.stall_id = ? ORDER BY y.payment_date DESC, y.id DESC`, [id]);
  const num = (o, ks) => { const out = { ...o }; ks.forEach((k) => { out[k] = Number(o[k]); }); return out; };
  return {
    ...withPending(s),
    items: items.map((i) => ({ ...num(i, ['issued_qty', 'sold_qty', 'returned_qty', 'pending_qty', 'selling_price', 'sales_amount']), lots: picks.filter((k) => k.stall_item_id === i.id).map((k) => num(k, ['issued_qty', 'returned_qty', 'unit_cost'])) })),
    issues: issues.map((x) => num(x, ['total_qty'])),
    sales: sales.map((x) => num(x, ['sold_qty', 'selling_price', 'discount_amount', 'total_amount'])),
    payments: await approvals.attach('STALL', payments.map((x) => num(x, ['amount']))),
    returns: returns.map((t) => ({ ...num(t, ['total_return_qty']), items: retItems.filter((x) => x.return_id === t.id).map((x) => num(x, ['return_qty'])) })),
  };
}

/* ---------- create / edit ---------- */
function header(body, old = {}) {
  const pick = (k) => (body[k] === undefined ? old[k] : body[k]);
  return {
    company_name: v.reqStr(pick('company_name'), 'Company name', 150),
    stall_name: v.reqStr(pick('stall_name'), 'Stall name', 150),
    location: v.optStr(pick('location'), 'Location', 200),
    stall_date: v.date(pick('stall_date'), 'Stall date', { allowFuture: true }),
    responsible_person: v.optStr(pick('responsible_person'), 'Responsible person', 100),
    contact_number: phone(pick('contact_number')),
    remarks: v.optStr(pick('remarks'), 'Remarks', 255),
  };
}

// body: stall fields; `items` (optional) issues stock in the same transaction: [{ packing_rate_id, quantity, batch_id?, selling_price? }]
async function create(body, user, ip) {
  const h = header(body);
  const withStock = Array.isArray(body.items) && body.items.length > 0;
  return withTransaction(async (conn) => {
    const stallNo = await nextNumber(conn, 'STALL');
    const [r] = await conn.query(
      `INSERT INTO stalls (stall_no, company_name, stall_name, location, stall_date, responsible_person, contact_number, remarks, status, company_id, created_by)
       VALUES (?,?,?,?,?,?,?,?,'OPEN',?,?)`,
      [stallNo, h.company_name, h.stall_name, h.location, h.stall_date, h.responsible_person, h.contact_number, h.remarks, companyOf(user), user.id]);
    const stall = { id: r.insertId, stall_no: stallNo, status: 'OPEN' };
    await audit({ userId: user.id, action: 'CREATE', table: 'stalls', recordId: r.insertId, newValues: { stall_no: stallNo, ...h }, ip }, conn);
    let issued = null;
    if (withStock) issued = await issueLines(conn, stall, body, user.id, ip);
    return { id: r.insertId, stall_no: stallNo, ...h, status: issued ? issued.status : 'OPEN', issue: issued };
  });
}

async function update(idRaw, body, user, ip) {
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Editing');
    const h = header(body, s);
    await conn.query(
      'UPDATE stalls SET company_name = ?, stall_name = ?, location = ?, stall_date = ?, responsible_person = ?, contact_number = ?, remarks = ?, updated_by = ? WHERE id = ?',
      [h.company_name, h.stall_name, h.location, h.stall_date, h.responsible_person, h.contact_number, h.remarks, user.id, s.id]);
    await audit({ userId: user.id, action: 'UPDATE', table: 'stalls', recordId: s.id,
      oldValues: { company_name: s.company_name, stall_name: s.stall_name, location: s.location, stall_date: s.stall_date, responsible_person: s.responsible_person, contact_number: s.contact_number, remarks: s.remarks },
      newValues: h, ip }, conn);
    return { id: s.id, stall_no: s.stall_no, ...h, status: s.status };
  });
}

/* ---------- issue ---------- */
async function issue(idRaw, body, user, ip) {
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Issuing stock');
    return issueLines(conn, s, body, user.id, ip);
  });
}

/* ---------- correct the packets of one issue ---------- */
// body: { stall_item_id, quantity }   quantity = the right number of packets of that item in that issue.
//   more  -> the extra packets leave Finished Goods now;   less -> the difference goes back to the lots it came from.
//   Packets already sold or returned cannot be taken out of the issue.
async function editIssue(idRaw, issueRaw, body, user, ip) {
  const issueId = v.toId(issueRaw, 'issue');
  const want = qty(body && body.quantity, 'Issued quantity');
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Changing the issued quantity');
    const [[h]] = await conn.query('SELECT id FROM stall_issues WHERE id = ? AND stall_id = ? FOR UPDATE', [issueId, s.id]);
    if (!h) throw new AppError('Issue not found', 404);
    const item = await findItem(conn, s.id, { stall_item_id: body.stall_item_id });
    const [picks] = await conn.query('SELECT id, stock_lot_id, issued_qty, returned_qty FROM stall_stock_picks WHERE issue_id = ? AND stall_item_id = ? ORDER BY id DESC FOR UPDATE', [h.id, item.id]);
    if (!picks.length) throw new AppError('That item is not in this issue', 404);
    const old = picks.reduce((a, k) => a + Number(k.issued_qty), 0);
    const diff = want - old;
    if (!diff) throw new AppError(`Issued quantity is already ${old}`);
    const remarks = `Issue quantity corrected ${old} to ${want} (${s.stall_no})`;
    if (diff > 0) {
      const more = await fg.issueToStall(conn, { rateId: item.rate_id, qty: diff, batchId: item.batch_id, label: itemName(item), txnDate: v.date(null), stallId: s.id, stallNo: s.stall_no, userId: user.id, remarks });
      for (const p of more) {
        await conn.query('INSERT INTO stall_stock_picks (stall_item_id, issue_id, stock_lot_id, batch_id, issued_qty, unit_cost) VALUES (?,?,?,?,?,?)', [item.id, h.id, p.fg_stock_id, p.batch_id, p.quantity, p.unit_cost]);
      }
    } else {
      const free = Math.min(pendingOf(item), picks.reduce((a, k) => a + Number(k.issued_qty) - Number(k.returned_qty), 0));
      if (-diff > free) throw new AppError(`${itemName(item)}: this issue cannot be less than ${old - free} (sold ${item.sold_qty}, returned ${item.returned_qty})`);
      let left = -diff;
      const perLot = new Map();
      for (const k of picks) {               // newest lot first
        if (left <= 0) break;
        const take = Math.min(left, Number(k.issued_qty) - Number(k.returned_qty));
        if (take <= 0) continue;
        if (take === Number(k.issued_qty)) await conn.query('DELETE FROM stall_stock_picks WHERE id = ?', [k.id]);
        else await conn.query('UPDATE stall_stock_picks SET issued_qty = issued_qty - ? WHERE id = ?', [take, k.id]);
        perLot.set(k.stock_lot_id, (perLot.get(k.stock_lot_id) || 0) + take);
        left -= take;
      }
      await fg.returnFromStall(conn, [...perLot].map(([fg_stock_id, quantity]) => ({ fg_stock_id, quantity })), { txnDate: v.date(null), stallId: s.id, stallNo: s.stall_no, userId: user.id, remarks });
    }
    await conn.query('UPDATE stall_items SET issued_qty = ? WHERE id = ?', [Number(item.issued_qty) + diff, item.id]);
    await conn.query('UPDATE stall_issues SET total_qty = CAST(total_qty AS SIGNED) + ? WHERE id = ?', [diff, h.id]);
    const st = await refreshStatus(conn, s.id, user.id);
    const result = { stall_id: s.id, stall_no: s.stall_no, issue_id: h.id, stall_item_id: item.id, quantity: want, status: st.status, pending_qty: st.pending };
    await audit({ userId: user.id, action: 'UPDATE', table: 'stall_issues', recordId: h.id, oldValues: { stall_item_id: item.id, quantity: old }, newValues: result, ip }, conn);
    return result;
  });
}

/* ---------- discount on a sales entry already saved ---------- */
// body: { discount_amount }  in rupees; 0 removes it. The stall's sales can never go below the money already received or waiting for approval.
async function setDiscount(idRaw, entryRaw, body, user, ip) {
  const entryId = v.toId(entryRaw, 'sales entry');
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Changing the discount');
    const [[e]] = await conn.query(
      `SELECT e.*, p.product_name, r.packing_size_label FROM stall_sales_entries e JOIN stall_items i ON i.id = e.stall_item_id
         JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id WHERE e.id = ? AND e.stall_id = ? FOR UPDATE`, [entryId, s.id]);
    if (!e) throw new AppError('Sales entry not found', 404);
    const gross = r2(Number(e.sold_qty) * Number(e.selling_price));
    const disc = discountOf(body && body.discount_amount, gross, itemName(e));
    const total = r2(gross - disc);
    const m = await moneyOf(conn, s.id);
    const taken = r2(m.paid + m.pending);
    const after = r2(m.sales - Number(e.total_amount) + total);
    if (after < taken - 0.004) throw new AppError(`Discount can be at most ${r2(disc - (taken - after))}. ${taken} is already received or waiting for approval`, 409);
    await conn.query('UPDATE stall_sales_entries SET discount_amount = ?, total_amount = ? WHERE id = ?', [disc, total, e.id]);
    const st = await refreshStatus(conn, s.id, user.id);
    const result = { id: e.id, stall_id: s.id, stall_no: s.stall_no, discount_amount: disc, total_amount: total, status: st.status, balance_amount: st.balance };
    await audit({ userId: user.id, action: 'UPDATE', table: 'stall_sales_entries', recordId: e.id, oldValues: { discount_amount: Number(e.discount_amount), total_amount: Number(e.total_amount) }, newValues: result, ip }, conn);
    return result;
  });
}

/* ---------- sales at the stall ---------- */
// body: { sales_date?, request_key?, remarks?, items: [{ stall_item_id | packing_rate_id, sold_qty, selling_price? }] }  (one flat entry without `items` also works)
async function sales(idRaw, body, user, ip) {
  const src = Array.isArray(body.items) ? body.items : [body];
  if (!src.length) throw new AppError('Add at least one item');
  if (src.length > MAX_LINES) throw new AppError(`At most ${MAX_LINES} items at a time`);
  const salesDate = v.date(body.sales_date, 'Sales date');
  const key = reqKey(body.request_key);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const done = await withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Recording sales');
    if (key) {
      const [[dup]] = await conn.query('SELECT id FROM stall_sales_entries WHERE stall_id = ? AND request_key LIKE ? LIMIT 1', [s.id, `${key}%`]);
      if (dup) throw new AppError('These sales were already saved (duplicate request)', 409);
    }
    const out = [];
    let n = 0;
    for (const l of src) {
      n += 1;
      const item = await findItem(conn, s.id, l);   // row locked: sold quantity is read after every earlier entry
      const q = qty(l.sold_qty !== undefined ? l.sold_qty : l.quantity, 'Sold quantity');
      const left = pendingOf(item);
      if (q > left) {
        throw new AppError(`${itemName(item)}: only ${left} packets are left to sell (issued ${item.issued_qty}, sold ${item.sold_qty}, returned ${item.returned_qty})`);
      }
      const sp = l.selling_price === undefined || l.selling_price === null || l.selling_price === '' ? price(item.selling_price) : price(l.selling_price);
      const gross = r2(q * sp);
      const disc = discountOf(l.discount_amount, gross, itemName(item));
      const amount = r2(gross - disc);
      // the same entry sent twice within seconds (double click) is refused even without a request key
      const [[twin]] = await conn.query(
        `SELECT id FROM stall_sales_entries WHERE stall_item_id = ? AND sales_date = ? AND sold_qty = ? AND selling_price = ? AND created_by = ?
            AND created_at >= DATE_SUB(NOW(), INTERVAL 5 SECOND) LIMIT 1`, [item.id, salesDate, q, sp, user.id]);
      if (twin) throw new AppError(`${itemName(item)}: the same sale was just saved. Not saved again`, 409);
      const [r] = await conn.query(
        `INSERT INTO stall_sales_entries (stall_id, stall_item_id, sales_date, sold_qty, selling_price, discount_amount, total_amount, request_key, remarks, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?)`, [s.id, item.id, salesDate, q, sp, disc, amount, key ? `${key}:${n}` : null, remarks, user.id]);
      await conn.query('UPDATE stall_items SET sold_qty = sold_qty + ? WHERE id = ?', [q, item.id]);
      out.push({ id: r.insertId, stall_item_id: item.id, product_name: item.product_name, sku_code: item.sku_code, sold_qty: q, selling_price: sp, discount_amount: disc, total_amount: amount,
        total_sold_qty: Number(item.sold_qty) + q, pending_qty: left - q });
    }
    // optional: money received together with these sales  { payment: { amount, payment_mode, reference_no } }  (same transaction)
    let paid = null;
    const pay = body.payment;
    if (pay && Number(pay.amount) > 0) {
      paid = await insertPayment(conn, s, { ...pay, payment_date: pay.payment_date || salesDate, request_key: key ? `${key}:pay` : null }, user.id);
    }
    const st = await refreshStatus(conn, s.id, user.id);
    const result = { stall_id: s.id, stall_no: s.stall_no, sales_date: salesDate, total_amount: r2(out.reduce((a, x) => a + x.total_amount, 0)), entries: out, payment: paid, status: st.status, pending_qty: st.pending };
    await audit({ userId: user.id, action: 'SALE', table: 'stall_sales_entries', recordId: out[0].id, newValues: result, ip }, conn);
    return result;
  });
  tellPayment(done.payment, done, user);
  return done;
}

/* ---------- money received later (after the sales were entered) ---------- */
// body: { payment_date?, payment_mode, amount, reference_no?, received_by?, request_key?, remarks? }. Allowed on a CLOSED stall too (money can come after closing).
async function addPayment(idRaw, body, user, ip) {
  const out = await withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    if (s.status === 'CANCELLED') throw new AppError(`Stall ${s.stall_no} is cancelled. Payment is not allowed`, 409);
    const p = await insertPayment(conn, s, body || {}, user.id);
    const result = { stall_id: s.id, stall_no: s.stall_no, ...p };
    await audit({ userId: user.id, action: 'CREATE', table: 'stall_payments', recordId: p.id, newValues: result, ip }, conn);
    return { ...result, stall_name: s.stall_name };
  });
  tellPayment(out, out, user);
  return out;
}
// first alert of a new payment: goes to the people who give approval 1
function tellPayment(p, stall, user) {
  if (p) approvals.tell('STALL', { ...p, created_by: user.id, label: `${stall.stall_no}${stall.stall_name ? ` ${stall.stall_name}` : ''}` }, { level: 1 });
}

const PAY_SELECT = `SELECT y.id, y.stall_id, y.payment_date, y.payment_mode, y.amount, y.reference_no, y.received_by, y.remarks, y.status, y.created_by, y.created_at,
       s.stall_no, s.stall_name, s.company_name, s.location, u.full_name AS created_by_name,
       (SELECT COALESCE(SUM(e.total_amount), 0) FROM stall_sales_entries e WHERE e.stall_id = s.id)
         - (SELECT COALESCE(SUM(p2.amount), 0) FROM stall_payments p2 WHERE p2.stall_id = s.id AND p2.status = 'POSTED') AS stall_pending
  FROM stall_payments y JOIN stalls s ON s.id = y.stall_id LEFT JOIN users u ON u.id = y.created_by`;
const shapePay = (r) => ({ ...r, payment_date: String(r.payment_date).slice(0, 10), amount: Number(r.amount), stall_pending: r2(r.stall_pending) });

// GET /stalls/payments/list?search&status&from&to  -> money received from all stalls, with the three approvals
async function listPayments(q = {}, user) {
  const { page, limit, offset } = v.paging(q);
  const args = [companyOf(user)];
  let w = 'WHERE s.company_id <=> ?';
  const search = v.clean(q.search);
  if (search) { w += ' AND (s.stall_no LIKE ? OR s.stall_name LIKE ? OR s.company_name LIKE ? OR s.location LIKE ? OR y.reference_no LIKE ?)'; args.push(...Array(5).fill(`%${search}%`)); }
  const status = v.clean(q.status);
  if (status) {
    if (!['PENDING', 'POSTED', 'REJECTED'].includes(status)) throw new AppError('Status must be PENDING, POSTED or REJECTED');
    w += ' AND y.status = ?'; args.push(status);
  }
  if (v.clean(q.from)) { w += ' AND y.payment_date >= ?'; args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (v.clean(q.to)) { w += ' AND y.payment_date <= ?'; args.push(v.date(q.to, 'To', { allowFuture: true })); }
  const [[c]] = await pool.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(IF(y.status = 'POSTED', y.amount, 0)), 0) AS paid, COALESCE(SUM(y.status = 'PENDING'), 0) AS waiting
       FROM stall_payments y JOIN stalls s ON s.id = y.stall_id ${w}`, args);
  // money still to come from every stall (approved payments only), whatever the filters are
  const [[due]] = await pool.query(
    `SELECT (SELECT COALESCE(SUM(e.total_amount), 0) FROM stall_sales_entries e JOIN stalls s ON s.id = e.stall_id WHERE s.company_id <=> ? AND s.status <> 'CANCELLED')
          - (SELECT COALESCE(SUM(y.amount), 0) FROM stall_payments y JOIN stalls s ON s.id = y.stall_id WHERE s.company_id <=> ? AND s.status <> 'CANCELLED' AND y.status = 'POSTED') AS n`, [companyOf(user), companyOf(user)]);
  const [rows] = await pool.query(`${PAY_SELECT} ${w} ORDER BY y.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  return { items: await approvals.attach('STALL', rows.map(shapePay)), page, limit, total: Number(c.n), total_pages: Math.max(Math.ceil(Number(c.n) / limit), 1),
    summary: { paid: r2(c.paid), waiting: Number(c.waiting), pending: r2(due.n) } };
}

// approval 1 / 2 / 3 (or a rejection) of one payment
async function decidePayment(idRaw, body, user, ip) {
  const id = v.toId(idRaw, 'payment id');
  const [[own]] = await pool.query('SELECT y.id FROM stall_payments y JOIN stalls s ON s.id = y.stall_id WHERE y.id = ? AND s.company_id <=> ?', [id, companyOf(user)]);
  if (!own) throw new AppError('Payment not found', 404);
  return approvals.decide('STALL', id, body, user, ip, {
    load: async (x) => { const [[r]] = await pool.query(`${PAY_SELECT} WHERE y.id = ?`, [x]); return (await approvals.attach('STALL', [shapePay(r)]))[0]; },
    label: async (conn, p) => { const [[s]] = await conn.query('SELECT stall_no, stall_name FROM stalls WHERE id = ?', [p.stall_id]); return `${s.stall_no} ${s.stall_name || ''}`.trim(); },
    checkFinal: async (conn, p) => {
      await conn.query('SELECT id FROM stalls WHERE id = ? FOR UPDATE', [p.stall_id]);
      const m = await moneyOf(conn, p.stall_id);
      if (Number(p.amount) > m.balance + 0.004) throw new AppError(`Only ${m.balance} is balance on this stall now. Reject this payment and enter the right amount`, 409);
    },
    // the last approval of the last payment closes the stall (when no packets are left there)
    afterFinal: async (conn, p) => {
      const st = await refreshStatus(conn, p.stall_id, user.id);
      if (st.status === 'CLOSED') await audit({ userId: user.id, action: 'CLOSE', table: 'stalls', recordId: p.stall_id, newValues: { status: 'CLOSED', payment_id: p.id }, ip }, conn);
    },
  });
}

/* ---------- return of unsold packets ---------- */
// body: { return_date?, request_key?, remarks?, items: [{ stall_item_id | packing_rate_id, return_qty }] }   or   { return_all: true } for everything still pending
async function returnStock(idRaw, body, user, ip) {
  const returnDate = v.date(body.return_date, 'Return date');
  const key = reqKey(body.request_key);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const all = body.return_all === true || body.return_all === 'true';
  if (!all) lines(body);
  const saved = await withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    mustBeActive(s, 'Returning stock');
    if (key) {
      const [[dup]] = await conn.query('SELECT id FROM stall_returns WHERE stall_id = ? AND request_key = ?', [s.id, key]);
      if (dup) throw new AppError('This return was already saved (duplicate request)', 409);
    }
    let src = body.items;
    if (all) {
      const [open] = await conn.query('SELECT id, issued_qty - sold_qty - returned_qty AS pending FROM stall_items WHERE stall_id = ? AND issued_qty - sold_qty - returned_qty > 0 ORDER BY id', [s.id]);
      if (!open.length) throw new AppError(`Nothing is pending to return for stall ${s.stall_no}`);
      src = open.map((o) => ({ stall_item_id: o.id, return_qty: o.pending }));
    }
    // one return line per item (the same item twice is added up)
    const want = new Map();
    for (const l of src) {
      const item = await findItem(conn, s.id, l);
      const q = qty(l.return_qty !== undefined ? l.return_qty : l.quantity, 'Return quantity');
      want.set(item.id, { item, q: (want.get(item.id)?.q || 0) + q });
    }
    const total = [...want.values()].reduce((a, x) => a + x.q, 0);
    const returnNo = await nextNumber(conn, 'STALL_RETURN');
    const [h] = await conn.query('INSERT INTO stall_returns (stall_id, return_no, return_date, total_return_qty, request_key, remarks, status, created_by) VALUES (?,?,?,?,?,?,?,?)',
      [s.id, returnNo, returnDate, total, key, remarks, 'POSTED', user.id]);
    const perLot = new Map();
    const done = [];
    for (const { item, q } of [...want.values()].sort((a, b) => a.item.id - b.item.id)) {
      const max = pendingOf(item);
      if (q > max) {
        throw new AppError(`${itemName(item)}: only ${max} packets can be returned (issued ${item.issued_qty}, sold ${item.sold_qty}, already returned ${item.returned_qty}), but ${q} were entered`);
      }
      // back to the lots they came from, oldest issue first
      const [picks] = await conn.query('SELECT id, stock_lot_id, batch_id, issued_qty, returned_qty FROM stall_stock_picks WHERE stall_item_id = ? AND issued_qty > returned_qty ORDER BY id FOR UPDATE', [item.id]);
      let left = q;
      const lots = [];
      for (const k of picks) {
        if (left <= 0) break;
        const take = Math.min(left, Number(k.issued_qty) - Number(k.returned_qty));
        await conn.query('UPDATE stall_stock_picks SET returned_qty = returned_qty + ? WHERE id = ?', [take, k.id]);
        await conn.query(
          'INSERT INTO stall_return_items (return_id, stall_item_id, pick_id, product_id, rate_id, batch_id, stock_lot_id, return_qty) VALUES (?,?,?,?,?,?,?,?)',
          [h.insertId, item.id, k.id, item.product_id, item.rate_id, k.batch_id, k.stock_lot_id, take]);
        perLot.set(k.stock_lot_id, (perLot.get(k.stock_lot_id) || 0) + take);
        lots.push({ stock_lot_id: k.stock_lot_id, batch_id: k.batch_id, quantity: take });
        left -= take;
      }
      if (left > 0) throw new AppError(`${itemName(item)}: the stock lots of this item do not add up. Return cancelled`, 409);
      await conn.query('UPDATE stall_items SET returned_qty = returned_qty + ? WHERE id = ?', [q, item.id]);
      done.push({ stall_item_id: item.id, product_name: item.product_name, sku_code: item.sku_code, return_qty: q, total_returned_qty: Number(item.returned_qty) + q, pending_qty: max - q, lots });
    }
    // Finished Goods: INWARD rows with the stall number as reference
    await fg.returnFromStall(conn, [...perLot].map(([fg_stock_id, quantity]) => ({ fg_stock_id, quantity })),
      { txnDate: returnDate, stallId: s.id, stallNo: s.stall_no, returnId: h.insertId, userId: user.id, remarks: `Stall return ${returnNo} from ${s.stall_no}` });
    // optional: money received together with this return  { payment: { amount, payment_mode, reference_no } }  (same transaction)
    let paid = null;
    const pay = body.payment;
    if (pay && Number(pay.amount) > 0) {
      paid = await insertPayment(conn, s, { ...pay, payment_date: pay.payment_date || returnDate, request_key: key ? `${key}:pay` : null }, user.id);
    }
    const st = await refreshStatus(conn, s.id, user.id);
    const result = { return_id: h.insertId, payment: paid, return_no: returnNo, stall_id: s.id, stall_no: s.stall_no, return_date: returnDate, total_return_qty: total, items: done, status: st.status, pending_qty: st.pending };
    await audit({ userId: user.id, action: 'RETURN', table: 'stall_returns', recordId: h.insertId, newValues: result, ip }, conn);
    return result;
  });
  tellPayment(saved.payment, saved, user);
  return saved;
}

/* ---------- close ---------- */
async function close(idRaw, body, user, ip) {
  const remarks = v.optStr(body && body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    if (s.status === 'CLOSED') throw new AppError(`Stall ${s.stall_no} is already closed`, 409);
    mustBeActive(s, 'Closing');
    const [items] = await conn.query(
      `SELECT i.id, i.issued_qty, i.sold_qty, i.returned_qty, p.product_name, r.packing_size_label FROM stall_items i
         JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id WHERE i.stall_id = ? FOR UPDATE`, [s.id]);
    const open = items.filter((i) => pendingOf(i) !== 0);
    if (open.length) {
      throw new AppError(`Stall ${s.stall_no} cannot be closed. Issued must equal sold + returned: ${open.map((i) => `${itemName(i)} has ${pendingOf(i)} pending`).join('; ')}`, 409);
    }
    const m = await moneyOf(conn, s.id);
    if (m.balance > 0.004) {
      throw new AppError(`Stall ${s.stall_no} cannot be closed. Balance ${m.balance} is still to be received${m.pending ? ` (${m.pending} of it is waiting for approval)` : ''}`, 409);
    }
    await conn.query("UPDATE stalls SET status = 'CLOSED', closed_by = ?, closed_at = NOW(), updated_by = ?, remarks = COALESCE(?, remarks) WHERE id = ?", [user.id, user.id, remarks, s.id]);
    await conn.query("UPDATE stall_items SET status = 'CLOSED' WHERE stall_id = ?", [s.id]);
    const result = { id: s.id, stall_no: s.stall_no, status: 'CLOSED' };
    await audit({ userId: user.id, action: 'CLOSE', table: 'stalls', recordId: s.id, oldValues: { status: s.status }, newValues: result, ip }, conn);
    return result;
  });
}

/* ---------- cancel: everything goes back to its lots; only while nothing was sold or returned ---------- */
async function cancel(idRaw, body, user, ip) {
  const reason = v.reqStr(body && body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const s = await lockStall(conn, idRaw, user);
    if (s.status === 'CANCELLED') throw new AppError(`Stall ${s.stall_no} is already cancelled`, 409);
    if (s.status !== 'OPEN') throw new AppError(`Stall ${s.stall_no} is ${s.status.toLowerCase().replace('_', ' ')} and cannot be cancelled. Use stall return for the packets still at the stall`, 409);
    const [[x]] = await conn.query(
      `SELECT (SELECT COUNT(*) FROM stall_sales_entries WHERE stall_id = ?) AS sales, (SELECT COUNT(*) FROM stall_returns WHERE stall_id = ? AND status = 'POSTED') AS returns,
              (SELECT COALESCE(SUM(sold_qty + returned_qty), 0) FROM stall_items WHERE stall_id = ?) AS used`, [s.id, s.id, s.id]);
    if (Number(x.sales) || Number(x.returns) || Number(x.used)) {
      throw new AppError(`Stall ${s.stall_no} has sales or returns, so its stock cannot be reversed safely. Return the unsold packets and close the stall instead`, 409);
    }
    const [picks] = await conn.query(
      `SELECT k.id, k.stock_lot_id, k.issued_qty, k.returned_qty FROM stall_stock_picks k JOIN stall_items i ON i.id = k.stall_item_id
        WHERE i.stall_id = ? AND k.issued_qty > k.returned_qty ORDER BY k.stock_lot_id, k.id FOR UPDATE`, [s.id]);
    const perLot = new Map();
    for (const k of picks) {
      const back = Number(k.issued_qty) - Number(k.returned_qty);
      perLot.set(k.stock_lot_id, (perLot.get(k.stock_lot_id) || 0) + back);
      await conn.query('UPDATE stall_stock_picks SET returned_qty = issued_qty WHERE id = ?', [k.id]);
    }
    await fg.returnFromStall(conn, [...perLot].map(([fg_stock_id, quantity]) => ({ fg_stock_id, quantity })),
      { txnDate: v.date(null), stallId: s.id, stallNo: s.stall_no, userId: user.id, remarks: `Stall cancelled: ${reason}` });
    await conn.query("UPDATE stall_items SET status = 'CANCELLED' WHERE stall_id = ?", [s.id]);
    await conn.query("UPDATE stalls SET status = 'CANCELLED', cancelled_by = ?, cancelled_at = NOW(), cancel_reason = ?, updated_by = ? WHERE id = ?", [user.id, reason, user.id, s.id]);
    const restored = [...perLot.values()].reduce((a, b) => a + b, 0);
    const result = { id: s.id, stall_no: s.stall_no, status: 'CANCELLED', packets_restored: restored };
    await audit({ userId: user.id, action: 'CANCEL', table: 'stalls', recordId: s.id, oldValues: { status: s.status }, newValues: { ...result, reason }, ip }, conn);
    return result;
  });
}

/* ---------- stall profit (single source of truth; the Sales Dashboard and the Monthly report reuse salesProfit()) ----------
   Revenue  = SUM(stall_sales_entries.total_amount). Payments (stall_payments) are collections, never revenue.
              The stall module has no sales refund: returning unsold packets only puts stock back, it does not touch revenue.
              So net sales = sales; `refund_amount` is reported as 0 to keep the shape stable if refunds are ever added.
   Cost     = actual issued cost. Every issue of stock to a stall writes stall_stock_picks rows (one per finished-goods lot) with the lot's unit_cost.
              Sold packets are allocated to those rows FIFO: per stall item, entries in (sales_date, id) order take packets from the oldest pick
              (lowest id) first. A pick's capacity is issued_qty - returned_qty, because a stall return already sends packets back to the oldest pick first.
              Packets still at the stall and packets returned to the warehouse are therefore never costed.
   Profit   = net sales - cost of the packets sold;  margin = profit / net sales x 100 (0 when net sales is 0).
   Money is added as integers (1/10000 of a rupee) so unit costs with 4 decimals do not drift; values are rounded to 2 decimals only when reported. */
const UNIT = 10000;
const units = (x) => Math.round(Number(x || 0) * UNIT);
const fromUnits = (u) => r2(u / UNIT);
const pct = (profit, base) => (Number(base) > 0 ? r2((Number(profit) / Number(base)) * 100) : 0);

// picks:   [{ id, stall_item_id, issued_qty, returned_qty, unit_cost }]
// entries: [{ id, stall_id, stall_item_id, d (YYYY-MM-DD), sold_qty, total_amount, product_id, rate_id }]
// returns the entries again with cost_u (cost in 1/10000 rupee) + amount_u, and warnings for data that does not add up
function allocateFifo(picks, entries) {
  const layers = new Map();
  for (const k of [...picks].sort((a, b) => a.id - b.id)) {
    const cap = Number(k.issued_qty) - Number(k.returned_qty);
    if (cap <= 0) continue;
    if (!layers.has(k.stall_item_id)) layers.set(k.stall_item_id, []);
    layers.get(k.stall_item_id).push({ left: cap, cost_u: units(k.unit_cost) });
  }
  const warnings = { unallocated_packets: 0, zero_cost_packets: 0 };
  const lastCost = new Map();
  const ordered = [...entries].sort((a, b) => a.stall_item_id - b.stall_item_id || (a.d < b.d ? -1 : a.d > b.d ? 1 : 0) || a.id - b.id);
  return {
    rows: ordered.map((e) => {
      const ls = layers.get(e.stall_item_id) || [];
      let need = Number(e.sold_qty), cost_u = 0;
      for (const l of ls) {
        if (need <= 0) break;
        if (l.left <= 0) continue;
        const take = Math.min(need, l.left);
        l.left -= take; need -= take; cost_u += take * l.cost_u;
        lastCost.set(e.stall_item_id, l.cost_u);
        if (l.cost_u === 0) warnings.zero_cost_packets += take;
      }
      if (need > 0) {                      // sold more than the picks hold: should not happen; price the rest at the last known lot cost and say so
        warnings.unallocated_packets += need;
        cost_u += need * (lastCost.get(e.stall_item_id) || 0);
      }
      return { ...e, sold_qty: Number(e.sold_qty), amount_u: units(e.total_amount), cost_u };
    }),
    warnings,
  };
}

// group costed rows: key -> { packets, amount_u, cost_u }; finish() turns it into reported numbers
function rollup(rows, keyOf) {
  const m = new Map();
  for (const e of rows) {
    const k = keyOf(e);
    const x = m.get(k) || { packets: 0, amount_u: 0, cost_u: 0 };
    x.packets += e.sold_qty; x.amount_u += e.amount_u; x.cost_u += e.cost_u;
    m.set(k, x);
  }
  return m;
}
function finish(x) {
  const o = x || { packets: 0, amount_u: 0, cost_u: 0 };
  const sales = fromUnits(o.amount_u), cost = fromUnits(o.cost_u), profit = r2(sales - cost);
  return { sales, cost, profit, margin: pct(profit, sales), packets: o.packets };
}

// load picks + sales entries of these stalls and cost every entry (all history of the item, so FIFO is the same whatever date range is reported)
async function costedEntries(db, stallIds) {
  if (!stallIds.length) return { rows: [], warnings: { unallocated_packets: 0, zero_cost_packets: 0 } };
  const [entries] = await db.query(
    `SELECT e.id, e.stall_id, e.stall_item_id, DATE_FORMAT(e.sales_date, '%Y-%m-%d') AS d, e.sold_qty, e.total_amount, i.product_id, i.rate_id
       FROM stall_sales_entries e JOIN stall_items i ON i.id = e.stall_item_id WHERE e.stall_id IN (?)`, [stallIds]);
  if (!entries.length) return { rows: [], warnings: { unallocated_packets: 0, zero_cost_packets: 0 } };
  const [picks] = await db.query(
    `SELECT k.id, k.stall_item_id, k.issued_qty, k.returned_qty, k.unit_cost FROM stall_stock_picks k
       JOIN stall_items i ON i.id = k.stall_item_id WHERE i.stall_id IN (?)`, [stallIds]);
  const out = allocateFifo(picks, entries);
  return { rows: out.rows, warnings: out.warnings };
}

// Profit of stall sales BY SALES DATE (used by the Sales Dashboard and the Monthly Sales & Profit report).
//   stalls: this company's, not cancelled.   opts.productId: only that product.
// returns totals + day / month / pack-size breakdowns. Permission checks belong to the caller.
async function salesProfit(range, user, opts = {}, db = pool) {
  const from = v.date(range.from, 'From date', { allowFuture: true });
  const to = v.date(range.to, 'To date', { allowFuture: true });
  if (to < from) throw new AppError('To date cannot be before the from date');
  const [st] = await db.query("SELECT id FROM stalls WHERE company_id <=> ? AND status <> 'CANCELLED'", [companyOf(user)]);
  const all = await costedEntries(db, st.map((x) => x.id));
  const rows = all.rows.filter((e) => e.d >= from && e.d <= to && (!opts.productId || Number(e.product_id) === Number(opts.productId)));
  const tot = finish([...rollup(rows, () => 'all').values()][0]);
  const list = (m, key) => [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, x]) => ({ [key]: k, ...finish(x) }));
  const rateMap = rollup(rows, (e) => e.rate_id);
  const rateProduct = new Map(rows.map((e) => [e.rate_id, e.product_id]));
  return {
    from, to, sales_amount: tot.sales, refund_amount: 0, net_sales: tot.sales, cost: tot.cost, profit: tot.profit, profit_margin: tot.margin, sold_packets: tot.packets,
    daily: list(rollup(rows, (e) => e.d), 'date'),
    monthly: list(rollup(rows, (e) => e.d.slice(0, 7)), 'month'),
    by_rate: [...rateMap.entries()].map(([rid, x]) => ({ packing_rate_id: rid, product_id: rateProduct.get(rid), ...finish(x) })),
    data_warnings: all.warnings,
  };
}

/* ---------- report: GET /stalls/reports/summary?from&to&status&search ----------
   Stalls are chosen by stall date (and status / search); every figure is then added up from the stall's own transactions
   (issues, sales entries, posted returns) - never from stock issue quantities. Cancelled stalls are left out of the packet and money figures. */
async function summary(q = {}, user) {
  const args = [companyOf(user)];
  let w = 'WHERE s.company_id <=> ?';
  if (v.clean(q.from)) { w += ' AND s.stall_date >= ?'; args.push(v.date(q.from, 'From', { allowFuture: true })); }
  if (v.clean(q.to)) { w += ' AND s.stall_date <= ?'; args.push(v.date(q.to, 'To', { allowFuture: true })); }
  const status = v.clean(q.status);
  if (status) {
    if (!STATUSES.includes(status)) throw new AppError(`Status must be one of ${STATUSES.join(', ')}`);
    w += ' AND s.status = ?'; args.push(status);
  }
  const search = v.clean(q.search);
  if (search) { w += ' AND (s.stall_no LIKE ? OR s.company_name LIKE ? OR s.stall_name LIKE ? OR s.location LIKE ?)'; args.push(...Array(4).fill(`%${search}%`)); }
  const live = "s.status <> 'CANCELLED'";

  const [[t]] = await pool.query(
    `SELECT COUNT(*) AS total_stalls, SUM(s.status IN ('OPEN','PARTIALLY_RETURNED')) AS active_stalls, SUM(s.status = 'CLOSED') AS closed_stalls, SUM(s.status = 'CANCELLED') AS cancelled_stalls
       FROM stalls s ${w}`, args);
  // per stall: issued (stall_issues), sold + money (stall_sales_entries), returned (stall_return_items of posted returns)
  const perStall = `
    SELECT s.id, s.stall_no, s.company_name, s.stall_name, s.location, s.stall_date, s.status,
           COALESCE((SELECT SUM(x.total_qty) FROM stall_issues x WHERE x.stall_id = s.id), 0) AS issued,
           COALESCE((SELECT SUM(e.sold_qty) FROM stall_sales_entries e WHERE e.stall_id = s.id), 0) AS sold,
           COALESCE((SELECT SUM(ri.return_qty) FROM stall_return_items ri JOIN stall_returns t ON t.id = ri.return_id AND t.status = 'POSTED' WHERE t.stall_id = s.id), 0) AS returned,
           COALESCE((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_id = s.id), 0) AS amount,
           COALESCE((SELECT SUM(py.amount) FROM stall_payments py WHERE py.stall_id = s.id AND py.status = 'POSTED'), 0) AS paid
      FROM stalls s ${w} AND ${live} ORDER BY s.stall_date DESC, s.id DESC`;
  const [stalls] = await pool.query(perStall, args);
  // profit: the same stall set, every sales entry costed FIFO from the lots actually issued (see salesProfit above)
  const costed = await costedEntries(pool, stalls.map((x) => x.id));
  const byStall = rollup(costed.rows, (e) => e.stall_id);
  const byRate = rollup(costed.rows, (e) => e.rate_id);
  const byDay = rollup(costed.rows, (e) => e.d);
  const byMonth = rollup(costed.rows, (e) => e.d.slice(0, 7));
  const pf = (m, k) => { const f = finish(m.get(k)); return { sales_cost: f.cost, sales_profit: f.profit, profit_margin: f.margin }; };
  const stallWise = stalls.map((x) => ({ ...x, issued: Number(x.issued), sold: Number(x.sold), returned: Number(x.returned), amount: r2(x.amount),
    paid: r2(x.paid), balance: r2(Number(x.amount) - Number(x.paid)),
    pending: Number(x.issued) - Number(x.sold) - Number(x.returned), ...pf(byStall, x.id) }));

  // product-wise: issued / sold / returned packets and the sales money per pack size
  const [prod] = await pool.query(
    `SELECT p.id AS product_id, p.product_name, r.id AS packing_rate_id, r.sku_code, r.packing_size_label,
            SUM(i.issued_qty) AS issued, SUM(i.sold_qty) AS sold, SUM(i.returned_qty) AS returned,
            COALESCE(SUM((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_item_id = i.id)), 0) AS amount, COUNT(DISTINCT s.id) AS stalls
       FROM stall_items i JOIN stalls s ON s.id = i.stall_id
            JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id
      ${w} AND ${live} GROUP BY p.id, r.id ORDER BY amount DESC, issued DESC`, args);

  // day-wise / month-wise: issues, sales and returns by their own dates (stalls are picked with the same filters as above)
  const moves = `
    SELECT x.issue_date AS d, x.total_qty AS issued, 0 AS sold, 0 AS returned, 0 AS amount FROM stall_issues x JOIN stalls s ON s.id = x.stall_id ${w} AND ${live}
    UNION ALL
    SELECT e.sales_date, 0, e.sold_qty, 0, e.total_amount FROM stall_sales_entries e JOIN stalls s ON s.id = e.stall_id ${w} AND ${live}
    UNION ALL
    SELECT t.return_date, 0, 0, t.total_return_qty, 0 FROM stall_returns t JOIN stalls s ON s.id = t.stall_id ${w} AND ${live} AND t.status = 'POSTED'`;
  const mArgs = [...args, ...args, ...args];
  const shape = (x, m, k) => ({ issued: Number(x.issued), sold: Number(x.sold), returned: Number(x.returned), sales_amount: r2(x.amount), ...pf(m, k) });
  const [daily] = await pool.query(
    `SELECT DATE_FORMAT(z.d, '%Y-%m-%d') AS day, SUM(z.issued) AS issued, SUM(z.sold) AS sold, SUM(z.returned) AS returned, SUM(z.amount) AS amount
       FROM (${moves}) z GROUP BY day ORDER BY day DESC`, mArgs);
  const [monthly] = await pool.query(
    `SELECT DATE_FORMAT(z.d, '%Y-%m') AS month, SUM(z.issued) AS issued, SUM(z.sold) AS sold, SUM(z.returned) AS returned, SUM(z.amount) AS amount
       FROM (${moves}) z GROUP BY month ORDER BY month DESC`, mArgs);

  // location-wise: stalls grouped by location (spelling case / extra spaces ignored), and product-wise inside each location
  const locKey = (x) => String(x || '').trim().toLowerCase() || '(no location)';
  const locShow = new Map();
  const locOfStall = new Map();
  stalls.forEach((x) => { const k = locKey(x.location); locOfStall.set(x.id, k); if (!locShow.has(k)) locShow.set(k, String(x.location || '').trim() || '(No location)'); });
  const byLoc = rollup(costed.rows, (e) => locOfStall.get(e.stall_id));
  const byLocRate = rollup(costed.rows, (e) => `${locOfStall.get(e.stall_id)}|${e.rate_id}`);
  const [itemRows] = await pool.query(
    `SELECT s.id AS stall_id, p.id AS product_id, p.product_name, r.id AS packing_rate_id, r.sku_code, r.packing_size_label,
            SUM(i.issued_qty) AS issued, SUM(i.sold_qty) AS sold, SUM(i.returned_qty) AS returned,
            COALESCE(SUM((SELECT SUM(e.total_amount) FROM stall_sales_entries e WHERE e.stall_item_id = i.id)), 0) AS amount
       FROM stall_items i JOIN stalls s ON s.id = i.stall_id
            JOIN product_master p ON p.id = i.product_id JOIN product_packing_rates r ON r.id = i.rate_id
      ${w} AND ${live} GROUP BY s.id, p.id, r.id`, args);
  const lpMap = new Map();
  for (const x of itemRows) {
    const lk = locOfStall.get(x.stall_id), k = `${lk}|${x.packing_rate_id}`;
    const a = lpMap.get(k) || { _lk: lk, location: locShow.get(lk), product_id: x.product_id, product_name: x.product_name, packing_rate_id: x.packing_rate_id, sku_code: x.sku_code,
      packing_size_label: x.packing_size_label, issued: 0, sold: 0, returned: 0, amount: 0, _st: new Set() };
    a.issued += Number(x.issued); a.sold += Number(x.sold); a.returned += Number(x.returned); a.amount += Number(x.amount); a._st.add(x.stall_id);
    lpMap.set(k, a);
  }
  const locationProductWise = [...lpMap.values()].map((a) => ({ location: a.location, product_id: a.product_id, product_name: a.product_name, packing_rate_id: a.packing_rate_id,
    sku_code: a.sku_code, packing_size_label: a.packing_size_label, issued: a.issued, sold: a.sold, returned: a.returned, sales_amount: r2(a.amount), stalls: a._st.size, ...pf(byLocRate, `${a._lk}|${a.packing_rate_id}`) }))
    .sort((a, b) => String(a.location).localeCompare(String(b.location)) || b.sales_amount - a.sales_amount);
  const locGroup = new Map();
  for (const x of stallWise) {
    const k = locOfStall.get(x.id);
    const g = locGroup.get(k) || { _k: k, location: locShow.get(k), stalls: 0, issued: 0, sold: 0, returned: 0, amount: 0, paid: 0 };
    g.stalls += 1; g.issued += x.issued; g.sold += x.sold; g.returned += x.returned; g.amount += x.amount; g.paid += x.paid;
    locGroup.set(k, g);
  }
  const locationWise = [...locGroup.values()].map((g) => ({ location: g.location, stalls: g.stalls, issued: g.issued, sold: g.sold, returned: g.returned, sales_amount: r2(g.amount),
    paid: r2(g.paid), balance: r2(g.amount - g.paid), ...pf(byLoc, g._k) })).sort((a, b) => b.sales_amount - a.sales_amount);

  const sum = (k) => stallWise.reduce((a, x) => a + x[k], 0);
  const grand = finish([...rollup(costed.rows, () => 'all').values()][0]);
  const profitTotals = {
    total_sales_amount: r2(sum('amount')), total_sales_cost: grand.cost, total_sales_profit: r2(r2(sum('amount')) - grand.cost), profit_margin: pct(r2(sum('amount')) - grand.cost, sum('amount')),
    total_paid_amount: r2(sum('paid')), total_balance_amount: r2(sum('balance')), total_sold_packets: sum('sold'), total_returned_packets: sum('returned'),
  };
  return {
    ...profitTotals,                                  // same figures at the top level (new) and inside totals (existing)
    data_warnings: costed.warnings,
    basis: 'Stalls are chosen by stall date; sales, cost and profit are those stalls\' sales entries (cost = FIFO of the issued lots). Payments are not revenue.',
    filters: { from: v.clean(q.from), to: v.clean(q.to), status, search },
    totals: {
      total_stalls: Number(t.total_stalls), active_stalls: Number(t.active_stalls || 0), closed_stalls: Number(t.closed_stalls || 0), cancelled_stalls: Number(t.cancelled_stalls || 0),
      total_issued_packets: sum('issued'), total_sold_packets: sum('sold'), total_returned_packets: sum('returned'),
      pending_return_packets: sum('pending'), total_sales_amount: r2(sum('amount')),
      total_paid_amount: r2(sum('paid')), total_balance_amount: r2(sum('balance')),
      total_sales_cost: profitTotals.total_sales_cost, total_sales_profit: profitTotals.total_sales_profit, profit_margin: profitTotals.profit_margin,
    },
    stall_wise_sales: stallWise,
    location_wise_sales: locationWise,                 // one row per location
    location_product_wise: locationProductWise,        // one row per location + pack size (product)
    stall_product_wise: itemRows.map((x) => {           // one row per stall + pack size: what each stall took and sold
      const st = stalls.find((y) => y.id === x.stall_id) || {};
      const a = { issued: Number(x.issued), sold: Number(x.sold), returned: Number(x.returned) };
      return { id: x.stall_id, stall_no: st.stall_no, stall_name: st.stall_name, company_name: st.company_name, location: locShow.get(locOfStall.get(x.stall_id)), stall_date: st.stall_date,
        product_name: x.product_name, packing_rate_id: x.packing_rate_id, packing_size_label: x.packing_size_label, ...a, sales_amount: r2(x.amount) };
    }).sort((a, b) => b.id - a.id || b.sold - a.sold),
    product_wise_sales: prod.map((x) => ({ ...x, issued: Number(x.issued), sold: Number(x.sold), returned: Number(x.returned), amount: r2(x.amount), sales_amount: r2(x.amount), stalls: Number(x.stalls), ...pf(byRate, x.packing_rate_id) })),
    daily: daily.map((x) => ({ date: x.day, ...shape(x, byDay, x.day) })),
    monthly: monthly.map((x) => ({ month: x.month, ...shape(x, byMonth, x.month) })),
  };
}

module.exports = { list, listReturns, listPayments, decidePayment, getById, create, update, issue, editIssue, setDiscount, sales, addPayment, returnStock, close, cancel, summary, salesProfit, _internal: { allocateFifo, rollup, finish } };