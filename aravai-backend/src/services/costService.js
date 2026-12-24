// Costing for the profit report.
//   Raw material: moving average purchase cost (materials.avg_cost, excl. GST) kept by stockService.postTxn.
//     A GRN brings in its PO rate (taxable value per unit). Stock without a known cost falls back to materials.purchase_rate.
//   Batch material cost = cost of the raw material issued to the batch (Batching / extra material) minus what was returned.
//   Cost of one packet  = batch material cost per kg of good packed powder x pack kg  +  pouch cost + packing (production) rate per packet.
//     Wastage and rejected packets are absorbed: the cost is spread over the GOOD packed kg only.
//   Opening finished-goods stock (entered by hand) carries its own unit cost.
const { pool } = require('../config/db');
const { r4, packKg } = require('../utils/salesCommon');

const COST_SQL = 'COALESCE(t.unit_cost, NULLIF(m.avg_cost, 0), m.purchase_rate, 0)';

// Map(batch_id -> { material_cost, good_kg, per_kg })
async function batchCosts(db, batchIds) {
  const out = new Map();
  const ids = [...new Set(batchIds.filter(Boolean))];
  if (!ids.length) return out;
  const [mat] = await db.query(
    `SELECT t.batch_id, SUM((t.despatch_qty - t.inward_qty) * ${COST_SQL}) AS cost
       FROM material_stock_transactions t JOIN materials m ON m.id = t.material_id
      WHERE t.batch_id IN (?) GROUP BY t.batch_id`, [ids]);
  const [pk] = await db.query(
    `SELECT b.id AS batch_id, b.current_output_kg, b.status, b.fp_qc_status, b.fp_qc_approved_kg,
            COALESCE((SELECT SUM(pd.accepted_weight) FROM packing_details pd WHERE pd.batch_id = b.id AND pd.status <> 'CANCELLED'), 0) AS good_kg,
            COALESCE((SELECT SUM(la.quantity_kg) FROM loose_masala la WHERE la.batch_id = b.id AND la.source = 'SET_ASIDE'), 0) AS aside_kg
       FROM batch_master b WHERE b.id IN (?)`, [ids]);
  const cost = new Map(mat.map((r) => [r.batch_id, Math.max(Number(r.cost) || 0, 0)]));
  pk.forEach((r) => {
    // Spread the cost over the kg the batch WILL give, not only what is packed so far: while the batch is still being packed
    // the first packets would otherwise carry the whole batch cost. Completed batch -> the real good (accepted) packed kg.
    const packed = Number(r.good_kg);
    const approved = ['APPROVED', 'PARTIAL'].includes(r.fp_qc_status) && Number(r.fp_qc_approved_kg) > 0 ? Number(r.fp_qc_approved_kg) : Number(r.current_output_kg);
    const good = r.status === 'COMPLETED' && packed > 0 ? packed + Number(r.aside_kg) :   // powder kept as remaining masala carries its own share
       Math.max(packed, approved || 0);
    const c = cost.get(r.batch_id) || 0;
    out.set(r.batch_id, { material_cost: c, good_kg: good, per_kg: good > 0 ? c / good : 0 });
  });
  return out;
}

// Pouch + packing cost per packet of (batch, pack size): Map('batch:rate' -> cost)
async function packOverheads(db, pairs) {
  const out = new Map();
  if (!pairs.length) return out;
  const batchIds = [...new Set(pairs.map((p) => p.batch_id))];
  const [rows] = await db.query(
    `SELECT batch_id, packing_rate_id, SUM(total_bag_material_cost + production_cost) AS cost, SUM(accepted_bag_count) AS bags
       FROM packing_details WHERE batch_id IN (?) AND status <> 'CANCELLED' GROUP BY batch_id, packing_rate_id`, [batchIds]);
  rows.forEach((r) => { if (Number(r.bags) > 0) out.set(`${r.batch_id}:${r.packing_rate_id}`, Number(r.cost) / Number(r.bags)); });
  return out;
}

/**
 * Unit cost of finished-goods stock rows.
 * rows: [{ id, batch_id, packing_rate_id, unit_cost, weight_grams, bag_material_cost, production_rate }]
 * returns Map(fg_stock_id -> cost per packet)
 */
async function fgUnitCosts(db, rows) {
  const out = new Map();
  const withBatch = rows.filter((r) => r.batch_id);
  const bc = await batchCosts(db, withBatch.map((r) => r.batch_id));
  const oh = await packOverheads(db, withBatch.map((r) => ({ batch_id: r.batch_id, packing_rate_id: r.packing_rate_id })));
  rows.forEach((r) => {
    if (!r.batch_id) { out.set(r.id, r4(r.unit_cost)); return; }
    const b = bc.get(r.batch_id) || { per_kg: 0 };
    const over = oh.has(`${r.batch_id}:${r.packing_rate_id}`)
      ? oh.get(`${r.batch_id}:${r.packing_rate_id}`)
      : Number(r.bag_material_cost || 0) + Number(r.production_rate || 0);
    out.set(r.id, r4(b.per_kg * packKg(r.weight_grams) + over));
  });
  return out;
}

const FG_COST_SELECT = `fg.id, fg.batch_id, fg.packing_rate_id, fg.unit_cost, pr.weight_grams, pr.bag_material_cost, pr.production_rate`;

// Value of raw material stock now (qty x moving average cost)
async function rawStockValue(db = pool) {
  const [[r]] = await db.query(
    'SELECT COALESCE(SUM(current_stock * COALESCE(NULLIF(avg_cost, 0), purchase_rate, 0)), 0) AS v FROM materials WHERE is_active = 1');
  return Number(r.v);
}

module.exports = { batchCosts, packOverheads, fgUnitCosts, FG_COST_SELECT, rawStockValue, COST_SQL };
