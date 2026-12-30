// Semiya and Asafoetida inside Packing & Job Work. Two separate processes, never mixed:
//   SEMIYA     : covers (material stock) -> sent to a vendor (jw_issue.process = 'SEMIYA') -> filled packets come back (jw_receipt)
//                -> Finished Goods. Unused covers go back to the material stock, damaged covers are written off.
//   ASAFOETIDA : Indent -> Quotation -> PO -> GRN -> our label (jw_asa_label) -> Finished Goods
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
const r4 = (n) => Math.round(Number(n || 0) * 10000) / 10000;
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
  // only cover materials are offered (same rule as coverList), never Turmeric, Chilli etc.
  const [materials] = await pool.query(
    `SELECT m.id, m.material_code, m.material_name, m.unit, m.current_stock FROM materials m JOIN material_categories c ON c.id = m.category_id
      WHERE m.is_active = 1 AND ${COVER_WHERE} ORDER BY m.material_name`);
  const [vendors] = await pool.query("SELECT id, vendor_name FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name");
  const [packs] = await pool.query(
    `SELECT r.id, r.packing_size_label, p.product_name FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1 AND p.product_type = 'JOB_WORK' ORDER BY p.product_name, r.weight_grams`);
  return { materials: materials.map((m) => ({ ...m, current_stock: Number(m.current_stock) })), vendors, packs };
}

/* ---- cover stock: the cover materials (category name has "cover" / "pack", or already used in Semiya) + recent inward ---- */
const COVER_WHERE = `(LOWER(m.material_name) LIKE '%cover%' OR LOWER(c.category_name) LIKE '%cover%' OR LOWER(c.category_name) LIKE '%pack%'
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
    await assertCover(conn, materialId);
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

// server-side guard: a cover material only (the dropdown filter alone can be bypassed)
async function assertCover(db, materialId) {
  const [r] = await db.query(
    `SELECT m.id FROM materials m JOIN material_categories c ON c.id = m.category_id WHERE m.id = ? AND ${COVER_WHERE}`, [materialId]);
  if (!r.length) throw new AppError('Only a cover material can be used for Semiya. Select a cover, for example semiya cover', 409);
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
    await assertCover(conn, materialId);
    const [r] = await conn.query(
      "INSERT INTO jw_issue (issue_date, vendor_id, material_id, qty, packing_rate_id, reference_no, remarks, process, client_ref, user_id) VALUES (?,?,?,?,?,?,?,'SEMIYA',?,?)",
      [date, vendorId, materialId, qty, rateId, refNo, remarks, ref, userId]);
    const issueNo = `SJ-${String(r.insertId).padStart(4, '0')}`;
    await conn.query('UPDATE jw_issue SET issue_no = ? WHERE id = ?', [issueNo, r.insertId]);
    // the covers leave the material stock (this checks the balance)
    const res = await stock.postTxn(conn, { material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty, txn_date: date, issue_type: 'OTHER',
      purpose: `Semiya: covers sent to ${ven[0].vendor_name}`, reference_type: 'MANUAL', reference_no: issueNo, entered_by: userId, remarks });
    // cost of one cover at the time it left the store: carried into the Finished Goods cost of the filled packet
    const coverCost = Number(res.unit_cost) || 0;
    await conn.query('UPDATE jw_issue SET cover_cost = ? WHERE id = ?', [coverCost || null, r.insertId]);
    await audit({ userId, action: 'CREATE', table: 'jw_issue', recordId: r.insertId, newValues: { process: 'SEMIYA', issue_no: issueNo, vendor_id: vendorId, material_id: materialId, qty, cover_cost: coverCost }, ip }, conn);
    return { id: r.insertId, issue_no: issueNo, vendor_name: ven[0].vendor_name, material_name: res.material_name, qty, closing_stock: res.closing_stock };
  });
}

/* ---- receive filled Semiya ---- */
async function receiptList() {
  const [rows] = await pool.query(
    `SELECT t.id, t.receipt_date, t.issue_id, i.issue_no, ven.vendor_name, m.material_name, m.unit, t.goods_qty AS filled_qty, t.covers_returned, t.covers_damaged, t.unit_cost AS job_rate, t.amount, t.goods_weight,
            CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, t.reference_no, t.remarks, u.full_name AS user_name
       FROM jw_receipt t
       JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' JOIN vendors ven ON ven.id = i.vendor_id JOIN materials m ON m.id = i.material_id JOIN users u ON u.id = t.user_id
       LEFT JOIN product_packing_rates r ON r.id = t.packing_rate_id LEFT JOIN product_master p ON p.id = r.product_id
      ORDER BY t.id DESC LIMIT 300`);
  return { items: rows.map((x) => ({ ...x, filled_qty: Number(x.filled_qty), covers_returned: Number(x.covers_returned), covers_damaged: Number(x.covers_damaged),
    job_rate: x.job_rate == null ? null : Number(x.job_rate), amount: x.amount == null ? null : Number(x.amount), goods_weight: x.goods_weight == null ? null : Number(x.goods_weight) })) };
}

async function receiptCreate(body, userId, ip) {
  const issueId = v.toId(body.issue_id, 'job work');
  const date = v.date(body.receipt_date, 'Date');
  const filled = v.intRange(body.filled_qty, 'Filled packets', 0, MAX_QTY, 0);
  const returned = v.num(body.covers_returned, 'Covers returned', { decimals: 0 });
  const damaged = v.num(body.covers_damaged, 'Covers damaged', { decimals: 0 });
  const jobRate = v.num(body.job_rate, 'Job work rate per packet', { max: 1000000, decimals: 4 });   // what the vendor charges per filled packet
  const weight = v.clean(body.goods_weight) ? v.positive(body.goods_weight, 'Weight (kg)', { max: 10000000, decimals: 3 }) : null;
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const closeIt = body.close_issue === true || body.close_issue === 'true';
  const ref = refOf(body);
  if (filled + returned + damaged <= 0 && !closeIt) throw new AppError('Enter the filled packets, returned or damaged covers');
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_receipt', ref);
    const [iss] = await conn.query("SELECT *, DATE_FORMAT(issue_date, '%Y-%m-%d') AS issue_day FROM jw_issue WHERE id = ? AND process = 'SEMIYA' FOR UPDATE", [issueId]);
    if (!iss.length) throw new AppError('Semiya job work not found', 404);
    const is = iss[0];
    if (is.status !== 'OPEN') throw new AppError(`${is.issue_no} is already closed`, 409);
    if (date < is.issue_day) throw new AppError(`Receipt date cannot be before the date the covers were sent (${is.issue_day})`);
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
      // cost of one packet = its cover (average cost when sent) + the vendor's job work rate
      const unitCost = r4(Number(is.cover_cost || 0) + jobRate);
      fgId = await postFinishedGoods(conn, { rateId, qty: filled, date, reference: is.issue_no, userId, remarks: `Semiya receipt${remarks ? `: ${remarks}` : ''}`, unitCost: unitCost > 0 ? unitCost : null });
    }
    if (returned > 0) {   // unused covers come back into the material stock
      await stock.postTxn(conn, { material_id: is.material_id, direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: returned, txn_date: date,
        purpose: `Semiya: covers returned (${is.issue_no})`, reference_type: 'MANUAL', reference_no: is.issue_no, entered_by: userId, remarks });
    }
    // closing with covers still unaccounted: the rest is written off as lost, so the cover count always tallies
    const leftover = closeIt ? Math.max(r3(balance - incoming), 0) : 0;
    const damagedTotal = r3(damaged + leftover);
    const amount = jobRate > 0 && filled > 0 ? Math.round(filled * jobRate * 100) / 100 : null;
    const note = leftover > 0 ? `${remarks ? `${remarks} · ` : ''}${leftover} covers not returned, written off at close`.slice(0, 255) : remarks;
    const [r] = await conn.query(
      `INSERT INTO jw_receipt (issue_id, receipt_date, goods_qty, packing_rate_id, unit_cost, amount, goods_weight, covers_returned, covers_damaged, reference_no, remarks, fg_stock_id, client_ref, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [issueId, date, filled, rateId, jobRate || null, amount, weight, returned, damagedTotal, refNo, note, fgId, ref, userId]);
    const left = r3(balance - incoming - leftover);
    const closed = left <= 0.0005 || closeIt;
    if (closed) await conn.query("UPDATE jw_issue SET status = 'CLOSED' WHERE id = ?", [issueId]);
    await audit({ userId, action: 'CREATE', table: 'jw_receipt', recordId: r.insertId, newValues: { process: 'SEMIYA', issue_no: is.issue_no, filled, returned, damaged: damagedTotal, written_off: leftover, job_rate: jobRate, amount, closed }, ip }, conn);
    return { id: r.insertId, issue_no: is.issue_no, filled_qty: filled, amount, written_off: leftover, balance: closed ? 0 : left, closed };
  });
}

/* ---- vendor pending balance ---- */
async function balances() {
  const [rows] = await pool.query(
    `SELECT ven.id AS vendor_id, ven.vendor_name,
            SUM(i.qty) AS covers_sent, COALESCE(SUM(x.g), 0) AS filled_received, COALESCE(SUM(x.r), 0) AS covers_returned, COALESCE(SUM(x.d), 0) AS covers_damaged,
            SUM(CASE WHEN i.status = 'OPEN' THEN GREATEST(i.qty - COALESCE(x.g,0) - COALESCE(x.r,0) - COALESCE(x.d,0), 0) ELSE 0 END) AS pending,
            SUM(i.status = 'OPEN') AS open_issues, COALESCE(SUM(x.amt), 0) AS payable
       FROM jw_issue i JOIN vendors ven ON ven.id = i.vendor_id
       LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS g, SUM(covers_returned) AS r, SUM(covers_damaged) AS d, SUM(COALESCE(amount, 0)) AS amt FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id
      WHERE i.process = 'SEMIYA' GROUP BY ven.id, ven.vendor_name ORDER BY pending DESC, ven.vendor_name`);
  return { items: rows.map((r) => ({ vendor_id: r.vendor_id, vendor_name: r.vendor_name, covers_sent: Number(r.covers_sent), filled_received: Number(r.filled_received),
    covers_returned: Number(r.covers_returned), covers_damaged: Number(r.covers_damaged), pending: r3(r.pending), open_issues: Number(r.open_issues), payable: Math.round(Number(r.payable) * 100) / 100 })) };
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
// packets that came into Finished Goods directly from a GRN: Map(packing_rate_id -> packets)
async function grnDirect() {
  const [rows] = await pool.query(
    `SELECT f.packing_rate_id, SUM(d.fg_qty) AS q FROM grn_details d JOIN grn_master g ON g.id = d.grn_id AND g.status = 'POSTED'
       JOIN finished_goods_stock f ON f.id = d.fg_stock_id GROUP BY f.packing_rate_id`);
  return new Map(rows.map((x) => [x.packing_rate_id, Number(x.q)]));
}

async function semiyaFinishedGoods() {
  const [rows] = await pool.query(
    `SELECT DISTINCT x.packing_rate_id FROM (
        SELECT t.packing_rate_id FROM jw_receipt t JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' WHERE t.packing_rate_id IS NOT NULL
        UNION SELECT packing_rate_id FROM jw_issue WHERE process = 'SEMIYA' AND packing_rate_id IS NOT NULL
        UNION SELECT l.packing_rate_id FROM jw_asa_material l JOIN product_packing_rates r ON r.id = l.packing_rate_id
              JOIN product_master p ON p.id = r.product_id AND p.product_type = 'JOB_WORK') x`);
  const [got] = await pool.query(
    `SELECT t.packing_rate_id, SUM(t.goods_qty) AS q FROM jw_receipt t JOIN jw_issue i ON i.id = t.issue_id AND i.process = 'SEMIYA' WHERE t.packing_rate_id IS NOT NULL GROUP BY t.packing_rate_id`);
  const received = new Map(got.map((g) => [g.packing_rate_id, Number(g.q)]));
  (await grnDirect()).forEach((q, id) => received.set(id, (received.get(id) || 0) + q));
  return fgOf(rows, (id) => ({ received: received.get(id) || 0 }));
}

/* ============================  ASAFOETIDA  ============================
 * Purchase flow (Indent -> Quotation -> PO -> GRN) brings the ready-filled packs into material stock.
 * A material linked to a pack size (jw_asa_material) shows its GRN lines in Label Status.
 * Labelling: material stock OUT (that GRN lot) and, for accepted packs, Finished Goods IN. */
async function linkLookups(productType) {
  const [materials] = await pool.query('SELECT id, material_name, unit FROM materials WHERE is_active = 1 ORDER BY material_name');
  const [packs] = await pool.query(
    `SELECT r.id, p.product_name, r.packing_size_label FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1 AND p.product_type = ? ORDER BY p.product_name, r.weight_grams`, [productType]);
  return { materials, packs };
}
const asaLookups = () => linkLookups('BOUGHT_OUT');
const semiyaLinkLookups = () => linkLookups('JOB_WORK');

const asaLinkSave = (body, userId, ip) => linkSave('BOUGHT_OUT', body, userId, ip);
const semiyaLinkSave = (body, userId, ip) => linkSave('JOB_WORK', body, userId, ip);

async function linkSave(productType, body, userId, ip) {
  const materialId = v.toId(body.material_id, 'material');
  const rateId = v.toId(body.packing_rate_id, 'pack size');
  const perUnit = v.positive(body.packs_per_unit, 'Packs per unit', { max: 1000000 });
  return withTransaction(async (conn) => {
    await packOk(conn, rateId, productType);
    const [[mat]] = await conn.query('SELECT material_name, current_stock FROM materials WHERE id = ?', [materialId]);
    if (!mat) throw new AppError('Material not found', 404);
    // an empty cover is stock that goes to the vendor, never a finished packet
    if (/cover/i.test(mat.material_name)) throw new AppError(`${mat.material_name} is a cover. Link the filled product material, not the cover`, 409);
    // Asafoetida: a material with no stock cannot be linked
    if (productType === 'BOUGHT_OUT' && !(Number(mat.current_stock) > 0.0005)) {
      throw new AppError(`${mat.material_name}: stock is zero. Raise an indent first`, 409);
    }    const [[used]] = await conn.query(
      'SELECT COUNT(*) AS n FROM jw_asa_label l JOIN grn_details d ON d.id = l.grn_detail_id WHERE d.material_id = ?', [materialId]);
    const [[old]] = await conn.query('SELECT * FROM jw_asa_material WHERE material_id = ? FOR UPDATE', [materialId]);
    if (old && Number(used.n) && (old.packing_rate_id !== rateId || Number(old.packs_per_unit) !== perUnit)) {
      throw new AppError('Labelling is already done for this material, so its link cannot be changed', 409);
    }
    await conn.query(
      `INSERT INTO jw_asa_material (material_id, packing_rate_id, packs_per_unit) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE packing_rate_id = VALUES(packing_rate_id), packs_per_unit = VALUES(packs_per_unit)`, [materialId, rateId, perUnit]);
    await audit({ userId, action: old ? 'UPDATE' : 'CREATE', table: 'jw_asa_material', recordId: materialId, newValues: { packing_rate_id: rateId, packs_per_unit: perUnit }, ip }, conn);
    return { material_id: materialId };
  });
}

// One row per GRN line that has reached stock (cancelled GRNs and lines waiting for QC are left out)
async function asaReceiptList() {
  const [rows] = await pool.query(
    `SELECT d.id, g.grn_no AS receipt_no, g.grn_date AS receipt_date, po.po_number, vn.vendor_name, p.product_name, r.packing_size_label,
            d.accepted_qty, m.packs_per_unit, s.remaining_qty, l.done, l.rej, l.used, l.label_name,
            (SELECT mt.current_stock FROM materials mt WHERE mt.id = d.material_id) AS material_stock
       FROM grn_details d
       JOIN grn_master g ON g.id = d.grn_id AND g.status = 'POSTED'
       JOIN jw_asa_material m ON m.material_id = d.material_id
       JOIN product_packing_rates r ON r.id = m.packing_rate_id JOIN product_master p ON p.id = r.product_id AND p.product_type = 'BOUGHT_OUT'
       JOIN purchase_order_master po ON po.id = g.po_id JOIN vendors vn ON vn.id = g.vendor_id
       LEFT JOIN stock_lots s ON s.grn_detail_id = d.id
       LEFT JOIN (SELECT grn_detail_id, SUM(completed_qty) AS done, SUM(rejected_qty) AS rej, SUM(material_qty) AS used, MAX(label_name) AS label_name
                    FROM jw_asa_label WHERE grn_detail_id IS NOT NULL GROUP BY grn_detail_id) l ON l.grn_detail_id = d.id
      WHERE d.stock_txn_id IS NOT NULL
      ORDER BY d.id DESC LIMIT 300`);
  return { items: rows.map((x) => {
    const per = Number(x.packs_per_unit);
    const received = Math.floor(Number(x.accepted_qty) * per + 0.001);
    const done = Number(x.done || 0); const rej = Number(x.rej || 0);
    let pending = Math.max(received - done - rej, 0);
    // stock of this GRN may have been issued or adjusted elsewhere
    if (x.remaining_qty != null) pending = Math.min(pending, Math.floor(Number(x.remaining_qty) * per + 0.001));
    // the material has no stock left: nothing can be labelled
    if (Number(x.material_stock) <= 0.0005) pending = 0;
    const status = pending > 0 ? (done + rej > 0 ? 'IN_PROGRESS' : 'PENDING')
      : done + rej < received ? 'NO_STOCK' : 'COMPLETED';
    return { ...x, received_qty: received, completed_qty: done, rejected_qty: rej, pending_qty: pending, label_status: status };
  }) };
}

async function asaLabelCreate(idRaw, body, userId, ip) {
  const lineId = v.toId(idRaw, 'GRN item');
  const date = v.date(body.entry_date, 'Date');
  const done = v.intRange(body.completed_qty, 'Labelled quantity', 0, MAX_QTY, 0);
  const rej = v.intRange(body.rejected_qty, 'Rejected quantity', 0, MAX_QTY, 0);
  const labelName = v.optStr(body.label_name, 'Company name on the label', 120);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const ref = refOf(body);
  if (done + rej <= 0) throw new AppError('Enter the labelled or rejected quantity');
  if (done > 0 && !labelName) throw new AppError('Enter the company name on the label');
  return once(async (conn) => {
    await noDuplicate(conn, 'jw_asa_label', ref);
    const [[a]] = await conn.query(
      `SELECT d.material_id, d.accepted_qty, d.stock_txn_id, g.grn_no, g.status, m.packing_rate_id, m.packs_per_unit,
              (pd.line_total - COALESCE(pd.gst_amount, 0)) / NULLIF(pd.ordered_qty, 0) AS unit_rate
         FROM grn_details d JOIN grn_master g ON g.id = d.grn_id
         JOIN purchase_order_details pd ON pd.id = d.po_detail_id
         JOIN jw_asa_material m ON m.material_id = d.material_id
        WHERE d.id = ? FOR UPDATE`, [lineId]);
    if (!a || a.status !== 'POSTED' || !a.stock_txn_id) throw new AppError('This GRN item is not in stock', 409);
    const per = Number(a.packs_per_unit);
    const [[sum]] = await conn.query(
      'SELECT COALESCE(SUM(completed_qty + rejected_qty),0) AS packs, COALESCE(SUM(material_qty),0) AS used FROM jw_asa_label WHERE grn_detail_id = ?', [lineId]);
    const total = Number(sum.packs) + done + rej;
    const pending = Math.floor(Number(a.accepted_qty) * per + 0.001) - Number(sum.packs);
    if (done + rej > pending) throw new AppError(`Only ${pending} packs are waiting for a label`, 409);
    // cumulative rounding, so many small entries add up to exactly the GRN quantity
    const matQty = r3(r3(total / per) - Number(sum.used));
    const [[lot]] = await conn.query('SELECT remaining_qty FROM stock_lots WHERE grn_detail_id = ? FOR UPDATE', [lineId]);
    if (lot && Number(lot.remaining_qty) + 0.0005 < matQty) throw new AppError(`Stock of ${a.grn_no} was already used elsewhere`, 409);
    if (matQty > 0) {
      await stock.postTxn(conn, { material_id: a.material_id, direction: 'OUT', txn_type: 'ADJUSTMENT_OUT', qty: matQty, txn_date: date,
        purpose: `Asafoetida labelling (${a.grn_no})`, grn_no: a.grn_no, grn_detail_id: lineId, entered_by: userId, remarks });
    }
    let fgId = null;
    if (done > 0) fgId = await postFinishedGoods(conn, { rateId: a.packing_rate_id, qty: done, date, reference: a.grn_no, userId, remarks: 'Asafoetida labelled', unitCost: r4(Number(a.unit_rate || 0) / per) || null });
    const [r] = await conn.query(
      `INSERT INTO jw_asa_label (grn_detail_id, entry_date, completed_qty, rejected_qty, material_qty, label_name, remarks, fg_stock_id, client_ref, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?)`, [lineId, date, done, rej, matQty, labelName, remarks, fgId, ref, userId]);
    await audit({ userId, action: 'CREATE', table: 'jw_asa_label', recordId: r.insertId, newValues: { grn_no: a.grn_no, completed: done, rejected: rej, material_qty: matQty }, ip }, conn);
    return { id: r.insertId, completed_qty: done, rejected_qty: rej };
  });
}

async function asaFinishedGoods() {
  const [rows] = await pool.query(
    `SELECT l.packing_rate_id FROM jw_asa_material l JOIN product_packing_rates r ON r.id = l.packing_rate_id
       JOIN product_master p ON p.id = r.product_id AND p.product_type = 'BOUGHT_OUT'
      UNION SELECT packing_rate_id FROM jw_asa_receipt`);
  const direct = await grnDirect();
  const [labels] = await pool.query(
    `SELECT COALESCE(m.packing_rate_id, a.packing_rate_id) AS rate_id, SUM(l.completed_qty) AS done, SUM(l.rejected_qty) AS rej
       FROM jw_asa_label l LEFT JOIN grn_details d ON d.id = l.grn_detail_id LEFT JOIN jw_asa_material m ON m.material_id = d.material_id
       LEFT JOIN jw_asa_receipt a ON a.id = l.receipt_id GROUP BY rate_id`);
  const pending = new Map();
  const { items } = await asaReceiptList();
  const [links] = await pool.query('SELECT d.id, m.packing_rate_id FROM grn_details d JOIN jw_asa_material m ON m.material_id = d.material_id');
  const rateOf = new Map(links.map((x) => [x.id, x.packing_rate_id]));
  items.forEach((x) => pending.set(rateOf.get(x.id), (pending.get(rateOf.get(x.id)) || 0) + x.pending_qty));
  const by = new Map(labels.map((x) => [x.rate_id, x]));
  return fgOf(rows, (id) => ({ received: Number((by.get(id) || {}).done || 0) + (direct.get(id) || 0), rejected: Number((by.get(id) || {}).rej || 0), pending_label: pending.get(id) || 0 }));
}

module.exports = {
  semiyaLookups, coverList, coverInward, issueList, issueCreate, receiptList, receiptCreate, balances, semiyaFinishedGoods,
  asaLookups, asaLinkSave, asaReceiptList, asaLabelCreate, asaFinishedGoods, semiyaLinkLookups, semiyaLinkSave, postFinishedGoods,
};