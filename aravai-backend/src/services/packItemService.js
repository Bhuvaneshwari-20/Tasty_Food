const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const h = require('../utils/productionHelpers');

const TYPES = ['COVER', 'BOUGHT_OUT'];
// a printed cover turns into a JOB_WORK product, a bought-out box is a BOUGHT_OUT product
const PRODUCT_TYPE_OF = { COVER: 'JOB_WORK', BOUGHT_OUT: 'BOUGHT_OUT' };
const PRODUCT_TYPE_LABEL = { JOB_WORK: 'Job Work', BOUGHT_OUT: 'Bought-out' };

async function list(q) {
  const args = [];
  let w = 'WHERE i.is_active = 1';
  const search = v.clean(q.search);
  if (search) { w += ' AND (i.item_name LIKE ? OR i.item_code LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [rows] = await pool.query(
    `SELECT i.id, i.item_code, i.item_name, i.item_type, i.unit, i.low_stock, i.product_id, i.packing_rate_id,
            pm.product_name, pr.packing_size_label,
            COALESCE(s.store_qty, 0) AS store_qty, COALESCE(s.vendor_qty, 0) AS vendor_qty
       FROM packing_items i
       LEFT JOIN (SELECT item_id,
                         SUM(CASE WHEN location = 'STORE'  THEN qty END) AS store_qty,
                         SUM(CASE WHEN location = 'VENDOR' THEN qty END) AS vendor_qty
                    FROM packing_stock_txn GROUP BY item_id) s ON s.item_id = i.id
       LEFT JOIN product_master pm ON pm.id = i.product_id
       LEFT JOIN product_packing_rates pr ON pr.id = i.packing_rate_id
       ${w} ORDER BY i.item_name`, args);
  return { items: rows.map((r) => ({ ...r, store_qty: Number(r.store_qty), vendor_qty: Number(r.vendor_qty) })) };
}

// The finished product + pack size the item turns into. Checks that it is the right kind of product,
// that the pack size belongs to it, and that no other item already uses the same pack size.
async function checkLink(db, itemType, productIdRaw, packIdRaw, ownItemId = 0) {
  const productId = v.toId(productIdRaw, 'product');
  const packId = v.toId(packIdRaw, 'pack size');
  const need = PRODUCT_TYPE_OF[itemType];
  const [pm] = await db.query('SELECT id, product_name, product_type, is_active FROM product_master WHERE id = ?', [productId]);
  if (!pm.length) throw new AppError('Product not found', 404);
  if (pm[0].product_type !== need) {
    throw new AppError(`${pm[0].product_name} is not a ${PRODUCT_TYPE_LABEL[need]} product. Select a ${PRODUCT_TYPE_LABEL[need]} product`, 409);
  }
  const [pr] = await db.query('SELECT id, packing_size_label FROM product_packing_rates WHERE id = ? AND product_id = ? AND is_active = 1', [packId, productId]);
  if (!pr.length) throw new AppError('Select a pack size of this product', 409);
  const [dup] = await db.query('SELECT item_name FROM packing_items WHERE packing_rate_id = ? AND is_active = 1 AND id <> ?', [packId, ownItemId]);
  if (dup.length) throw new AppError(`${pm[0].product_name} ${pr[0].packing_size_label} is already linked to ${dup[0].item_name}`, 409);
  return { product_id: productId, packing_rate_id: packId };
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
  if (!/^[A-Z]+$/.test(d.unit)) throw new AppError('Unit must be letters only, e.g. PCS or BOX');
  if (!d.item_code) throw new AppError('Enter the item code');
  if (!TYPES.includes(d.item_type)) throw new AppError('Select the item type');
  const link = await checkLink(pool, d.item_type, body.product_id, body.packing_rate_id);
  const [dup] = await pool.query('SELECT id FROM packing_items WHERE item_code = ?', [d.item_code]);
  if (dup.length) throw new AppError(`Item code ${d.item_code} already exists`, 409);
  const [r] = await pool.query(
    'INSERT INTO packing_items (item_code, item_name, item_type, unit, low_stock, product_id, packing_rate_id) VALUES (?,?,?,?,?,?,?)',
    [d.item_code, d.item_name, d.item_type, d.unit, d.low_stock, link.product_id, link.packing_rate_id]);
  await audit({ userId, action: 'CREATE', table: 'packing_items', recordId: r.insertId, newValues: { ...d, ...link }, ip });
  return { id: r.insertId, ...d, ...link };
}

// Edit an item: name, unit, low stock level and the product + pack size link. Code and type stay fixed.
async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'item');
  const name = String(body.item_name || '').trim().slice(0, 120);
  if (!name) throw new AppError('Enter the item name');
  const unit = String(body.unit || 'PCS').trim().toUpperCase().slice(0, 10) || 'PCS';
  if (!/^[A-Z]+$/.test(unit)) throw new AppError('Unit must be letters only, e.g. PCS or BOX');
  const low = v.clean(body.low_stock) ? v.intRange(body.low_stock, 'Low stock level', 0, 100000000) : 0;
  return withTransaction(async (conn) => {
    const [rows] = await conn.query('SELECT * FROM packing_items WHERE id = ? AND is_active = 1 FOR UPDATE', [id]);
    if (!rows.length) throw new AppError('Item not found', 404);
    const link = await checkLink(conn, rows[0].item_type, body.product_id, body.packing_rate_id, id);
    await conn.query('UPDATE packing_items SET item_name = ?, unit = ?, low_stock = ?, product_id = ?, packing_rate_id = ? WHERE id = ?',
      [name, unit, low, link.product_id, link.packing_rate_id, id]);
    await audit({ userId, action: 'UPDATE', table: 'packing_items', recordId: id, oldValues: rows[0],
      newValues: { item_name: name, unit, low_stock: low, ...link }, ip }, conn);
    return { id, item_name: name, unit, low_stock: low, ...link };
  });
}

// Stock coming into your store (later this will also be posted by the GRN)
async function receive(body, userId, ip) {
  const itemId = v.toId(body.item_id, 'item');
  const qty = v.intRange(body.qty, 'Quantity received', 1, 100000000, 0);
  if (!qty) throw new AppError('Enter the quantity received');
  const date = h.reqDate(body.txn_date, 'Date');
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const refNo = v.optStr(body.ref_no, 'PO / invoice / challan no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [it] = await conn.query('SELECT id, item_name FROM packing_items WHERE id = ? AND is_active = 1 FOR UPDATE', [itemId]);
    if (!it.length) throw new AppError('Item not found', 404);
    const [ven] = await conn.query("SELECT id, vendor_name FROM vendors WHERE id = ? AND status = 'ACTIVE'", [vendorId]);
    if (!ven.length) throw new AppError('Vendor not found or not active', 404);
    const party = ven[0].vendor_name;
    const [r] = await conn.query(
      `INSERT INTO packing_stock_txn (item_id, txn_date, txn_type, location, qty, party, vendor_id, ref_no, remarks, user_id)
       VALUES (?,?,'RECEIPT','STORE',?,?,?,?,?,?)`, [itemId, date, qty, party, vendorId, refNo, remarks, userId]);
    await audit({ userId, action: 'CREATE', table: 'packing_stock_txn', recordId: r.insertId,
      newValues: { item_id: itemId, qty, vendor_id: vendorId, ref_no: refNo }, ip }, conn);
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

// ---------- Seal printing ----------
// Entries + the covers that can be sealed (with their store stock)
async function sealList() {
  const [rows] = await pool.query(
    `SELECT s.id, s.seal_date, s.item_id, i.item_name, i.item_code, i.unit, s.sealed_qty, s.damaged_qty, s.remarks, u.full_name AS user_name
       FROM packing_seal_log s JOIN packing_items i ON i.id = s.item_id JOIN users u ON u.id = s.user_id
      ORDER BY s.id DESC LIMIT 300`);
  const all = (await list({})).items;
  return { items: rows, covers: all.filter((x) => x.item_type === 'COVER').map((x) => ({ id: x.id, item_name: x.item_name, item_code: x.item_code, unit: x.unit, store_qty: x.store_qty })) };
}

// Covers sealed by us. Damaged covers leave the store stock; sealed ones stay (they go out in Job Work Issue).
async function sealCreate(body, userId, ip) {
  const itemId = v.toId(body.item_id, 'item');
  const date = h.reqDate(body.seal_date, 'Date');
  const sealed = v.intRange(body.sealed_qty, 'Sealed quantity', 0, 100000000, 0);
  const damaged = v.intRange(body.damaged_qty, 'Damaged quantity', 0, 100000000, 0);
  if (sealed + damaged <= 0) throw new AppError('Enter the sealed quantity');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [it] = await conn.query('SELECT id, item_name, item_type FROM packing_items WHERE id = ? AND is_active = 1 FOR UPDATE', [itemId]);
    if (!it.length) throw new AppError('Item not found', 404);
    if (it[0].item_type !== 'COVER') throw new AppError('Seal printing is only for empty covers', 409);
    const [[st]] = await conn.query("SELECT COALESCE(SUM(qty), 0) AS q FROM packing_stock_txn WHERE item_id = ? AND location = 'STORE'", [itemId]);
    const store = Number(st.q);
    if (sealed + damaged > store) throw new AppError(`Only ${store} ${it[0].item_name} in store. Sealed + damaged cannot be more`, 409);
    const [r] = await conn.query(
      'INSERT INTO packing_seal_log (item_id, seal_date, sealed_qty, damaged_qty, remarks, user_id) VALUES (?,?,?,?,?,?)',
      [itemId, date, sealed, damaged, remarks, userId]);
    if (damaged > 0) {
      await conn.query(
        `INSERT INTO packing_stock_txn (item_id, txn_date, txn_type, location, qty, ref_no, remarks, user_id)
         VALUES (?,?,'SEAL_DAMAGE','STORE',?,?,?,?)`, [itemId, date, -damaged, `SEAL-${r.insertId}`, remarks, userId]);
    }
    await audit({ userId, action: 'CREATE', table: 'packing_seal_log', recordId: r.insertId, newValues: { item_id: itemId, sealed, damaged }, ip }, conn);
    return { id: r.insertId, item_name: it[0].item_name, sealed_qty: sealed, damaged_qty: damaged };
  });
}

module.exports = { list, create, update, receive, history, sealList, sealCreate };
