// Register reports (date range). One SQL per report; the app turns rows into a landscape PDF.
const { pool } = require('../config/db');

const T = (c) => `DATE_FORMAT(${c}, '%H:%i:%s')`;
const D = (c) => `DATE_FORMAT(${c}, '%d/%m/%Y')`;
// first start / last stop of one process for a batch
const stage = (type, key) => `
  (SELECT ${T('MIN(s.start_time)')} FROM process_sessions s WHERE s.batch_id=b.id AND s.process_type='${type}' AND s.status<>'CANCELLED') AS ${key}_start,
  (SELECT ${T('MAX(s.actual_end)')} FROM process_sessions s WHERE s.batch_id=b.id AND s.process_type='${type}' AND s.status<>'CANCELLED') AS ${key}_stop`;

const SQL = {
  batching: `SELECT b.batch_no, p.product_name, ${D('b.production_date')} AS date,
      ${T('b.created_at')} AS batch_start, ${T('b.batching_completed_at')} AS batch_stop,
      ${stage('FILTERING', 'filter')}, ${stage('ROASTING', 'roast')}, ${stage('GRINDING', 'grind')},
      (SELECT ${T('MIN(x.start_time)')} FROM blending_details x WHERE x.batch_id=b.id) AS mix_start,
      (SELECT ${T('MAX(x.end_time)')} FROM blending_details x WHERE x.batch_id=b.id) AS mix_stop,
      b.planned_qty_kg AS kg, b.status
    FROM batch_master b JOIN product_master p ON p.id=b.product_id
    WHERE b.production_date BETWEEN ? AND ? ORDER BY b.production_date, b.id`,
  prebatch: `SELECT x.plan_no, ${D('x.created_at')} AS date, ${T('x.created_at')} AS time, p.product_name,
      m.material_name, i.required_kg, b.batch_no, x.status
    FROM prebatch_plans x JOIN product_master p ON p.id=x.product_id
    JOIN prebatch_plan_items i ON i.plan_id=x.id JOIN materials m ON m.id=i.material_id
    LEFT JOIN batch_master b ON b.id=x.batch_id
    WHERE DATE(x.created_at) BETWEEN ? AND ? ORDER BY x.id, i.id`,
  sales: `SELECT i.invoice_no, ${D('i.invoice_date')} AS date, c.customer_name, i.sub_total, i.gst_total, i.total_amount, i.status
    FROM sales_invoices i JOIN customers c ON c.id=i.customer_id
    WHERE i.invoice_date BETWEEN ? AND ? ORDER BY i.invoice_date, i.id`,
  stall: `SELECT ${D('e.sales_date')} AS date, s.stall_no, s.stall_name, p.product_name, e.sold_qty, e.selling_price, e.discount_amount, e.total_amount
    FROM stall_sales_entries e JOIN stalls s ON s.id=e.stall_id
    JOIN stall_items it ON it.id=e.stall_item_id JOIN product_master p ON p.id=it.product_id
    WHERE e.sales_date BETWEEN ? AND ? ORDER BY e.sales_date, e.id`,
  purchase: `SELECT o.po_number, ${D('o.po_date')} AS date, v.vendor_name, i.indent_no, o.total_amount, o.status
    FROM purchase_order_master o JOIN vendors v ON v.id=o.vendor_id JOIN indent_master i ON i.id=o.indent_id
    WHERE o.po_date BETWEEN ? AND ? ORDER BY o.po_date, o.id`,
};

exports.get = (type) => async (req, res, next) => {
  try {
    const { from, to } = req.query;
    const ok = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');
    if (!ok(from) || !ok(to)) return res.status(400).json({ message: 'from and to dates are required (YYYY-MM-DD)' });
    const [rows] = await pool.query(SQL[type], [from, to]);
    res.json({ data: rows });
  } catch (e) { next(e); }
};
