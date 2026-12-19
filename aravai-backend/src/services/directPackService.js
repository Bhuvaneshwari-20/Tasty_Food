// Direct Packing: purchased material that is already in its final form (e.g. Turmeric Powder) is packed straight into Finished Goods,
// without Batching / Grinding / Blending:  PO -> GRN -> Raw Material Lab Test -> Quality Engineer approval -> Direct Packing -> Finished Goods.
// An ADDITIONAL production option: the normal Batching -> Packing flow is not touched.
//
// Rules (all checked here, inside one transaction):
//   * only materials set up for it (direct_pack_materials, chosen by an admin) - nothing is eligible by default
//   * only GRN stock lots whose raw material lab test was accepted (stock_lots.po_approved = 1, the same rule Batching uses) and approved
//     (new tests: approved by the Quality Engineer; tests from before the approval workflow: PASS)
//   * the pack size must belong to the product the material is set up for
//   * the lot must still hold the quantity; stock is taken out ONCE (material stock + the lot), packets go into Finished Goods ONCE
//   * the same request sent twice (request_key) returns the first packing instead of packing again
const { pool, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const { audit } = require('../utils/audit');
const { nextNumber } = require('../utils/numbering');
const stock = require('./stockService');
const jobWork = require('./jobWorkProcessService');
const h = require('../utils/productionHelpers');

const EPS = 0.0005;
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
// grams in one stock unit of the material
function gramsPerUnit(unit, name) {
  const u = String(unit || '').trim().toUpperCase();
  if (['KG', 'KGS', 'KILOGRAM', 'KILOGRAMS'].includes(u)) return 1000;
  if (['G', 'GM', 'GMS', 'GRAM', 'GRAMS'].includes(u)) return 1;
  throw new AppError(`${name} is stocked in ${unit || 'no unit'}. Direct Packing needs the material in KG or grams`, 409);
}
// the lab test of a lot is approved: new workflow = approved by the Quality Engineer; older tests = PASS (their old rule)
const testOk = (t) => !!t && t.result === 'PASS' && (t.submit_state == null || (t.approved_at && Number(t.qc_approved_qty) > 0));

/* ---------------- configuration: which material may be packed directly, as which product ---------------- */
async function config() {
  const [rows] = await pool.query(
    `SELECT c.material_id, c.product_id, c.is_active, m.material_code, m.material_name, m.unit, p.product_name, u.full_name AS updated_by_name, c.updated_at
       FROM direct_pack_materials c JOIN materials m ON m.id = c.material_id JOIN product_master p ON p.id = c.product_id
       LEFT JOIN users u ON u.id = c.updated_by ORDER BY m.material_name`);
  const [materials] = await pool.query(
    "SELECT id, material_code, material_name, unit FROM materials WHERE is_active = 1 AND (material_type IS NULL OR material_type <> 'COVER') ORDER BY material_name");
  const [products] = await pool.query(
    `SELECT p.id, p.product_name FROM product_master p WHERE EXISTS (SELECT 1 FROM product_packing_rates r WHERE r.product_id = p.id AND r.is_active = 1)
      ORDER BY p.product_name`);
  return { items: rows.map((r) => ({ ...r, is_active: !!Number(r.is_active) })), materials, products };
}

async function setConfig(materialIdRaw, body, userId, ip) {
  const materialId = v.toId(materialIdRaw, 'material');
  const active = body.is_active === undefined ? true : !!v.toBool(body.is_active);
  return withTransaction(async (conn) => {
    const [[m]] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ?', [materialId]);
    if (!m) throw new AppError('Material not found', 404);
    const [[old]] = await conn.query('SELECT * FROM direct_pack_materials WHERE material_id = ? FOR UPDATE', [materialId]);
    let productId = body.product_id !== undefined && body.product_id !== null && body.product_id !== '' ? v.toId(body.product_id, 'product') : (old ? old.product_id : null);
    if (!productId) throw new AppError('Select the product this material is packed as');
    const [[p]] = await conn.query('SELECT id, product_name FROM product_master WHERE id = ?', [productId]);
    if (!p) throw new AppError('Product not found', 404);
    if (active) gramsPerUnit(m.unit, m.material_name);
    await conn.query(
      `INSERT INTO direct_pack_materials (material_id, product_id, is_active, updated_by) VALUES (?,?,?,?)
       ON DUPLICATE KEY UPDATE product_id = VALUES(product_id), is_active = VALUES(is_active), updated_by = VALUES(updated_by)`,
      [materialId, productId, active ? 1 : 0, userId]);
    await audit({ userId, action: old ? 'UPDATE' : 'CREATE', table: 'direct_pack_materials', recordId: materialId,
      oldValues: old || null, newValues: { product_id: productId, is_active: active }, ip }, conn);
    productId = p.id;
    return { material_id: materialId, product_id: productId, product_name: p.product_name, is_active: active };
  });
}

/* ---------------- what can be packed: lots with traceability, pack sizes, covers ---------------- */
const LOTS_SQL = `
  SELECT l.id, l.lot_no, l.remaining_qty, l.initial_qty, l.po_approved, l.lab_test_id, l.grn_detail_id, g.grn_no, DATE_FORMAT(g.grn_date, '%Y-%m-%d') AS grn_date,
         po.id AS po_id, po.po_number, t.test_no, t.result, t.submit_state, t.approved_at, t.qc_approved_qty, au.full_name AS approved_by,
         (SELECT GROUP_CONCAT(c.ref_code ORDER BY c.id SEPARATOR ', ') FROM lab_test_components c WHERE c.test_id = l.lab_test_id AND c.ref_code IS NOT NULL) AS ref_codes
    FROM stock_lots l
    JOIN grn_details d ON d.id = l.grn_detail_id
    JOIN grn_master g ON g.id = d.grn_id AND g.status = 'POSTED'
    LEFT JOIN purchase_order_master po ON po.id = g.po_id
    LEFT JOIN lab_tests t ON t.id = l.lab_test_id
    LEFT JOIN users au ON au.id = t.approved_by`;

async function eligible(materialIdRaw) {
  const materialId = v.toId(materialIdRaw, 'material');
  const [[c]] = await pool.query(
    `SELECT c.*, m.material_name, m.material_code, m.unit, m.current_stock, p.product_name FROM direct_pack_materials c
       JOIN materials m ON m.id = c.material_id JOIN product_master p ON p.id = c.product_id WHERE c.material_id = ?`, [materialId]);
  if (!c || !Number(c.is_active)) throw new AppError('This material is not set up for Direct Packing', 409);
  const [lots] = await pool.query(`${LOTS_SQL}
     WHERE l.material_id = ? AND l.source = 'GRN' AND l.status = 'ACTIVE' AND l.remaining_qty > 0 ORDER BY l.id`, [materialId]);
  const [sizes] = await pool.query(
    'SELECT id, sku_code, packing_size_label, weight_grams, cover_material_id FROM product_packing_rates WHERE product_id = ? AND is_active = 1 ORDER BY weight_grams', [c.product_id]);
  const [covers] = await pool.query("SELECT id, material_name, cover_pcs FROM materials WHERE material_type = 'COVER' AND is_active = 1 ORDER BY material_name");
  return {
    material: { id: materialId, material_name: c.material_name, material_code: c.material_code, unit: c.unit, current_stock: Number(c.current_stock) },
    product: { id: c.product_id, product_name: c.product_name },
    // every GRN lot is listed; only approved ones can be chosen (the reason is shown for the others)
    lots: lots.map((l) => {
      const ok = Number(l.po_approved) === 1 && testOk(l);
      return { ...l, remaining_qty: Number(l.remaining_qty), eligible: ok && !!l.lab_test_id,
        reason: !l.lab_test_id ? 'No approved raw material lab test for this lot'
          : ok ? null : l.result !== 'PASS' ? `Lab test ${l.test_no} is ${String(l.result || 'pending').replace(/_/g, ' ').toLowerCase()}`
            : 'Lab test is waiting for Quality Engineer approval' };
    }),
    sizes: sizes.map((s) => ({ ...s, weight_grams: Number(s.weight_grams) })),
    covers: covers.map((x) => ({ ...x, cover_pcs: Number(x.cover_pcs || 0) })),
  };
}

/* ---------------- pack ---------------- */
async function create(body, userId, ip) {
  const materialId = v.toId(body.material_id, 'material');
  const lotId = v.toId(body.stock_lot_id, 'stock lot');
  const rateId = v.toId(body.packing_rate_id, 'pack size');
  const total = v.intRange(body.total_packs, 'Number of packs', 1, 10000000);
  const rejected = body.rejected_packs === undefined || body.rejected_packs === '' || body.rejected_packs === null ? 0 : v.intRange(body.rejected_packs, 'Rejected packs', 0, total);
  const wastage = body.cover_wastage === undefined || body.cover_wastage === '' || body.cover_wastage === null ? 0 : v.intRange(body.cover_wastage, 'Wasted covers', 0, 10000000);
  const coverId = body.cover_material_id ? v.toId(body.cover_material_id, 'cover') : null;
  const date = v.date(body.pack_date);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const key = body.request_key ? String(body.request_key).slice(0, 64) : null;
  const accepted = total - rejected;

  return withTransaction(async (conn) => {
    if (key) {   // pressed twice / sent again: the first packing stands, nothing is taken out again
      const [[dup]] = await conn.query('SELECT id FROM direct_packings WHERE request_key = ?', [key]);
      if (dup) return get(dup.id, conn);
    }
    const [[cfg]] = await conn.query('SELECT * FROM direct_pack_materials WHERE material_id = ? FOR UPDATE', [materialId]);
    if (!cfg || !Number(cfg.is_active)) throw new AppError('This material is not set up for Direct Packing', 409);
    const [[m]] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ?', [materialId]);
    const perUnitG = gramsPerUnit(m.unit, m.material_name);
    const [[rate]] = await conn.query('SELECT * FROM product_packing_rates WHERE id = ? AND is_active = 1', [rateId]);
    if (!rate) throw new AppError('Selected pack size does not exist or is inactive');
    if (Number(rate.product_id) !== Number(cfg.product_id)) throw new AppError('Selected pack size belongs to a different product than this material is set up for');

    const [[lot]] = await conn.query('SELECT * FROM stock_lots WHERE id = ? FOR UPDATE', [lotId]);
    if (!lot || Number(lot.material_id) !== materialId) throw new AppError('Stock lot not found for this material', 404);
    if (lot.source !== 'GRN' || !lot.grn_detail_id) throw new AppError(`Lot ${lot.lot_no} did not come from a GRN. Only purchased, lab-approved stock can be packed directly`, 409);
    if (lot.status !== 'ACTIVE') throw new AppError(`Lot ${lot.lot_no} is closed`, 409);
    const [[tr]] = await conn.query(`${LOTS_SQL} WHERE l.id = ?`, [lotId]);
    if (Number(lot.po_approved) !== 1 || !lot.lab_test_id || !testOk(tr)) {
      throw new AppError(`Lot ${lot.lot_no}: its raw material lab test is not approved${tr && tr.test_no ? ` (${tr.test_no})` : ''}. Unapproved or rejected material cannot be packed`, 409);
    }
    const qty = r3((total * Number(rate.weight_grams)) / perUnitG);   // stock unit
    if (qty > Number(lot.remaining_qty) + EPS) {
      throw new AppError(`Lot ${lot.lot_no} has ${r3(lot.remaining_qty)} ${m.unit} left; ${total} x ${rate.sku_code} needs ${qty} ${m.unit}`, 409);
    }

    const no = await nextNumber(conn, 'DPACK');
    // 1) raw material out of stock (material stock + this lot), once
    const txn = await stock.postTxn(conn, {
      material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty, txn_date: date, issue_type: 'PRODUCTION', purpose: `Direct packing ${no}`,
      reference_type: 'DIRECT_PACK', reference_no: no, po_id: tr.po_id || null, grn_no: tr.grn_no || null, entered_by: userId, skip_lot_sync: true,
      remarks: `Direct packing ${no}: ${total} x ${rate.sku_code} from lot ${lot.lot_no}`,
    });
    const left = r3(Number(lot.remaining_qty) - qty);
    await conn.query('UPDATE stock_lots SET remaining_qty = ?, status = ? WHERE id = ?', [Math.max(left, 0), left <= EPS ? 'CLOSED' : 'ACTIVE', lot.id]);

    // 2) covers (same rule as Packing: packets made + wasted covers)
    let coverPcs = null;
    const coverMaterialId = coverId || rate.cover_material_id || null;
    if (coverMaterialId) {
      const used = await h.issueCover(conn, { materialId: coverMaterialId, pcs: total + wastage, date, batch: { id: null, batch_no: no }, userId,
        purpose: `Direct packing ${no} (${total} packets + ${wastage} wasted covers)` });
      coverPcs = used.pcs;
    } else {
      const [[cv]] = await conn.query("SELECT COUNT(*) AS n FROM materials WHERE material_type = 'COVER' AND unit = 'KG' AND is_active = 1");
      if (Number(cv.n) > 0) throw new AppError(`Select the cover used for ${rate.sku_code}`);
    }

    // 3) accepted packets into Finished Goods, once (cost per packet = cost of the powder used / accepted packets)
    const unitCost = accepted > 0 && txn.unit_cost ? Math.round(((Number(txn.unit_cost) * qty) / accepted) * 10000) / 10000 : null;
    const fgId = accepted > 0 ? await jobWork.postFinishedGoods(conn, { rateId: rate.id, qty: accepted, date, reference: no, userId, unitCost,
      remarks: `Direct packing ${no} · lot ${lot.lot_no}${tr.grn_no ? ` · GRN ${tr.grn_no}` : ''}${tr.po_number ? ` · PO ${tr.po_number}` : ''}` }) : null;

    let id;
    try {
      const [r] = await conn.query(
        `INSERT INTO direct_packings (pack_no, pack_date, material_id, product_id, packing_rate_id, stock_lot_id, grn_detail_id, grn_no, po_id, po_number,
           lab_test_id, lab_test_no, lab_ref_codes, pack_weight_g, total_packs, rejected_packs, accepted_packs, qty_used, stock_unit, stock_txn_id,
           fg_stock_id, unit_cost, cover_material_id, cover_pcs_used, request_key, remarks, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [no, date, materialId, cfg.product_id, rate.id, lot.id, lot.grn_detail_id, tr.grn_no || null, tr.po_id || null, tr.po_number || null,
          lot.lab_test_id, tr.test_no || null, tr.ref_codes ? String(tr.ref_codes).slice(0, 255) : null, Number(rate.weight_grams), total, rejected, accepted,
          qty, m.unit, txn.txn_id, fgId, unitCost, coverMaterialId, coverPcs, key, remarks, userId]);
      id = r.insertId;
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY' && key) throw new AppError('This packing was already saved. Reload the list', 409);
      throw e;
    }
    await audit({ userId, action: 'CREATE', table: 'direct_packings', recordId: id,
      newValues: { pack_no: no, lot: lot.lot_no, sku: rate.sku_code, total, rejected, qty, unit: m.unit, fg_stock_id: fgId }, ip }, conn);
    return get(id, conn);
  });
}

const VIEW = `
  SELECT d.*, DATE_FORMAT(d.pack_date, '%Y-%m-%d') AS pack_date, m.material_code, m.material_name, p.product_name, r.sku_code, r.packing_size_label,
         l.lot_no, u.full_name AS created_by_name
    FROM direct_packings d JOIN materials m ON m.id = d.material_id JOIN product_master p ON p.id = d.product_id
    JOIN product_packing_rates r ON r.id = d.packing_rate_id JOIN stock_lots l ON l.id = d.stock_lot_id LEFT JOIN users u ON u.id = d.created_by`;
async function get(idRaw, db = pool) {
  const [[r]] = await db.query(`${VIEW} WHERE d.id = ?`, [v.toId(idRaw, 'direct packing')]);
  if (!r) throw new AppError('Direct packing not found', 404);
  return r;
}
async function list(q = {}) {
  const where = []; const args = [];
  if (q.material_id) { where.push('d.material_id = ?'); args.push(v.toId(q.material_id, 'material')); }
  if (q.from) { where.push('d.pack_date >= ?'); args.push(v.date(q.from)); }
  if (q.to) { where.push('d.pack_date <= ?'); args.push(v.date(q.to)); }
  const [rows] = await pool.query(`${VIEW} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY d.id DESC LIMIT 500`, args);
  return rows;
}

module.exports = { config, setConfig, eligible, create, list, get, gramsPerUnit, testOk };
