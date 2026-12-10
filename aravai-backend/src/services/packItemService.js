const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const h = require('../utils/productionHelpers');

const TYPES = ['COVER', 'BOUGHT_OUT'];

async function list(q) {
  const args = [];
  let w = 'WHERE i.is_active = 1';
  const search = v.clean(q.search);
  if (search) { w += ' AND (i.item_name LIKE ? OR i.item_code LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [rows] = await pool.query(
    `SELECT i.id, i.item_code, i.item_name, i.item_type, i.unit, i.low_stock,
            COALESCE(SUM(CASE WHEN t.location = 'STORE'  THEN t.qty END), 0) AS store_qty,
            COALESCE(SUM(CASE WHEN t.location = 'VENDOR' THEN t.qty END), 0) AS vendor_qty
       FROM packing_items i LEFT JOIN packing_stock_txn t ON t.item_id = i.id
       ${w} GROUP BY i.id ORDER BY i.item_name`, args);
  return { items: rows.map((r) => ({ ...r, store_qty: Number(r.store_qty), vendor_qty: Number(r.vendor_qty) })) };
}

async function create(body, userId, ip) {
  const d = {
    item_name: String(body.item_name || '').trim().slice(0, 120),
    item_code: String(body.item_code || '').trim().toUpperCase(),
    item_type: String(body.item_type || '').toUpperCase(),
    unit: String(body.unit || 'PCS').trim().toUpperCase().slice(0, 10) || 'PCS',
    low_stock: v.clean(body.low_stock) ? v.intRange(body.low_stock, 'Low stock level', 0, 100000000) : 0
  };
  if (!d.item_name) throw new AppError('Enter the item name');
  if (!d.item_code) throw new AppError('Enter the item code');
  if (!TYPES.includes(d.item_type)) throw new AppError('Select the item type');
  const [dup] = await pool.query('SELECT id FROM packing_items WHERE item_code = ?', [d.item_code]);
  if (dup.length) throw new AppError(`Item code ${d.item_code} already exists`, 409);
  const [r] = await pool.query(
    'INSERT INTO packing_items (item_code, item_name, item_type, unit, low_stock) VALUES (?,?,?,?,?)',
    [d.item_code, d.item_name, d.item_type, d.unit, d.low_stock]);
  await audit({ userId, action: 'CREATE', table: 'packing_items', recordId: r.insertId, newValues: d, ip });
  return { id: r.insertId, ...d };
}

// Stock coming into your store (later this will also be posted by the GRN)
async function receive(body, userId, ip) {
  const itemId = v.toId(body.item_id, 'item');
  const qty = v.intRange(body.qty, 'Quantity received', 1, 100000000);
  const date = h.reqDate(body.txn_date, 'Date');
  const party = v.optStr(body.party, 'Vendor', 120);
  const refNo = v.optStr(body.ref_no, 'Invoice / challan no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [it] = await conn.query('SELECT id, item_name FROM packing_items WHERE id = ? AND is_active = 1 FOR UPDATE', [itemId]);
    if (!it.length) throw new AppError('Item not found', 404);
    const [r] = await conn.query(
      `INSERT INTO packing_stock_txn (item_id, txn_date, txn_type, location, qty, party, ref_no, remarks, user_id)
       VALUES (?,?,'RECEIPT','STORE',?,?,?,?,?)`, [itemId, date, qty, party, refNo, remarks, userId]);
    await audit({ userId, action: 'CREATE', table: 'packing_stock_txn', recordId: r.insertId,
      newValues: { item_id: itemId, qty, party, ref_no: refNo }, ip }, conn);
    return { id: r.insertId, item_name: it[0].item_name, qty };
  });
}

// stock history of one item
async function history(idRaw) {
  const id = v.toId(idRaw, 'item');
  const [rows] = await pool.query(
    `SELECT t.id, t.txn_date, t.txn_type, t.location, t.qty, t.party, t.ref_no, t.remarks, u.full_name AS user_name
       FROM packing_stock_txn t JOIN users u ON u.id = t.user_id WHERE t.item_id = ? ORDER BY t.id DESC LIMIT 100`, [id]);
  return { items: rows };
}

module.exports = { list, create, receive, history };