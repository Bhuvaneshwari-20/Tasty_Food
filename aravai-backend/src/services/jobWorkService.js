const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const stock = require('./stockService');

const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;

// A cover is a material whose name or category contains the word "cover" (e.g. "semiya cover"). Only covers are used in Seal Printing and Send to Vendor.
const COVER_SQL = "(m.material_name LIKE '%cover%' OR c.category_name LIKE '%cover%')";
async function assertCover(db, materialId) {
  const [r] = await db.query(`SELECT m.id FROM materials m JOIN material_categories c ON c.id = m.category_id WHERE m.id = ? AND ${COVER_SQL}`, [materialId]);
  if (!r.length) throw new AppError('Only a cover material can be used here. Select a cover, for example semiya cover', 409);
}

// Dropdowns for the three forms
async function lookups() {
  // sealed_available = covers sealed by us and not yet sent to a vendor (+ unused covers that came back)
  const [materials] = await pool.query(
    `SELECT m.id, m.material_code, m.material_name, m.unit, m.current_stock,
            (COALESCE((SELECT SUM(s.sealed_qty) FROM jw_seal s WHERE s.material_id = m.id), 0)
             - COALESCE((SELECT SUM(i.qty) FROM jw_issue i WHERE i.material_id = m.id), 0)
             + COALESCE((SELECT SUM(t.covers_returned) FROM jw_receipt t JOIN jw_issue x ON x.id = t.issue_id WHERE x.material_id = m.id), 0)) AS sealed_available
       FROM materials m JOIN material_categories c ON c.id = m.category_id
      WHERE m.is_active = 1 AND ${COVER_SQL} ORDER BY m.material_name`);
  const [vendors] = await pool.query("SELECT id, vendor_name FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name");
  const [packs] = await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, p.product_name, p.product_type
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1
      ORDER BY (p.product_type = 'MANUFACTURED'), p.product_name, r.weight_grams`);
  return {
    materials: materials.map((m) => ({ ...m, current_stock: Number(m.current_stock), sealed_available: Math.max(r3(m.sealed_available), 0) })),
    vendors, packs,
  };
}

// Covers that are sealed and still with us (sealed - sent to vendors + unused covers that came back). Only these can be sent to a vendor.
async function sealedAvailable(db, materialId) {
  const [[s]] = await db.query('SELECT COALESCE(SUM(sealed_qty), 0) AS q FROM jw_seal WHERE material_id = ?', [materialId]);
  const [[i]] = await db.query('SELECT COALESCE(SUM(qty), 0) AS q FROM jw_issue WHERE material_id = ?', [materialId]);
  const [[r]] = await db.query('SELECT COALESCE(SUM(t.covers_returned), 0) AS q FROM jw_receipt t JOIN jw_issue x ON x.id = t.issue_id WHERE x.material_id = ?', [materialId]);
  return Math.max(r3(Number(s.q) - Number(i.q) + Number(r.q)), 0);
}

/* ---------- 1. Seal printing (covers sealed by us) ---------- */
async function sealList() {
  const [rows] = await pool.query(
    `SELECT s.id, s.seal_date, s.material_id, m.material_name, m.material_code, m.unit, s.sealed_qty, s.damaged_qty, s.remarks, u.full_name AS user_name
       FROM jw_seal s JOIN materials m ON m.id = s.material_id JOIN users u ON u.id = s.user_id
      ORDER BY s.id DESC LIMIT 300`);
  return { items: rows };
}

// Damaged covers leave the material stock. Sealed covers stay in stock until they are sent to the vendor.
async function sealCreate(body, userId, ip) {
  const materialId = v.toId(body.material_id, 'cover');
  const date = v.date(body.seal_date, 'Date');
  const sealed = v.intRange(body.sealed_qty, 'Sealed quantity', 0, 100000000, 0);
  const damaged = v.intRange(body.damaged_qty, 'Damaged quantity', 0, 100000000, 0);
  if (sealed + damaged <= 0) throw new AppError('Enter the sealed quantity');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [mm] = await conn.query('SELECT id, material_name, unit, current_stock, is_active FROM materials WHERE id = ? FOR UPDATE', [materialId]);
    if (!mm.length) throw new AppError('Cover not found', 404);
    await assertCover(conn, materialId);
    if (!mm[0].is_active) throw new AppError(`${mm[0].material_name} is inactive`);
    const have = Number(mm[0].current_stock);
    const unsealed = Math.max(r3(have - await sealedAvailable(conn, materialId)), 0); // covers in stock that are not sealed yet
    if (sealed + damaged > unsealed) throw new AppError(`Only ${unsealed} ${mm[0].unit} of ${mm[0].material_name} are left to seal (the rest are already sealed). Sealed + damaged cannot be more`, 409);
    const [r] = await conn.query('INSERT INTO jw_seal (material_id, seal_date, sealed_qty, damaged_qty, remarks, user_id) VALUES (?,?,?,?,?,?)',
      [materialId, date, sealed, damaged, remarks, userId]);
    if (damaged > 0) {
      await stock.postTxn(conn, { material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty: damaged, txn_date: date, issue_type: 'WASTAGE',
        purpose: 'Seal printing: damaged covers', reference_type: 'MANUAL', reference_no: `SEAL-${r.insertId}`, entered_by: userId, remarks });
    }
    await audit({ userId, action: 'CREATE', table: 'jw_seal', recordId: r.insertId, newValues: { material_id: materialId, sealed, damaged }, ip }, conn);
    return { id: r.insertId, material_name: mm[0].material_name, sealed_qty: sealed, damaged_qty: damaged };
  });
}

/* ---------- 2. Send to vendor (job work issue) ---------- */
const ISSUE_SELECT = `
  SELECT i.id, i.issue_no, i.issue_date, i.vendor_id, ven.vendor_name, i.material_id, m.material_name, m.material_code, m.unit, i.qty,
         i.packing_rate_id, CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, i.reference_no, i.remarks, i.status,
         COALESCE(x.goods, 0) AS goods_qty, COALESCE(x.ret, 0) AS returned_qty, COALESCE(x.dmg, 0) AS damaged_qty, u.full_name AS user_name
    FROM jw_issue i
    JOIN vendors ven ON ven.id = i.vendor_id
    JOIN materials m ON m.id = i.material_id
    JOIN users u ON u.id = i.user_id
    LEFT JOIN product_packing_rates r ON r.id = i.packing_rate_id
    LEFT JOIN product_master p ON p.id = r.product_id
    LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS goods, SUM(covers_returned) AS ret, SUM(covers_damaged) AS dmg FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id`;

// 1 cover = 1 packet: what is still with the vendor = sent - packets received - covers returned - covers damaged
const withBalance = (r) => ({
  ...r, qty: Number(r.qty), goods_qty: Number(r.goods_qty), returned_qty: Number(r.returned_qty), damaged_qty: Number(r.damaged_qty),
  balance: Math.max(r3(Number(r.qty) - Number(r.goods_qty) - Number(r.returned_qty) - Number(r.damaged_qty)), 0),
});

async function issueList() {
  const [rows] = await pool.query(`${ISSUE_SELECT} ORDER BY i.id DESC LIMIT 300`);
  return { items: rows.map(withBalance) };
}

async function issueCreate(body, userId, ip) {
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const materialId = v.toId(body.material_id, 'cover');
  const qty = v.positive(body.quantity, 'Quantity');
  const date = v.date(body.issue_date, 'Date');
  const rateId = v.clean(body.packing_rate_id) ? v.toId(body.packing_rate_id, 'pack size') : null;
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [ven] = await conn.query('SELECT id, vendor_name, status FROM vendors WHERE id = ?', [vendorId]);
    if (!ven.length) throw new AppError('Vendor not found', 404);
    if (ven[0].status !== 'ACTIVE') throw new AppError(`Vendor ${ven[0].vendor_name} is ${String(ven[0].status).toLowerCase()}`);
    if (rateId) {
      const [pr] = await conn.query('SELECT id FROM product_packing_rates WHERE id = ? AND is_active = 1', [rateId]);
      if (!pr.length) throw new AppError('Pack size not found', 404);
    }
    const [mm] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ? FOR UPDATE', [materialId]);
    if (!mm.length) throw new AppError('Cover not found', 404);
    await assertCover(conn, materialId);
    const ready = await sealedAvailable(conn, materialId);
    if (qty > ready) throw new AppError(`Only ${ready} sealed ${mm[0].material_name} ${ready === 1 ? 'is' : 'are'} ready to send. Do Seal Printing first`, 409);
    const [r] = await conn.query(
      'INSERT INTO jw_issue (issue_date, vendor_id, material_id, qty, packing_rate_id, reference_no, remarks, user_id) VALUES (?,?,?,?,?,?,?,?)',
      [date, vendorId, materialId, qty, rateId, refNo, remarks, userId]);
    const issueNo = `JW-${String(r.insertId).padStart(4, '0')}`;
    await conn.query('UPDATE jw_issue SET issue_no = ? WHERE id = ?', [issueNo, r.insertId]);
    // the covers leave the material stock (checks the balance)
    const res = await stock.postTxn(conn, { material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty, txn_date: date, issue_type: 'OTHER',
      purpose: `Job work: sent to ${ven[0].vendor_name}`, reference_type: 'MANUAL', reference_no: issueNo, entered_by: userId, remarks });
    await audit({ userId, action: 'CREATE', table: 'jw_issue', recordId: r.insertId, newValues: { issue_no: issueNo, vendor_id: vendorId, material_id: materialId, qty }, ip }, conn);
    return { id: r.insertId, issue_no: issueNo, vendor_name: ven[0].vendor_name, material_name: res.material_name, qty, closing_stock: res.closing_stock };
  });
}

/* ---------- 3. Receive goods (adds the finished packets to Finished Goods stock) ---------- */
async function receiptList() {
  const [rows] = await pool.query(
    `SELECT t.id, t.receipt_date, t.issue_id, i.issue_no, ven.vendor_name, m.material_name, m.unit, t.goods_qty, t.covers_returned, t.covers_damaged,
            t.unit_cost, t.goods_weight, CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, t.reference_no, t.remarks, u.full_name AS user_name
       FROM jw_receipt t
       JOIN jw_issue i ON i.id = t.issue_id JOIN vendors ven ON ven.id = i.vendor_id JOIN materials m ON m.id = i.material_id JOIN users u ON u.id = t.user_id
       LEFT JOIN product_packing_rates r ON r.id = t.packing_rate_id LEFT JOIN product_master p ON p.id = r.product_id
      ORDER BY t.id DESC LIMIT 300`);
  return { items: rows.map((x) => ({ ...x, goods_weight: x.goods_weight == null ? null : Number(x.goods_weight), goods_qty: Number(x.goods_qty), covers_returned: Number(x.covers_returned), covers_damaged: Number(x.covers_damaged) })) };
}

async function receiptCreate(body, userId, ip) {
  const issueId = v.toId(body.issue_id, 'job work issue');
  const date = v.date(body.receipt_date, 'Date');
  const goods = v.intRange(body.goods_qty, 'Goods received', 0, 100000000, 0);
  const returned = v.num(body.covers_returned, 'Covers returned');
  const damaged = v.num(body.covers_damaged, 'Covers damaged');
  const unitCost = v.num(body.unit_cost, 'Cost per packet', { max: 1000000, decimals: 4 });
  const weight = v.clean(body.goods_weight) ? v.positive(body.goods_weight, 'Weight (kg)', { max: 10000000, decimals: 3 }) : null;   // weighed on receipt, optional
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const closeIt = body.close_issue === true || body.close_issue === 'true';
  if (goods + returned + damaged <= 0 && !closeIt) throw new AppError('Enter the goods received');
  return withTransaction(async (conn) => {
    const [iss] = await conn.query('SELECT * FROM jw_issue WHERE id = ? FOR UPDATE', [issueId]);
    if (!iss.length) throw new AppError('Job work entry not found', 404);
    const is = iss[0];
    if (is.status !== 'OPEN') throw new AppError(`${is.issue_no} is already closed`, 409);
    const [[sum]] = await conn.query(
      'SELECT COALESCE(SUM(goods_qty),0) AS g, COALESCE(SUM(covers_returned),0) AS r, COALESCE(SUM(covers_damaged),0) AS d FROM jw_receipt WHERE issue_id = ?', [issueId]);
    const balance = r3(Number(is.qty) - Number(sum.g) - Number(sum.r) - Number(sum.d));
    const incoming = r3(goods + returned + damaged);
    if (incoming > balance + 0.0005) throw new AppError(`Only ${balance} are still with the vendor. Goods + returned + damaged cannot be more`, 409);

    // finished packets -> Finished Goods stock
    let rateId = null; let fgId = null;
    if (goods > 0) {
      rateId = v.clean(body.packing_rate_id) ? v.toId(body.packing_rate_id, 'pack size') : is.packing_rate_id;
      if (!rateId) throw new AppError('Select the product pack size that came back');
      const [[rate]] = await conn.query('SELECT id, product_id, sku_code, is_active FROM product_packing_rates WHERE id = ?', [rateId]);
      if (!rate) throw new AppError('Pack size not found', 404);
      if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
      const [fg] = await conn.query(
        `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock, unit_cost, remarks)
         VALUES (?,?,NULL,0,?,?,?,?,?)`, [rate.product_id, rateId, goods, goods, goods, unitCost || null, `Job work ${is.issue_no}`]);
      fgId = fg.insertId;
      await conn.query(
        `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, entered_by, remarks)
         VALUES (?,?,'INWARD',?,?,?,?)`, [fgId, date, goods, is.issue_no, userId, `Job work receipt${remarks ? `: ${remarks}` : ''}`.slice(0, 255)]);
    }
    // unused covers come back into the material stock
    if (returned > 0) {
      await stock.postTxn(conn, { material_id: is.material_id, direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: returned, txn_date: date,
        purpose: `Job work: covers returned (${is.issue_no})`, reference_type: 'MANUAL', reference_no: is.issue_no, entered_by: userId, remarks });
    }
    const [r] = await conn.query(
      `INSERT INTO jw_receipt (issue_id, receipt_date, goods_qty, goods_weight, packing_rate_id, unit_cost, covers_returned, covers_damaged, reference_no, remarks, fg_stock_id, user_id)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [issueId, date, goods, weight, rateId, unitCost || null, returned, damaged, refNo, remarks, fgId, userId]);
    const left = r3(balance - incoming);
    if (left <= 0.0005 || closeIt) await conn.query("UPDATE jw_issue SET status = 'CLOSED' WHERE id = ?", [issueId]);
    await audit({ userId, action: 'CREATE', table: 'jw_receipt', recordId: r.insertId, newValues: { issue_no: is.issue_no, goods, returned, damaged, closed: left <= 0.0005 || closeIt }, ip }, conn);
    return { id: r.insertId, issue_no: is.issue_no, goods_qty: goods, balance: left <= 0.0005 || closeIt ? 0 : left, closed: left <= 0.0005 || closeIt };
  });
}

// Object.assign keeps the same exports object, so a file that loads this one in a circular require still gets every function
Object.assign(module.exports, { lookups, sealList, sealCreate, issueList, issueCreate, receiptList, receiptCreate });