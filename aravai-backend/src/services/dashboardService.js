const { pool } = require('../config/db');

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
// GRAM -> kg, KG as is, other units are not counted (same rule as the stock overview)
const KG = `CASE UPPER(m.unit) WHEN 'KG' THEN 1 WHEN 'GRAM' THEN 0.001 ELSE 0 END`;

async function today() {
  const [[b]] = await pool.query(
    `SELECT COUNT(*) AS started, COALESCE(SUM(planned_qty_kg), 0) AS planned_kg
       FROM batch_master WHERE DATE(production_date) = CURDATE()`);

  const [[m]] = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN t.txn_type = 'INWARD' THEN t.inward_qty * ${KG} ELSE 0 END), 0) AS received_kg,
       COALESCE(SUM(CASE WHEN t.txn_type = 'ISSUE' AND COALESCE(t.issue_type, '') <> 'RETURN_TO_VENDOR'
                         THEN t.despatch_qty * ${KG} ELSE 0 END), 0) AS used_kg
       FROM material_stock_transactions t
       JOIN materials m ON m.id = t.material_id
      WHERE t.txn_date >= CURDATE() AND t.txn_date < DATE_ADD(CURDATE(), INTERVAL 1 DAY)`);

  const [[p]] = await pool.query(
    `SELECT COALESCE(SUM(total_packing_weight), 0) AS packed_kg, COUNT(*) AS packing_runs
       FROM packing_details WHERE DATE(packing_date) = CURDATE() AND status <> 'CANCELLED'`);

  return {
    started: Number(b.started), planned_kg: r2(b.planned_kg),
    received_kg: r2(m.received_kg), used_kg: r2(m.used_kg),
    packed_kg: r2(p.packed_kg), packing_runs: Number(p.packing_runs),
  };
}

const LISTS = {
  batches: `SELECT b.batch_no AS 'Batch No', p.product_name AS 'Product', b.planned_qty_kg AS 'Planned kg',
              b.current_stage AS 'Stage', b.status AS 'Status'
            FROM batch_master b JOIN product_master p ON p.id = b.product_id
            WHERE DATE(b.production_date) = CURDATE() ORDER BY b.id DESC`,
  used: `SELECT m.material_name AS 'Material', t.despatch_qty AS 'Qty', m.unit AS 'Unit',
           t.issue_type AS 'Type', t.reference_no AS 'Reference'
         FROM material_stock_transactions t JOIN materials m ON m.id = t.material_id
         WHERE t.txn_type = 'ISSUE' AND COALESCE(t.issue_type, '') <> 'RETURN_TO_VENDOR' AND UPPER(m.unit) IN ('KG','GRAM')
           AND t.txn_date >= CURDATE() AND t.txn_date < DATE_ADD(CURDATE(), INTERVAL 1 DAY) ORDER BY t.id DESC`,
  packed: `SELECT k.packing_code AS 'Packing Code', b.batch_no AS 'Batch No', p.product_name AS 'Product',
             k.bag_size_grams AS 'Pack (g)', k.accepted_bag_count AS 'Packs', k.total_packing_weight AS 'Weight kg'
           FROM packing_details k JOIN batch_master b ON b.id = k.batch_id JOIN product_master p ON p.id = k.product_id
           WHERE DATE(k.packing_date) = CURDATE() AND k.status <> 'CANCELLED' ORDER BY k.id DESC`,
};

async function todayList(type) {
  if (!LISTS[type]) return [];
  const [rows] = await pool.query(LISTS[type]);
  return rows;
}

module.exports = { today, todayList };