// Semiya and Asafoetida inside Packing & Job Work. Two separate processes, never mixed:
//   SEMIYA     : covers (material stock) -> sent to a vendor (jw_issue.process = 'SEMIYA') -> filled packets come back (jw_receipt)
//                -> Finished Goods. Unused covers go back to the material stock, damaged covers are written off.
//   ASAFOETIDA : READY-FILLED packs received from a vendor (jw_asa_receipt) -> our label applied (jw_asa_label)
//                -> only the labelled (accepted) quantity enters Finished Goods. No covers, no vendor filling.
// Finished Goods rows are written exactly like the general job-work receipt does (finished_goods_stock + an INWARD transaction),
// so Sales, Dispatch, Sales Return and Stalls use the stock with no change.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const stock = require('./stockService');
const fgService = require('./finishedGoodsService');

const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const MAX_QTY = 100000000;

// Same client_ref twice = the same entry sent twice (double tap / retry). Never post it again.
const DUP_MSG = 'This entry was already saved. Refresh the list to see it';
const refOf = (body) => v.optStr(body.client_ref, 'Reference', 60);
async function noDuplicate(conn, table, ref) {
  if (!ref) return;
  const [d] = await conn.query(`SELECT id FROM ${table} WHERE client_ref = ? LIMIT 1`, [ref]);
  if (d.length) throw new AppError(DUP_MSG, 409);
}
// the unique key is the last line of defence when two identical requests arrive at the same moment
async function once(fn) {
  try { return await withTransaction(fn); } catch (e) {
    if (e && e.code === 'ER_DUP_ENTRY' && /client_ref/.test(e.sqlMessage || '')) throw new AppError(DUP_MSG, 409);
    throw e;
  }
}

// finished packets -> Finished Goods stock (one stock row + one INWARD ledger row)
async function postFinishedGoods(conn, { rateId, qty, date, reference, userId, remarks, unitCost }) {
  const [[rate]] = await conn.query('SELECT id, product_id, sku_code, is_active FROM product_packing_rates WHERE id = ?', [rateId]);
  if (!rate) throw new AppError('Pack size not found', 404);
  if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
  const [fg] = await conn.query(
    `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock, unit_cost, remarks)
     VALUES (?,?,NULL,0,?,?,?,?,?)`, [rate.product_id, rateId, qty, qty, qty, unitCost || null, String(remarks).slice(0, 255)]);
  await conn.query(
    `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, entered_by, remarks)
     VALUES (?,?,'INWARD',?,?,?,?)`, [fg.insertId, date, qty, reference, userId, String(remarks).slice(0, 255)]);
  return fg.insertId;
}

async function packOk(db, rateId, productType) {
  const [rows] = await db.query(
    `SELECT r.id, r.product_id, p.product_type, p.product_name, r.packing_size_label FROM product_packing_rates r
       JOIN product_master p ON p.id = r.product_id WHERE r.id = ? AND r.is_active = 1 AND p.is_active = 1`, [rateId]);
  if (!rows.length) throw new AppError('Pack size not found', 404);
  if (rows[0].product_type !== productType) {
    throw new AppError(`${rows[0].product_name} ${rows[0].packing_size_label} is not a ${productType === 'JOB_WORK' ? 'Semiya (Job Work)' : 'Asafoetida (Bought-out)'} product`, 409);
  }
  return rows[0];
}

/* =====================================================  SEMIYA  ===================================================== */
async function semiyaLookups() {
  const [materials] = await pool.query('SELECT id, material_code, material_name, unit, current_stock FROM materials WHERE is_active = 1 ORDER BY material_name');
  const [vendors] = await pool.query("SELECT id, vendor_name FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name");
  const [packs] = await pool.query(
    `SELECT r.id, r.packing_size_label, p.product_name FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1 AND p.product_type = 'JOB_WORK' ORDER BY p.product_name, r.weight_grams`);
  return { materials: materials.map((m) => ({ ...m, current_stock: Number(m.current_stock) })), vendors, packs };
}

/* ---- cover stock: the cover materials (category name has "cover" / "pack", or already used in Semiya) + recent inward ---- */
const COVER_WHERE = `(LOWER(c.category_name) LIKE '%cover%' OR LOWER(c.category_name) LIKE '%pack%'
    OR m.id IN (SELECT material_id FROM jw_issue WHERE process = 'SEMIYA') OR m.id IN (SELECT material_id FROM jw_cover_inward))`;

// covers still with vendors per material (open Semiya job works): sent - packets received - returned - damaged
const WITH_VENDOR = `(SELECT i.material_id, SUM(GREATEST(i.qty - COALESCE(x.g,0) - COALESCE(x.r,0) - COALESCE(x.d,0), 0)) AS q
    FROM jw_issue i LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS g, SUM(covers_returned) AS r, SUM(covers_damaged) AS d FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id
   WHERE i.process = 'SEMIYA' AND i.status = 'OPEN' GROUP BY i.material_id)`;

async function coverList() {
  const [rows] = await pool.query(
    `SELECT m.id AS material_id, m.material_name, m.material_code, m.unit, m.current_stock, m.minimum_stock AS low_stock,
            COALESCE(w.q, 0) AS with_vendor,
            (SELECT COALESCE(SUM(t.inward_qty), 0) FROM material_stock_transactions t WHERE t.material_id = m.id AND t.inward_qty > 0
                AND (t.txn_type = 'INWARD' OR t.reference_no LIKE 'CIN-%')) AS total_inward
       FROM materials m JOIN material_categories c ON c.id = m.category_id LEFT JOIN ${WITH_VENDOR} w ON w.material_id = m.id
      WHERE m.is_active = 1 AND ${COVER_WHERE} ORDER BY m.material_name`);
  const ids = rows.map((r) => r.material_id);
  let inwards = [];
  if (ids.length) {
    const [direct] = await pool.query(
      `SELECT CONCAT('d', n.id) AS id, n.inward_date, m.material_name, m.material_code, n.qty AS quantity, 'DIRECT' AS source, ven.vendor_name, n.reference_no
         FROM jw_cover_inward n JOIN materials m ON m.id = n.material_id LEFT JOIN vendors ven ON ven.id = n.vendor_id
        WHERE n.material_id IN (?) ORDER BY n.id DESC LIMIT 200`, [ids]);
    const [bought] = await pool.query(
      `SELECT CONCAT('p', t.id) AS id, t.txn_date AS inward_date, m.material_name, m.material_code, t.inward_qty AS quantity, 'PURCHASE' AS source, ven.vendor_name, t.reference_no
         FROM material_stock_transactions t JOIN materials m ON m.id = t.material_id LEFT JOIN vendors ven ON ven.id = t.vendor_id
        WHERE t.material_id IN (?) AND t.txn_type = 'INWARD' ORDER BY t.id DESC LIMIT 200`, [ids]);
    inwards = [...direct, ...bought].map((x) => ({ ...x, quantity: Number(x.quantity) }))
      .sort((a, b) => (String(b.inward_date) + String(b.id)).localeCompare(String(a.inward_date) + String(a.id))).slice(0, 200);
  }
  return {
    items: rows.map((r) => ({ ...r, current_stock: Number(r.current_stock), low_stock: Number(r.low_stock) || 0, with_vendor: Number(r.with_vendor), total_inward: Number(r.total_inward) })),
    inwards,
  };
}

async function coverInward(body, userId, ip) {
  const materialId = v.toId(body.material_id, 'cover');
  const vendorId = v.clean(body.vendor_id) ? v.toId(body.vendor_id, 'supplier') : null;
  const qty = v.positive(body.quantity, 'Quantity', { max: MAX_QTY });
  const date = v.date(body.inward_date, 'Date');
  const rate = v.num(body.rate, 'Cost per cover', { max: 1000000, decimals: 4 });
  const refNo = v.optStr(body.reference_no, 'Invoice / challan no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const ref = refOf(body);
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_cover_inward', ref);
    if (vendorId) {
      const [ven] = await conn.query('SELECT id FROM vendors WHERE id = ?', [vendorId]);
      if (!ven.length) throw new AppError('Supplier not found', 404);
    }
    const [r] = await conn.query('INSERT INTO jw_cover_inward (inward_date, material_id, vendor_id, qty, rate, reference_no, remarks, client_ref, user_id) VALUES (?,?,?,?,?,?,?,?,?)',
      [date, materialId, vendorId, qty, rate || null, refNo, remarks, ref, userId]);
    const no = `CIN-${String(r.insertId).padStart(4, '0')}`;
    const res = await stock.postTxn(conn, { material_id: materialId, direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty, txn_date: date, unit_cost: rate > 0 ? rate : undefined,
      vendor_id: vendorId, purpose: 'Semiya: cover inward', reference_type: 'MANUAL', reference_no: no, entered_by: userId, remarks: refNo ? `${refNo}${remarks ? ` · ${remarks}` : ''}`.slice(0, 255) : remarks });
    await audit({ userId, action: 'CREATE', table: 'jw_cover_inward', recordId: r.insertId, newValues: { material_id: materialId, qty }, ip }, conn);
    return { id: r.insertId, inward_no: no, quantity: qty, material_name: res.material_name, closing_stock: res.closing_stock };
  });
}

/* ---- send covers to a vendor ---- */
const ISSUE_SELECT = `
  SELECT i.id, i.issue_no, i.issue_date, i.vendor_id, ven.vendor_name, i.material_id, m.material_name, m.material_code, m.unit, i.qty,
         i.packing_rate_id, CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, i.reference_no, i.remarks, i.status,
         COALESCE(x.goods, 0) AS goods_qty, COALESCE(x.ret, 0) AS returned_qty, COALESCE(x.dmg, 0) AS damaged_qty, u.full_name AS user_name
    FROM jw_issue i
    JOIN vendors ven ON ven.id = i.vendor_id JOIN materials m ON m.id = i.material_id JOIN users u ON u.id = i.user_id
    LEFT JOIN product_packing_rates r ON r.id = i.packing_rate_id LEFT JOIN product_master p ON p.id = r.product_id
    LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS goods, SUM(covers_returned) AS ret, SUM(covers_damaged) AS dmg FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id
   WHERE i.process = 'SEMIYA'`;
// 1 cover = 1 packet. A closed job work has nothing pending, even if the vendor did not return every cover.
const withBalance = (r) => ({
  ...r, qty: Number(r.qty), goods_qty: Number(r.goods_qty), returned_qty: Number(r.returned_qty), damaged_qty: Number(r.damaged_qty),
  balance: r.status === 'OPEN' ? Math.max(r3(Number(r.qty) - Number(r.goods_qty) - Number(r.returned_qty) - Number(r.damaged_qty)), 0) : 0,
});

async function issueList() {
  const [rows] = await pool.query(`${ISSUE_SELECT} ORDER BY i.id DESC LIMIT 300`);
  return { items: rows.map(withBalance) };
}

async function issueCreate(body, userId, ip) {
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const materialId = v.toId(body.material_id, 'cover');
  const qty = v.positive(body.quantity, 'Cover quantity', { max: MAX_QTY, decimals: 0 });
  const date = v.date(body.issue_date, 'Date');
  const rateId = v.toId(body.packing_rate_id, 'Semiya pack');
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const ref = refOf(body);
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_issue', ref);
    const [ven] = await conn.query('SELECT id, vendor_name, status FROM vendors WHERE id = ?', [vendorId]);
    if (!ven.length) throw new AppError('Vendor not found', 404);
    if (ven[0].status !== 'ACTIVE') throw new AppError(`Vendor ${ven[0].vendor_name} is ${String(ven[0].status).toLowerCase()}`);
    await packOk(conn, rateId, 'JOB_WORK');
    const [r] = await conn.query(
      "INSERT INTO jw_issue (issue_date, vendor_id, material_id, qty, packing_rate_id, reference_no, remarks, process, client_ref, user_id) VALUES (?,?,?,?,?,?,?,'SEMIYA',?,?)",
      [date, vendorId, materialId, qty, rateId, refNo, remarks, ref, userId]);
    const issueNo = `SJ-${String(r.insertId).padStart(4, '0')}`;
    await conn.query('UPDATE jw_issue SET issue_no = ? WHERE id = ?', [issueNo, r.insertId]);
    // the covers leave the material stock (this checks the balance)
    const res = await stock.postTxn(conn, { material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty, txn_date: date, issue_type: 'OTHER',
      purpose: `Semiya: covers sent to ${ven[0].vendor_name}`, reference_type: 'MANUAL', reference_no: issueNo, entered_by: userId, remarks });
    await audit({ userId, action: 'CREATE', table: 'jw_issue', recordId: r.insertId, newValues: { process: 'SEMIYA', issue_no: issueNo, vendor_id: vendorId, material_id: materialId, qty }, ip }, conn);
    return { id: r.insertId, issue_no: issueNo, vendor_name: ven[0].vendor_name, material_name: res.material_name, qty, closing_stock: res.closing_stock };
  });
}

/* ---- receive filled Semiya ---- */
async function receiptList() {
  const [rows] = await pool.query(
    `SELECT t.id, t.receipt_date, t.issue_id, i.issue_no, ven.vendor_name, m.material_name, m.unit, t.goods_qty AS filled_qty, t.covers_returned, t.covers_damaged,
            CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, t.reference_no, t.remarks, u.full_name AS user_name
       FROM jw_receipt t
       JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' JOIN vendors ven ON ven.id = i.vendor_id JOIN materials m ON m.id = i.material_id JOIN users u ON u.id = t.user_id
       LEFT JOIN product_packing_rates r ON r.id = t.packing_rate_id LEFT JOIN product_master p ON p.id = r.product_id
      ORDER BY t.id DESC LIMIT 300`);
  return { items: rows.map((x) => ({ ...x, filled_qty: Number(x.filled_qty), covers_returned: Number(x.covers_returned), covers_damaged: Number(x.covers_damaged) })) };
}

async function receiptCreate(body, userId, ip) {
  const issueId = v.toId(body.issue_id, 'job work');
  const date = v.date(body.receipt_date, 'Date');
  const filled = v.intRange(body.filled_qty, 'Filled packets', 0, MAX_QTY, 0);
  const returned = v.num(body.covers_returned, 'Covers returned', { decimals: 0 });
  const damaged = v.num(body.covers_damaged, 'Covers damaged', { decimals: 0 });
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const closeIt = body.close_issue === true || body.close_issue === 'true';
  const ref = refOf(body);
  if (filled + returned + damaged <= 0 && !closeIt) throw new AppError('Enter the filled packets, returned or damaged covers');
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_receipt', ref);
    const [iss] = await conn.query("SELECT * FROM jw_issue WHERE id = ? AND process = 'SEMIYA' FOR UPDATE", [issueId]);
    if (!iss.length) throw new AppError('Semiya job work not found', 404);
    const is = iss[0];
    if (is.status !== 'OPEN') throw new AppError(`${is.issue_no} is already closed`, 409);
    const [[sum]] = await conn.query(
      'SELECT COALESCE(SUM(goods_qty),0) AS g, COALESCE(SUM(covers_returned),0) AS r, COALESCE(SUM(covers_damaged),0) AS d FROM jw_receipt WHERE issue_id = ?', [issueId]);
    const balance = r3(Number(is.qty) - Number(sum.g) - Number(sum.r) - Number(sum.d));
    const incoming = r3(filled + returned + damaged);
    if (incoming > balance + 0.0005) throw new AppError(`Only ${balance} covers are still with the vendor. Filled + returned + damaged cannot be more`, 409);

    let rateId = null; let fgId = null;
    if (filled > 0) {
      rateId = v.clean(body.packing_rate_id) ? v.toId(body.packing_rate_id, 'Semiya pack') : is.packing_rate_id;
      if (!rateId) throw new AppError('Select the Semiya pack that came back');
      await packOk(conn, rateId, 'JOB_WORK');
      fgId = await postFinishedGoods(conn, { rateId, qty: filled, date, reference: is.issue_no, userId, remarks: `Semiya receipt${remarks ? `: ${remarks}` : ''}`, unitCost: null });
    }
    if (returned > 0) {   // unused covers come back into the material stock
      await stock.postTxn(conn, { material_id: is.material_id, direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: returned, txn_date: date,
        purpose: `Semiya: covers returned (${is.issue_no})`, reference_type: 'MANUAL', reference_no: is.issue_no, entered_by: userId, remarks });
    }
    const [r] = await conn.query(
      `INSERT INTO jw_receipt (issue_id, receipt_date, goods_qty, packing_rate_id, covers_returned, covers_damaged, reference_no, remarks, fg_stock_id, client_ref, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [issueId, date, filled, rateId, returned, damaged, refNo, remarks, fgId, ref, userId]);
    const left = r3(balance - incoming);
    const closed = left <= 0.0005 || closeIt;
    if (closed) await conn.query("UPDATE jw_issue SET status = 'CLOSED' WHERE id = ?", [issueId]);
    await audit({ userId, action: 'CREATE', table: 'jw_receipt', recordId: r.insertId, newValues: { process: 'SEMIYA', issue_no: is.issue_no, filled, returned, damaged, closed }, ip }, conn);
    return { id: r.insertId, issue_no: is.issue_no, filled_qty: filled, balance: closed ? 0 : left, closed };
  });
}

/* ---- vendor pending balance ---- */
async function balances() {
  const [rows] = await pool.query(
    `SELECT ven.id AS vendor_id, ven.vendor_name,
            SUM(i.qty) AS covers_sent, COALESCE(SUM(x.g), 0) AS filled_received, COALESCE(SUM(x.r), 0) AS covers_returned, COALESCE(SUM(x.d), 0) AS covers_damaged,
            SUM(CASE WHEN i.status = 'OPEN' THEN GREATEST(i.qty - COALESCE(x.g,0) - COALESCE(x.r,0) - COALESCE(x.d,0), 0) ELSE 0 END) AS pending,
            SUM(i.status = 'OPEN') AS open_issues
       FROM jw_issue i JOIN vendors ven ON ven.id = i.vendor_id
       LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS g, SUM(covers_returned) AS r, SUM(covers_damaged) AS d FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id
      WHERE i.process = 'SEMIYA' GROUP BY ven.id, ven.vendor_name ORDER BY pending DESC, ven.vendor_name`);
  return { items: rows.map((r) => ({ vendor_id: r.vendor_id, vendor_name: r.vendor_name, covers_sent: Number(r.covers_sent), filled_received: Number(r.filled_received),
    covers_returned: Number(r.covers_returned), covers_damaged: Number(r.covers_damaged), pending: r3(r.pending), open_issues: Number(r.open_issues) })) };
}

/* ---- Finished Goods of one process: stock comes from the common Finished Goods list, so it always matches Sales ---- */
async function fgOf(rateRows, extraByRate) {
  const ids = new Set(rateRows.map((r) => r.packing_rate_id));
  if (!ids.size) return { items: [] };
  const fg = await fgService.list({});
  const items = fg.items.filter((i) => ids.has(i.packing_rate_id)).map((i) => ({
    packing_rate_id: i.packing_rate_id, product_name: i.product_name, packing_size_label: i.packing_size_label,
    available: i.available, sold: i.sold, available_kg: i.available_kg, ...extraByRate(i.packing_rate_id, i),
  }));
  return { items };
}
async function semiyaFinishedGoods() {
  const [rows] = await pool.query(
    `SELECT DISTINCT x.packing_rate_id FROM (
        SELECT t.packing_rate_id FROM jw_receipt t JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' WHERE t.packing_rate_id IS NOT NULL
        UNION SELECT packing_rate_id FROM jw_issue WHERE process = 'SEMIYA' AND packing_rate_id IS NOT NULL) x`);
  const [got] = await pool.query(
    `SELECT t.packing_rate_id, SUM(t.goods_qty) AS q FROM jw_receipt t JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' WHERE t.packing_rate_id IS NOT NULL GROUP BY t.packing_rate_id`);
  const received = new Map(got.map((g) => [g.packing_rate_id, Number(g.q)]));
  return fgOf(rows, (id) => ({ received: received.get(id) || 0 }));
}

/* ==================================================  ASAFOETIDA  ================================================== */
async function asaLookups() {
  const [vendors] = await pool.query("SELECT id, vendor_name FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name");
  const [prods] = await pool.query("SELECT id, product_name FROM product_master WHERE is_active = 1 AND product_type = 'BOUGHT_OUT' ORDER BY product_name");
  const [packs] = prods.length ? await pool.query(
    'SELECT id, product_id, packing_size_label FROM product_packing_rates WHERE is_active = 1 AND product_id IN (?) ORDER BY weight_grams', [prods.map((p) => p.id)]) : [[]];
  return { vendors, products: prods.map((p) => ({ id: p.id, product_name: p.product_name, packs: packs.filter((k) => k.product_id === p.id).map((k) => ({ id: k.id, packing_size_label: k.packing_size_label })) })) };
}

const ASA_SELECT = `
  SELECT a.id, a.receipt_no, a.receipt_date, a.vendor_id, ven.vendor_name, a.product_id, p.product_name, a.packing_rate_id, r.packing_size_label,
         a.received_boxes, a.received_qty, COALESCE(l.done, 0) AS completed_qty, COALESCE(l.rej, 0) AS rejected_qty,
         a.label_name, a.label_details, a.reference_no, a.remarks, u.full_name AS user_name
    FROM jw_asa_receipt a
    JOIN vendors ven ON ven.id = a.vendor_id JOIN product_master p ON p.id = a.product_id JOIN product_packing_rates r ON r.id = a.packing_rate_id JOIN users u ON u.id = a.user_id
    LEFT JOIN (SELECT receipt_id, SUM(completed_qty) AS done, SUM(rejected_qty) AS rej FROM jw_asa_label GROUP BY receipt_id) l ON l.receipt_id = a.id`;
const asaShape = (x) => {
  const received = Number(x.received_qty); const done = Number(x.completed_qty); const rej = Number(x.rejected_qty);
  const pending = Math.max(received - done - rej, 0);
  return { ...x, received_qty: received, completed_qty: done, rejected_qty: rej, pending_qty: pending,
    label_status: pending <= 0 ? 'COMPLETED' : (done + rej > 0 ? 'IN_PROGRESS' : 'PENDING') };
};

async function asaReceiptList() {
  const [rows] = await pool.query(`${ASA_SELECT} ORDER BY a.id DESC LIMIT 300`);
  return { items: rows.map(asaShape) };
}

// Receiving does NOT touch Finished Goods. Only labelled (accepted) packs go there.
async function asaReceiptCreate(body, userId, ip) {
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const productId = v.toId(body.product_id, 'product');
  const rateId = v.toId(body.packing_rate_id, 'pack size');
  const qty = v.intRange(body.received_qty, 'Received quantity', 1, MAX_QTY);
  if (!qty) throw new AppError('Enter the received quantity');
  const boxes = v.intRange(body.received_boxes, 'Boxes received', 1, MAX_QTY, 0);
  if (!boxes) throw new AppError('Enter the number of boxes received');
  const date = v.date(body.receipt_date, 'Date');
  const labelName = v.reqStr(body.label_name, 'Company name on the label', 120);
  const labelDetails = v.optStr(body.label_details, 'Label details', 255);
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const ref = refOf(body);
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_asa_receipt', ref);
    const [ven] = await conn.query('SELECT id, vendor_name, status FROM vendors WHERE id = ?', [vendorId]);
    if (!ven.length) throw new AppError('Vendor not found', 404);
    if (ven[0].status !== 'ACTIVE') throw new AppError(`Vendor ${ven[0].vendor_name} is ${String(ven[0].status).toLowerCase()}`);
    const pk = await packOk(conn, rateId, 'BOUGHT_OUT');
    if (pk.product_id !== productId) throw new AppError('Select a pack size of this product', 409);
    const [r] = await conn.query(
      `INSERT INTO jw_asa_receipt (receipt_date, vendor_id, product_id, packing_rate_id, received_boxes, received_qty, label_name, label_details, reference_no, remarks, client_ref, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [date, vendorId, productId, rateId, boxes, qty, labelName, labelDetails, refNo, remarks, ref, userId]);
    const no = `AR-${String(r.insertId).padStart(4, '0')}`;
    await conn.query('UPDATE jw_asa_receipt SET receipt_no = ? WHERE id = ?', [no, r.insertId]);
    await audit({ userId, action: 'CREATE', table: 'jw_asa_receipt', recordId: r.insertId, newValues: { receipt_no: no, vendor_id: vendorId, packing_rate_id: rateId, boxes, qty }, ip }, conn);
    return { id: r.insertId, receipt_no: no, vendor_name: ven[0].vendor_name, received_qty: qty };
  });
}

async function asaLabelCreate(idRaw, body, userId, ip) {
  const receiptId = v.toId(idRaw, 'receipt');
  const date = v.date(body.entry_date, 'Date');
  const done = v.intRange(body.completed_qty, 'Labelled quantity', 0, MAX_QTY, 0);
  const rej = v.intRange(body.rejected_qty, 'Rejected quantity', 0, MAX_QTY, 0);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const ref = refOf(body);
  if (done + rej <= 0) throw new AppError('Enter the labelled or rejected quantity');
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_asa_label', ref);
    const [rc] = await conn.query('SELECT * FROM jw_asa_receipt WHERE id = ? FOR UPDATE', [receiptId]);   // the lock serialises two entries on the same receipt
    if (!rc.length) throw new AppError('Receipt not found', 404);
    const a = rc[0];
    const [[sum]] = await conn.query('SELECT COALESCE(SUM(completed_qty),0) AS d, COALESCE(SUM(rejected_qty),0) AS r FROM jw_asa_label WHERE receipt_id = ?', [receiptId]);
    const pending = Number(a.received_qty) - Number(sum.d) - Number(sum.r);
    if (done + rej > pending) throw new AppError(`Only ${pending} packs are waiting for a label. Labelled + rejected cannot be more`, 409);
    let fgId = null;
    if (done > 0) fgId = await postFinishedGoods(conn, { rateId: a.packing_rate_id, qty: done, date, reference: a.receipt_no, userId, remarks: `Asafoetida labelled${remarks ? `: ${remarks}` : ''}`, unitCost: null });
    const [r] = await conn.query('INSERT INTO jw_asa_label (receipt_id, entry_date, completed_qty, rejected_qty, remarks, fg_stock_id, client_ref, user_id) VALUES (?,?,?,?,?,?,?,?)',
      [receiptId, date, done, rej, remarks, fgId, ref, userId]);
    await audit({ userId, action: 'CREATE', table: 'jw_asa_label', recordId: r.insertId, newValues: { receipt_no: a.receipt_no, completed: done, rejected: rej }, ip }, conn);
    return { id: r.insertId, receipt_no: a.receipt_no, completed_qty: done, rejected_qty: rej, pending_qty: pending - done - rej };
  });
}

async function asaFinishedGoods() {
  const [rows] = await pool.query(
    `SELECT a.packing_rate_id, SUM(a.received_qty) AS recv, COALESCE(SUM(l.done), 0) AS done, COALESCE(SUM(l.rej), 0) AS rej
       FROM jw_asa_receipt a LEFT JOIN (SELECT receipt_id, SUM(completed_qty) AS done, SUM(rejected_qty) AS rej FROM jw_asa_label GROUP BY receipt_id) l ON l.receipt_id = a.id
      GROUP BY a.packing_rate_id`);
  const by = new Map(rows.map((r) => [r.packing_rate_id, { received: Number(r.done), rejected: Number(r.rej), pending_label: Math.max(Number(r.recv) - Number(r.done) - Number(r.rej), 0) }]));
  return fgOf(rows, (id) => by.get(id));
}

module.exports = {
  semiyaLookups, coverList, coverInward, issueList, issueCreate, receiptList, receiptCreate, balances, semiyaFinishedGoods,
  asaLookups, asaReceiptList, asaReceiptCreate, asaLabelCreate, asaFinishedGoods,
};
