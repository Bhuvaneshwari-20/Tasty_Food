// Customer-wise sales report + free packets ("free pcs") rules.
//   Report = posted invoices of the period. One row per customer + pack size (paid packets, free packets, kg, value) and one row per invoice.
//   B2B = the customer has a GSTIN, B2C = no GSTIN. The screen builds every tab and the Excel file from these two lists.
//   Rule   = "for every buy_qty packets, free_qty packets free", one per customer + pack size, for orders dated valid_from .. valid_to (both empty = always). The order form fills the free packets from it.
//            A customer without a rule for a pack size cannot get free packets of it (salesOrderService checks this too).
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');

const n = (x) => Number(x || 0);
const pad = (x) => String(x).padStart(2, '0');

async function customerSales(q = {}) {
  const today = v.date(null);
  const d = new Date();
  const from = v.clean(q.from) ? v.date(q.from, 'From date', { allowFuture: true }) : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
  const to = v.clean(q.to) ? v.date(q.to, 'To date', { allowFuture: true }) : today;
  if (to < from) throw new AppError('To date cannot be before the from date');
  const cid = v.clean(q.customer_id) ? v.toId(q.customer_id, 'customer') : null;
  const only = (a) => (cid ? ` AND ${a}.customer_id = ?` : '');
  const args = cid ? [from, to, cid] : [from, to];

  // is_free = an older line that holds only free packets
  const [rows] = await pool.query(
    `SELECT i.customer_id, d.packing_rate_id, p.product_name, r.sku_code, r.packing_size_label, r.weight_grams,
            SUM(IF(d.is_free = 1, 0, d.quantity)) AS paid_pcs, SUM(d.free_qty + IF(d.is_free = 1, d.quantity, 0)) AS free_pcs,
            SUM(d.taxable_amount) AS taxable, SUM(d.free_value + IF(d.is_free = 1, d.taxable_amount, 0)) AS free_value
       FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id
            JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ?${only('i')}
      GROUP BY i.customer_id, d.packing_rate_id, p.product_name, r.sku_code, r.packing_size_label, r.weight_grams
      ORDER BY p.product_name, r.weight_grams`, args);
  const [invoices] = await pool.query(
    `SELECT i.id, i.invoice_no, DATE_FORMAT(i.invoice_date, '%Y-%m-%d') AS invoice_date, i.customer_id, i.sub_total, i.cgst_amount, i.sgst_amount, i.igst_amount, i.total_amount
       FROM sales_invoices i WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ?${only('i')} ORDER BY i.invoice_date, i.id`, args);
  // goods that came back in the period (by credit note date): shown next to the sales, not taken off
  const [ret] = await pool.query(
    `SELECT cn.customer_id, SUM(d.quantity + d.free_qty) AS pcs, SUM((d.quantity + d.free_qty) * r.weight_grams) / 1000 AS kg
       FROM sales_credit_note_details d JOIN sales_credit_notes cn ON cn.id = d.credit_note_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ?${only('cn')} GROUP BY cn.customer_id`, args);
  // orders taken in the period (by order date), invoiced or not. free_given = free packets already on posted invoices
  const [orders] = await pool.query(
    `SELECT o.id AS order_id, o.order_no, DATE_FORMAT(o.order_date, '%Y-%m-%d') AS order_date, o.status, o.customer_id, p.product_name, r.sku_code, r.weight_grams,
            SUM(IF(d.is_free = 1, 0, d.quantity)) AS paid_pcs, SUM(d.free_qty + IF(d.is_free = 1, d.quantity, 0)) AS free_pcs, SUM(COALESCE(g.free_given, 0)) AS free_given
       FROM sales_order_details d JOIN sales_orders o ON o.id = d.order_id
            JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
            LEFT JOIN (SELECT x.order_detail_id, SUM(x.free_qty + IF(x.is_free = 1, x.quantity, 0)) AS free_given
                         FROM sales_invoice_details x JOIN sales_invoices i ON i.id = x.invoice_id AND i.status = 'POSTED' GROUP BY x.order_detail_id) g ON g.order_detail_id = d.id
      WHERE o.status NOT IN ('REJECTED', 'CANCELLED') AND o.order_date BETWEEN ? AND ?${only('o')}
      GROUP BY o.id, o.order_no, o.order_date, o.status, o.customer_id, d.packing_rate_id, p.product_name, r.sku_code, r.weight_grams
      ORDER BY o.order_date DESC, o.id DESC, p.product_name, r.weight_grams`, args);
  // every customer, so the filter always has the full list
  const [customers] = await pool.query('SELECT id, customer_name, city, NULLIF(TRIM(gstin), \'\') AS gstin FROM customers ORDER BY customer_name');
  const back = new Map(ret.map((x) => [x.customer_id, x]));

  return {
    from, to,
    customers: customers.map((c) => ({ ...c, returned_pcs: n((back.get(c.id) || {}).pcs), returned_kg: S.r3((back.get(c.id) || {}).kg) })),
    rows: rows.map((r) => ({ ...r, weight_grams: n(r.weight_grams), paid_pcs: n(r.paid_pcs), free_pcs: n(r.free_pcs), taxable: S.r2(r.taxable), free_value: S.r2(r.free_value) })),
    orders: orders.map((r) => ({ ...r, weight_grams: n(r.weight_grams), paid_pcs: n(r.paid_pcs), free_pcs: n(r.free_pcs), free_given: n(r.free_given) })),
    invoices: invoices.map((i) => ({ ...i, sub_total: n(i.sub_total), cgst_amount: n(i.cgst_amount), sgst_amount: n(i.sgst_amount), igst_amount: n(i.igst_amount), total_amount: n(i.total_amount) })),
  };
}

/* ---------- free pcs rules ---------- */
async function freeRules(q = {}) {
  const customerId = v.toId(q.customer_id, 'customer');
  const [items] = await pool.query(
    `SELECT r.id AS packing_rate_id, p.product_name, r.sku_code, r.packing_size_label, r.pcs_per_bundle, f.buy_qty, f.free_qty,
            DATE_FORMAT(f.valid_from, '%Y-%m-%d') AS valid_from, DATE_FORMAT(f.valid_to, '%Y-%m-%d') AS valid_to
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id LEFT JOIN customer_free_rules f ON f.packing_rate_id = r.id AND f.customer_id = ?
      WHERE r.is_active = 1 AND p.is_active = 1 ORDER BY p.product_name, r.weight_grams`, [customerId]);
  return { items: items.map((x) => ({ ...x, pcs_per_bundle: n(x.pcs_per_bundle) || null })) };
}

// { customer_id, items: [{ packing_rate_id, buy_qty, free_qty, valid_from, valid_to }] } - only the changed pack sizes are sent; both blank = no free packets for it.
// Saved together: one wrong row and nothing is saved.
async function saveFreeRules(body = {}, userId, ip) {
  const customerId = v.toId(body.customer_id, 'customer');
  const list = Array.isArray(body.items) ? body.items : [];
  if (!list.length || list.length > 2000) throw new AppError('Nothing to save');
  return withTransaction(async (conn) => {
    const [[c]] = await conn.query('SELECT id FROM customers WHERE id = ?', [customerId]);
    if (!c) throw new AppError('Customer not found', 404);
    for (const x of list) {
      const id = v.toId(x && x.packing_rate_id, 'pack size');
      const [[r]] = await conn.query('SELECT r.id, p.product_name, r.packing_size_label FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?', [id]);
      if (!r) throw new AppError('Pack size not found', 404);
      const label = `${r.product_name} ${r.packing_size_label}`;
      const buy = v.intRange(x.buy_qty, `${label}: buy pcs`, 0, 10000000, 0);
      const free = v.intRange(x.free_qty, `${label}: free pcs`, 0, 10000000, 0);
      if (!buy !== !free) throw new AppError(`${label}: enter both the buy pcs and the free pcs, or leave both blank`);
      const day = (d, t) => (v.clean(d) ? v.date(d, `${label}: ${t}`, { allowFuture: true }) : null);
      const from = buy ? day(x.valid_from, 'from date') : null;
      const to = buy ? day(x.valid_to, 'to date') : null;
      if (!from !== !to) throw new AppError(`${label}: enter both the from date and the to date, or leave both blank`);
      if (from && to < from) throw new AppError(`${label}: the to date cannot be before the from date`);
      const [[old]] = await conn.query("SELECT buy_qty, free_qty, DATE_FORMAT(valid_from, '%Y-%m-%d') AS valid_from, DATE_FORMAT(valid_to, '%Y-%m-%d') AS valid_to FROM customer_free_rules WHERE customer_id = ? AND packing_rate_id = ?", [customerId, id]);
      if (!buy) await conn.query('DELETE FROM customer_free_rules WHERE customer_id = ? AND packing_rate_id = ?', [customerId, id]);
      else {
        await conn.query('INSERT INTO customer_free_rules (customer_id, packing_rate_id, buy_qty, free_qty, valid_from, valid_to, updated_by) VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE buy_qty = VALUES(buy_qty), free_qty = VALUES(free_qty), valid_from = VALUES(valid_from), valid_to = VALUES(valid_to), updated_by = VALUES(updated_by)',
          [customerId, id, buy, free, from, to, userId]);
      }
      await audit({ userId, action: 'UPDATE', table: 'customer_free_rules', recordId: customerId, oldValues: old ? { packing_rate_id: id, ...old } : null, newValues: { packing_rate_id: id, buy_qty: buy, free_qty: free, valid_from: from, valid_to: to }, ip }, conn);
    }
    return { saved: list.length };
  });
}

module.exports = { customerSales, freeRules, saveFreeRules };
