// Sales dropdowns / KPI numbers + the business report (spend, sales, profit / loss for a period).
//   Sales            = invoices (taxable value; GST is collected for the government, it is not income)
//   Cost of goods    = cost of the packets invoiced (raw material at purchase cost + pouch + packing), stored on each invoice line
//   Profit / loss    = sales (taxable) - cost of goods sold
//   Spend            = goods received from vendors (GRN value incl. GST) and payments made to vendors
//   Cash             = money received from customers - money paid to vendors
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const P = require('../utils/purchaseCommon');
const fg = require('./finishedGoodsService');
const cost = require('./costService');
const stallSvc = require('./stallService');
const { allowedAny } = require('../utils/access');

async function lookups() {
  const [customers] = await pool.query(
    `SELECT id, customer_code, customer_name, customer_type, mobile, city, state, gstin, tax_type, credit_days, credit_limit, address FROM customers WHERE is_active = 1 ORDER BY customer_name`);
  const [packs] = await pool.query(
    `SELECT r.id AS packing_rate_id, r.sku_code, r.packing_size_label, r.weight_grams, r.mrp, r.pcs_per_bundle, r.bag_rate, p.id AS product_id, p.product_name, p.product_code, p.gst_percent, ${S.HSN_SQL} AS hsn_code
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1 ORDER BY p.product_name, r.weight_grams`);
  const stock = await fg.availableByRate(pool, packs.map((x) => x.packing_rate_id));
  const [products] = await pool.query(
    `SELECT p.id, p.product_code, p.product_name,
            (SELECT COUNT(*) FROM recipe_master r WHERE r.product_id = p.id AND r.is_active = 1) AS has_recipe
       FROM product_master p WHERE p.is_active = 1 ORDER BY p.product_name`);
  const [freeRules] = await pool.query("SELECT customer_id, packing_rate_id, buy_qty, free_qty, DATE_FORMAT(valid_from, '%Y-%m-%d') AS valid_from, DATE_FORMAT(valid_to, '%Y-%m-%d') AS valid_to FROM customer_free_rules");
  return {
    customers,
    free_rules: freeRules, // customer-wise free packets: the order form fills them after the customer is selected
    packs: packs.map((x) => ({ ...x, weight_grams: Number(x.weight_grams), mrp: Number(x.mrp), pcs_per_bundle: Number(x.pcs_per_bundle) || null, bag_rate: Number(x.bag_rate) || 0, gst_percent: Number(x.gst_percent), in_stock: stock.get(x.packing_rate_id) || 0 })),
    products: products.map((p) => ({ ...p, has_recipe: Number(p.has_recipe) > 0 })),
    payment_modes: S.PAYMENT_MODES, tax_types: S.TAX_TYPES, customer_types: S.CUSTOMER_TYPES, free_value_per_bag: S.FREE_VALUE_PER_BAG,
  };
}

const monthStart = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`; };
const n = (x) => Number(x || 0);

// opening balances + invoices - receipts - CREDIT notes - REFUND notes whose refund is still to be paid
async function receivable(db = pool) {
  const [[r]] = await db.query(
    `SELECT COALESCE(SUM(c.opening_balance), 0)
          + COALESCE((SELECT SUM(total_amount) FROM sales_invoices WHERE status = 'POSTED'), 0)
          - COALESCE((SELECT SUM(amount) FROM customer_receipts WHERE status = 'POSTED'), 0)
          - COALESCE((SELECT SUM(cn.total_amount) FROM sales_credit_notes cn WHERE cn.status = 'POSTED' AND ${S.cnBalanceSql('cn')}), 0) AS due
       FROM customers c`);
  return S.r2(r.due);
}

/* ---------- credit notes in a period (sales returns): money, and the cost they take off / add to the cost of goods ---------- */
// RESTOCK picks lower the cost of goods sold (packets back in stock, by credit note date);
// REPLACE picks add to it (new packets sent, by settlement date). Only posted credit notes count.
async function returnsIn(from, to, db = pool) {
  const [[m]] = await db.query(
    `SELECT COUNT(*) AS n, COALESCE(SUM(sub_total), 0) AS taxable, COALESCE(SUM(gst_total), 0) AS gst, COALESCE(SUM(total_amount), 0) AS total
       FROM sales_credit_notes WHERE status = 'POSTED' AND resolution IN ${S.CN_MONEY_SQL} AND cn_date BETWEEN ? AND ?`, [from, to]);
  const [[all]] = await db.query(
    `SELECT COUNT(DISTINCT cn.id) AS n, COALESCE(SUM(d.quantity + d.free_qty), 0) AS packets, COALESCE(SUM(IF(d.item_condition = 'DAMAGED', d.quantity + d.free_qty, 0)), 0) AS damaged
       FROM sales_credit_notes cn JOIN sales_credit_note_details d ON d.credit_note_id = cn.id WHERE cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ?`, [from, to]);
  const [[rs]] = await db.query(
    `SELECT COALESCE(SUM(k.quantity * k.unit_cost), 0) AS v, COALESCE(SUM(k.quantity), 0) AS q
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE k.kind = 'RESTOCK' AND cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ?`, [from, to]);
  const [[rp]] = await db.query(
    `SELECT COALESCE(SUM(k.quantity * k.unit_cost), 0) AS v, COALESCE(SUM(k.quantity), 0) AS q
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE k.kind = 'REPLACE' AND cn.status = 'POSTED' AND DATE(cn.settled_at) BETWEEN ? AND ?`, [from, to]);
  return { credit_notes: n(all.n), money_notes: n(m.n), taxable: S.r2(m.taxable), gst: S.r2(m.gst), total: S.r2(m.total), packets: n(all.packets), damaged: n(all.damaged),
    restocked: n(rs.q), restock_cost: S.r2(rs.v), replaced: n(rp.q), replacement_cost: S.r2(rp.v) };
}

async function payable(db = pool) {
  const [[pay]] = await db.query(
    `SELECT COALESCE(SUM(GREATEST(
              (CASE WHEN p.status = 'CLOSED' THEN COALESCE(g.v, 0) + p.additional_charges + p.freight_amount ELSE p.total_amount END) - COALESCE(vp.paid, 0), 0)), 0) AS due
       FROM purchase_order_master p
       LEFT JOIN (SELECT po_id, SUM(grn_value) AS v FROM grn_master WHERE status = 'POSTED' GROUP BY po_id) g ON g.po_id = p.id
       LEFT JOIN (SELECT po_id, SUM(amount) AS paid FROM vendor_payments WHERE status = 'POSTED' GROUP BY po_id) vp ON vp.po_id = p.id
      WHERE p.status IN (?)`, [P.PO_PAYABLE]);
  return S.r2(pay.due);
}

async function summary() {
  const [[o]] = await pool.query(
    `SELECT SUM(status = 'PENDING') AS pending, SUM(status IN ('ACCEPTED','PARTIALLY_DELIVERED')) AS to_deliver FROM sales_orders`);
  const productionActive = await require('./productionRequestService').openCount();
  const [[m]] = await pool.query(
    "SELECT COALESCE(SUM(sub_total), 0) AS sales, COALESCE(SUM(sub_total - cost_value), 0) AS profit FROM sales_invoices WHERE status = 'POSTED' AND invoice_date >= ?", [monthStart()]);
  const ret = await returnsIn(monthStart(), '9999-12-31');
  const sales = S.r2(n(m.sales) - ret.taxable);
  return {
    orders_pending: n(o.pending), orders_to_deliver: n(o.to_deliver), production_active: productionActive,
    receivable: await receivable(), month_sales: sales,
    month_profit: S.r2(n(m.profit) - ret.taxable + ret.restock_cost - ret.replacement_cost),
  };
}

/* ---------- business report ---------- */
function period(q) {
  const today = v.date(null);
  const from = v.clean(q.from) ? v.date(q.from, 'From date', { allowFuture: true }) : monthStart();
  const to = v.clean(q.to) ? v.date(q.to, 'To date', { allowFuture: true }) : today;
  if (to < from) throw new AppError('To date cannot be before the from date');
  return { from, to };
}

const ym = (d) => d.slice(0, 7);
function monthsBack(to, count) {
  const out = [];
  const [y, m] = to.split('-').map(Number);
  for (let i = count - 1; i >= 0; i -= 1) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  }
  return out;
}


/* ---------- stall sales next to normal sales ----------
   Normal sales = posted invoices (+ credit-note rules above).  Stall sales = stall_sales_entries (stallService.salesProfit - the one place stall profit is calculated).
   The two never share a source row: a stall sale is not an invoice, stock issued to a stall is not a sale, stall payments are not revenue,
   and stall cost comes from stall_stock_picks while invoice cost comes from the invoice lines - so nothing is counted twice. */
const pctOf = (profit, base) => (Number(base) > 0 ? S.r2((Number(profit) / Number(base)) * 100) : 0);
const NO_STALL = { access: false, sales_amount: 0, refund_amount: 0, net_sales: 0, cost: 0, profit: 0, profit_margin: 0, sold_packets: 0, daily: [], monthly: [], by_rate: [], data_warnings: null };
// the person needs the stall report right (the same one GET /stalls/reports/summary asks for); without it the stall side is left out, not guessed
async function stallFigures(from, to, user, opts = {}) {
  if (!(await allowedAny(user, ['stall_report'], 'view'))) return NO_STALL;
  return { access: true, ...(await stallSvc.salesProfit({ from, to }, user, opts)) };
}
// normal = { sales, cost, profit } (net, taxable, as the existing report works them out);  stall = stallFigures()
function combine(normal, stall) {
  const ns = S.r2(normal.sales), nc = S.r2(normal.cost), np = S.r2(normal.profit);
  const ss = S.r2(stall.net_sales), sc = S.r2(stall.cost), sp = S.r2(stall.profit);
  const ts = S.r2(ns + ss), tc = S.r2(nc + sc), tp = S.r2(np + sp);
  return { normal_sales: ns, normal_cost: nc, normal_profit: np, normal_margin: pctOf(np, ns),
    stall_sales: ss, stall_cost: sc, stall_profit: sp, stall_margin: pctOf(sp, ss),
    total_sales: ts, total_cost: tc, total_profit: tp, profit_margin: pctOf(tp, ts),
    stall_access: !!stall.access, stall_sold_packets: stall.sold_packets, stall_data_warnings: stall.data_warnings };
}
const stallDay = (ns, nc, st) => {
  const ss = S.r2(st && st.sales), sc = S.r2(st && st.cost);
  return { stall_sales: ss, stall_cost: sc, stall_profit: S.r2(ss - sc), combined_sales: S.r2(ns + ss), combined_cost: S.r2(nc + sc), combined_profit: S.r2((ns - nc) + (ss - sc)) };
};

async function report(q = {}, user) {
  const { from, to } = period(q);
  const range = [from, to];

  const [[sales]] = await pool.query(
    `SELECT COUNT(*) AS invoices, COALESCE(SUM(sub_total), 0) AS taxable, COALESCE(SUM(gst_total), 0) AS gst, COALESCE(SUM(total_amount), 0) AS billed,
            COALESCE(SUM(cost_value), 0) AS cost
       FROM sales_invoices WHERE status = 'POSTED' AND invoice_date BETWEEN ? AND ?`, range);
  const [[pk]] = await pool.query(
    `SELECT COALESCE(SUM(d.quantity + d.free_qty), 0) AS packets, COALESCE(SUM((d.quantity + d.free_qty) * r.weight_grams) / 1000, 0) AS kg
       FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ?`, range);
  const [[rec]] = await pool.query("SELECT COALESCE(SUM(amount), 0) AS t, COUNT(*) AS n FROM customer_receipts WHERE status = 'POSTED' AND receipt_date BETWEEN ? AND ?", range);
  const [[ord]] = await pool.query("SELECT COUNT(*) AS n, COALESCE(SUM(total_amount), 0) AS t FROM sales_orders WHERE status NOT IN ('REJECTED','CANCELLED') AND order_date BETWEEN ? AND ?", range);

  const [[grn]] = await pool.query(
    `SELECT COUNT(DISTINCT g.id) AS n, COALESCE(SUM(gd.line_value), 0) AS value,
            COALESCE(SUM(CASE WHEN pd.ordered_qty > 0 THEN gd.accepted_qty * (pd.line_total - pd.gst_amount) / pd.ordered_qty ELSE 0 END), 0) AS taxable
       FROM grn_master g JOIN grn_details gd ON gd.grn_id = g.id JOIN purchase_order_details pd ON pd.id = gd.po_detail_id
      WHERE g.status = 'POSTED' AND g.grn_date BETWEEN ? AND ?`, range);
  const [[vpay]] = await pool.query("SELECT COALESCE(SUM(amount), 0) AS t, COUNT(*) AS n FROM vendor_payments WHERE status = 'POSTED' AND payment_date BETWEEN ? AND ?", range);
  const [[manual]] = await pool.query(
    `SELECT COUNT(*) AS n FROM material_stock_transactions WHERE txn_type = 'INWARD' AND reference_type = 'MANUAL' AND txn_date BETWEEN ? AND ?`, range);

  const [[prod]] = await pool.query(
    `SELECT COUNT(DISTINCT pd.batch_id) AS batches, COALESCE(SUM(pd.accepted_bag_count), 0) AS packets, COALESCE(SUM(pd.accepted_weight), 0) AS kg,
            COALESCE(SUM(pd.total_bag_material_cost), 0) AS pouch, COALESCE(SUM(pd.production_cost), 0) AS packing, COALESCE(SUM(pd.rejected_weight), 0) AS rejected_kg
       FROM packing_details pd WHERE pd.status <> 'CANCELLED' AND pd.packing_date BETWEEN ? AND ?`, range);
  const [[used]] = await pool.query(
    `SELECT COALESCE(SUM((t.despatch_qty - t.inward_qty) * ${cost.COST_SQL}), 0) AS v
       FROM material_stock_transactions t JOIN materials m ON m.id = t.material_id WHERE t.batch_id IS NOT NULL AND t.txn_date BETWEEN ? AND ?`, range);
  const [[started]] = await pool.query("SELECT COUNT(*) AS n FROM batch_master WHERE status <> 'CANCELLED' AND production_date BETWEEN ? AND ?", range);

  const [byProductRaw] = await pool.query(
    `SELECT r.id AS rate_id, p.product_name, r.sku_code, r.packing_size_label, SUM(d.quantity + d.free_qty) AS packets, SUM((d.quantity + d.free_qty) * r.weight_grams) / 1000 AS kg,
            SUM(d.taxable_amount) AS sales, SUM(d.cost_value) AS cost
       FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id
       JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ? GROUP BY r.id, p.id`, range);
  // sales returns per pack size: REFUND / CREDIT lower the sales, restocked packets lower the cost, replacement packets add to it
  const [cnByRate] = await pool.query(
    `SELECT r.id AS rate_id, p.product_name, r.sku_code, r.packing_size_label, r.weight_grams,
            SUM(IF(cn.resolution IN ${S.CN_MONEY_SQL}, d.taxable_amount, 0)) AS sales,
            SUM(IF(cn.resolution IN ${S.CN_MONEY_SQL}, d.quantity + d.free_qty, 0)) AS packets,
            COALESCE(SUM((SELECT SUM(k.quantity * k.unit_cost) FROM sales_credit_note_picks k WHERE k.credit_note_detail_id = d.id AND k.kind = 'RESTOCK')), 0) AS restock
       FROM sales_credit_note_details d JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
       JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ? GROUP BY r.id, p.id`, range);
  const [repByRate] = await pool.query(
    `SELECT d.packing_rate_id AS rate_id, p.product_name, r.sku_code, r.packing_size_label, SUM(k.quantity * k.unit_cost) AS cost
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
       JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE k.kind = 'REPLACE' AND cn.status = 'POSTED' AND DATE(cn.settled_at) BETWEEN ? AND ? GROUP BY d.packing_rate_id, p.id`, range);
  const prodMap = new Map(byProductRaw.map((r) => [r.rate_id, { ...r, packets: n(r.packets), kg: n(r.kg), sales: n(r.sales), cost: n(r.cost) }]));
  cnByRate.forEach((c) => {
    const x = prodMap.get(c.rate_id) || { rate_id: c.rate_id, product_name: c.product_name, sku_code: c.sku_code, packing_size_label: c.packing_size_label, packets: 0, kg: 0, sales: 0, cost: 0 };
    x.packets -= n(c.packets); x.kg -= (n(c.packets) * n(c.weight_grams)) / 1000; x.sales -= n(c.sales); x.cost -= n(c.restock);
    prodMap.set(c.rate_id, x);
  });
  repByRate.forEach((c) => {
    const x = prodMap.get(c.rate_id) || { rate_id: c.rate_id, product_name: c.product_name, sku_code: c.sku_code, packing_size_label: c.packing_size_label, packets: 0, kg: 0, sales: 0, cost: 0 };
    x.cost += n(c.cost); prodMap.set(c.rate_id, x);
  });
  const byProduct = [...prodMap.values()].sort((a, b) => b.sales - a.sales);

  const [byCustomerRaw] = await pool.query(
    `SELECT c.id, c.customer_name, COUNT(i.id) AS invoices, COALESCE(SUM(i.sub_total), 0) AS sales, COALESCE(SUM(i.total_amount), 0) AS billed, COALESCE(SUM(i.cost_value), 0) AS cost
       FROM sales_invoices i JOIN customers c ON c.id = i.customer_id
      WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ? GROUP BY c.id`, range);
  const [cnByCustomer] = await pool.query(
    `SELECT cn.customer_id, c.customer_name, SUM(IF(cn.resolution IN ${S.CN_MONEY_SQL}, cn.sub_total, 0)) AS sales,
            SUM(IF(cn.resolution IN ${S.CN_MONEY_SQL}, cn.total_amount, 0)) AS billed, SUM(cn.cost_value) AS restock
       FROM sales_credit_notes cn JOIN customers c ON c.id = cn.customer_id WHERE cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ? GROUP BY cn.customer_id`, range);
  const [repByCustomer] = await pool.query(
    `SELECT cn.customer_id, c.customer_name, SUM(k.quantity * k.unit_cost) AS cost
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id JOIN customers c ON c.id = cn.customer_id
      WHERE k.kind = 'REPLACE' AND cn.status = 'POSTED' AND DATE(cn.settled_at) BETWEEN ? AND ? GROUP BY cn.customer_id, c.id`, range);
  const custMap = new Map(byCustomerRaw.map((r) => [r.id, { ...r, invoices: n(r.invoices), sales: n(r.sales), billed: n(r.billed), cost: n(r.cost) }]));
  cnByCustomer.forEach((c) => {
    const x = custMap.get(c.customer_id) || { id: c.customer_id, customer_name: c.customer_name, invoices: 0, sales: 0, billed: 0, cost: 0 };
    x.sales -= n(c.sales); x.billed -= n(c.billed); x.cost -= n(c.restock);
    custMap.set(c.customer_id, x);
  });
  repByCustomer.forEach((c) => {
    const x = custMap.get(c.customer_id) || { id: c.customer_id, customer_name: c.customer_name, invoices: 0, sales: 0, billed: 0, cost: 0 };
    x.cost += n(c.cost); custMap.set(c.customer_id, x);
  });
  const byCustomer = [...custMap.values()].sort((a, b) => b.sales - a.sales).slice(0, 20);
  const ret = await returnsIn(from, to);
  const [recBy] = await pool.query(
    "SELECT customer_id, SUM(amount) AS t FROM customer_receipts WHERE status = 'POSTED' AND receipt_date BETWEEN ? AND ? GROUP BY customer_id", range);
  const recMap = new Map(recBy.map((r) => [r.customer_id, Number(r.t)]));
  const [byVendor] = await pool.query(
    `SELECT vn.vendor_name, COUNT(DISTINCT g.id) AS grns, SUM(g.grn_value) AS value
       FROM grn_master g JOIN vendors vn ON vn.id = g.vendor_id WHERE g.status = 'POSTED' AND g.grn_date BETWEEN ? AND ? GROUP BY vn.id ORDER BY value DESC LIMIT 20`, range);
  const [byMaterial] = await pool.query(
    `SELECT m.material_name, m.unit, SUM(gd.accepted_qty) AS qty, SUM(gd.line_value) AS value
       FROM grn_master g JOIN grn_details gd ON gd.grn_id = g.id JOIN materials m ON m.id = gd.material_id
      WHERE g.status = 'POSTED' AND g.grn_date BETWEEN ? AND ? GROUP BY m.id ORDER BY value DESC LIMIT 20`, range);

  // 12-month trend ending with the "to" month
  const months = monthsBack(to, 12);
  const first = `${months[0]}-01`;
  const trendQ = async (sql) => new Map((await pool.query(sql, [first, to]))[0].map((r) => [r.m, r]));
  const tSales = await trendQ("SELECT DATE_FORMAT(invoice_date, '%Y-%m') AS m, SUM(sub_total) AS sales, SUM(cost_value) AS cost FROM sales_invoices WHERE status = 'POSTED' AND invoice_date BETWEEN ? AND ? GROUP BY m");
  const tGrn = await trendQ("SELECT DATE_FORMAT(grn_date, '%Y-%m') AS m, SUM(grn_value) AS v FROM grn_master WHERE status = 'POSTED' AND grn_date BETWEEN ? AND ? GROUP BY m");
  const tRec = await trendQ("SELECT DATE_FORMAT(receipt_date, '%Y-%m') AS m, SUM(amount) AS v FROM customer_receipts WHERE status = 'POSTED' AND receipt_date BETWEEN ? AND ? GROUP BY m");
  const tPay = await trendQ("SELECT DATE_FORMAT(payment_date, '%Y-%m') AS m, SUM(amount) AS v FROM vendor_payments WHERE status = 'POSTED' AND payment_date BETWEEN ? AND ? GROUP BY m");
  const tCn = await trendQ(
    `SELECT DATE_FORMAT(cn_date, '%Y-%m') AS m, SUM(IF(resolution IN ${S.CN_MONEY_SQL}, sub_total, 0)) AS sales, SUM(cost_value) AS restock
       FROM sales_credit_notes WHERE status = 'POSTED' AND cn_date BETWEEN ? AND ? GROUP BY m`);
  const tRep = await trendQ(
    `SELECT DATE_FORMAT(cn.settled_at, '%Y-%m') AS m, SUM(k.quantity * k.unit_cost) AS cost
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE k.kind = 'REPLACE' AND cn.status = 'POSTED' AND DATE(cn.settled_at) BETWEEN ? AND ? GROUP BY m`);
  const stTrend = await stallFigures(first, to, user);
  const stM = new Map(stTrend.monthly.map((x) => [x.month, x]));
  const trend = months.map((mm) => {
    const s = tSales.get(mm) || {};
    const c = tCn.get(mm) || {};
    const salesV = S.r2(n(s.sales) - n(c.sales)); const costV = S.r2(n(s.cost) - n(c.restock) + n((tRep.get(mm) || {}).cost));
    return { month: mm, sales: salesV, cost: costV, profit: S.r2(salesV - costV), purchases: S.r2((tGrn.get(mm) || {}).v),
      received: S.r2((tRec.get(mm) || {}).v), paid: S.r2((tPay.get(mm) || {}).v), ...stallDay(salesV, costV, stM.get(mm)) };
  });

  const fgNow = await fg.list();
  // net sales = invoices - REFUND / CREDIT credit notes;  cost of goods = invoiced cost - restocked returns + replacement packets
  const gross = S.r2(sales.taxable);
  const taxable = S.r2(gross - ret.taxable);
  const cogs = S.r2(n(sales.cost) - ret.restock_cost + ret.replacement_cost);
  const profit = S.r2(taxable - cogs);
  const stall = await stallFigures(from, to, user);
  return {
    from, to,
    sales: { invoices: n(sales.invoices), gross_taxable: gross, returns_taxable: ret.taxable, taxable, gst: S.r2(n(sales.gst) - ret.gst),
      billed: S.r2(n(sales.billed) - ret.total), packets: n(pk.packets), kg: S.r3(pk.kg),
      orders: n(ord.n), orders_value: S.r2(ord.t), received: S.r2(rec.t), receipts: n(rec.n) },
    returns: ret,
    profit: { gross_sales: gross, returns: ret.taxable, sales: taxable, invoiced_cost: S.r2(sales.cost), restocked_cost: ret.restock_cost, replacement_cost: ret.replacement_cost,
      cost_of_goods: cogs, profit, is_loss: profit < 0, margin_percent: taxable > 0 ? S.r2((profit / taxable) * 100) : null },
    stall: { access: stall.access, sales: stall.sales_amount, refunds: stall.refund_amount, net_sales: stall.net_sales, cost: stall.cost, profit: stall.profit,
      margin_percent: stall.profit_margin, sold_packets: stall.sold_packets, data_warnings: stall.data_warnings },
    combined: combine({ sales: taxable, cost: cogs, profit }, stall),
    spend: { purchases_value: S.r2(grn.value), purchases_taxable: S.r2(grn.taxable), grns: n(grn.n), paid_to_vendors: S.r2(vpay.t), payments: n(vpay.n),
      manual_receipts: n(manual.n), pouch_cost: S.r2(prod.pouch), packing_cost: S.r2(prod.packing), material_used: S.r2(used.v) },
    production: { batches_started: n(started.n), batches_packed: n(prod.batches), packets: n(prod.packets), kg: S.r3(prod.kg), rejected_kg: S.r3(prod.rejected_kg) },
    cash: { received: S.r2(rec.t), paid: S.r2(vpay.t), net: S.r2(Number(rec.t) - Number(vpay.t)) },
    position: { receivable: await receivable(), payable: await payable(), raw_stock_value: S.r2(await cost.rawStockValue()), fg_stock_value: fgNow.totals.value, fg_packets: fgNow.totals.packets },
    by_product: byProduct.map((r) => {
      const sv = S.r2(r.sales); const cv = S.r2(r.cost);
      return { product_name: r.product_name, sku_code: r.sku_code, packing_size_label: r.packing_size_label, packets: n(r.packets), kg: S.r3(r.kg),
        sales: sv, cost: cv, profit: S.r2(sv - cv), margin_percent: sv > 0 ? S.r2(((sv - cv) / sv) * 100) : null };
    }),
    by_customer: byCustomer.map((r) => ({ customer_id: r.id, customer_name: r.customer_name, invoices: n(r.invoices), sales: S.r2(r.sales), billed: S.r2(r.billed),
      profit: S.r2(Number(r.sales) - Number(r.cost)), received: S.r2(recMap.get(r.id)) })),
    by_vendor: byVendor.map((r) => ({ vendor_name: r.vendor_name, grns: n(r.grns), value: S.r2(r.value) })),
    by_material: byMaterial.map((r) => ({ material_name: r.material_name, unit: r.unit, qty: S.r3(r.qty), value: S.r2(r.value) })),
    trend,
    notes: [
      'Sales and profit use the taxable value (without GST). GST collected is shown separately.',
      'Cost of goods = raw material at purchase cost (from GRN, without GST) + pouch + packing cost of the packets sold.',
      stall.access ? 'Stall sales (stall sales entries, by sales date) are shown separately and added in the combined figures. Stall cost = the issued lots\' cost, FIFO. Stall payments are not revenue.' : null,
      ret.credit_notes ? `Sales returns: ${ret.credit_notes} credit note(s). Refund / credit notes (${ret.taxable.toFixed(2)} without GST) are taken off the sales; resaleable packets put back lower the cost of goods, replacement packets add to it. Damaged packets stay as cost.` : null,
      n(manual.n) ? `${n(manual.n)} manual stock receipt(s) in this period have no price; they are valued at the material's average / purchase rate.` : null,
    ].filter(Boolean),
  };
}

/* ---------- Sales dashboard: GET /sales/dashboard ---------- */
const pad2 = (x) => String(x).padStart(2, '0');
const ymdOf = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

async function dashboard(q = {}, user) {
  const now = new Date();
  const today = ymdOf(now);
  const mStart = monthStart();
  // optional ?from&to; without them the dashboard is this month so far, as before
  const filtered = !!(v.clean(q.from) || v.clean(q.to));
  const range = filtered ? period(q) : { from: mStart, to: today };
  const rep = await report({ from: range.from, to: range.to }, user);
  const [[t]] = await pool.query(
    `SELECT COUNT(*) AS invoices, COALESCE(SUM(i.total_amount), 0) AS billed, COALESCE(SUM(i.sub_total), 0) AS taxable,
            COALESCE((SELECT SUM(d.quantity + d.free_qty) FROM sales_invoice_details d JOIN sales_invoices x ON x.id = d.invoice_id WHERE x.status = 'POSTED' AND x.invoice_date = ?), 0) AS packs
       FROM sales_invoices i WHERE i.status = 'POSTED' AND i.invoice_date = ?`, [today, today]);
  // trend days, oldest first, zero-filled (taxable value; net = after refund / credit returns): last 14 days, or the chosen range (at most its last 92 days)
  let days;
  if (filtered) {
    const [y, m, d] = range.to.split('-').map(Number);
    const end = new Date(y, m - 1, d);
    const [y0, m0, d0] = range.from.split('-').map(Number);
    const span = Math.min(Math.round((end - new Date(y0, m0 - 1, d0)) / 86400000) + 1, 92);
    days = Array.from({ length: span }, (_, k) => ymdOf(new Date(y, m - 1, d - (span - 1 - k))));
  } else {
    days = Array.from({ length: 14 }, (_, k) => ymdOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (13 - k))));
  }
  const last = days[days.length - 1];
  const [ds] = await pool.query(
    `SELECT DATE_FORMAT(invoice_date, '%Y-%m-%d') AS d, SUM(sub_total) AS gross, COUNT(*) AS n FROM sales_invoices
      WHERE status = 'POSTED' AND invoice_date BETWEEN ? AND ? GROUP BY d`, [days[0], last]);
  const [dr] = await pool.query(
    `SELECT DATE_FORMAT(cn_date, '%Y-%m-%d') AS d, SUM(sub_total) AS v FROM sales_credit_notes
      WHERE status = 'POSTED' AND resolution IN ${S.CN_MONEY_SQL} AND cn_date BETWEEN ? AND ? GROUP BY d`, [days[0], last]);
  const G = new Map(ds.map((x) => [x.d, x])); const R = new Map(dr.map((x) => [x.d, n(x.v)]));
  const trend = days.map((d) => {
    const g = n((G.get(d) || {}).gross);
    return { date: d, gross: S.r2(g), net: S.r2(g - (R.get(d) || 0)), invoices: n((G.get(d) || {}).n) };
  });
  // the same days for stall sales (by sales date) -> Normal / Stall / Combined daily sales
  const stDays = await stallFigures(days[0], last, user);
  const stD = new Map(stDays.daily.map((x) => [x.date, x]));
  const dailyTrend = trend.map((x) => {
    const st = stD.get(x.date) || {};
    const ss = S.r2(st.sales), sc = S.r2(st.cost);
    return { date: x.date, normal_sales: x.net, stall_sales: ss, combined_sales: S.r2(x.net + ss), stall_cost: sc, stall_profit: S.r2(ss - sc) };
  });
  const [recent] = await pool.query(
    `SELECT i.id, i.invoice_no, i.invoice_date, i.total_amount, c.customer_name,
            (SELECT SUM(d.quantity + d.free_qty) FROM sales_invoice_details d WHERE d.invoice_id = i.id) AS packets
       FROM sales_invoices i JOIN customers c ON c.id = i.customer_id WHERE i.status = 'POSTED' ORDER BY i.id DESC LIMIT 5`);
  const [[pr]] = await pool.query("SELECT COUNT(*) AS n, COALESCE(SUM(total_amount), 0) AS v FROM sales_credit_notes WHERE status = 'POSTED' AND settlement_status = 'PENDING'");
  const [[o]] = await pool.query(
    `SELECT COALESCE(SUM(status = 'PENDING'), 0) AS to_accept, COALESCE(SUM(status IN ('ACCEPTED','PARTIALLY_DELIVERED')), 0) AS to_deliver,
            COALESCE(SUM(IF(status = 'PENDING', total_amount, 0)), 0) AS to_accept_value FROM sales_orders`);
  const dispatch = await require('./salesDispatchService').summary();
  const fgNow = await fg.list();
  const P = rep.profit;
  return {
    as_of: today, month_from: mStart, period: range,
    today: { invoices: n(t.invoices), sales: S.r2(t.taxable), billed: S.r2(t.billed), packs: n(t.packs) },
    month: { gross: P.gross_sales, returns: P.returns, net: P.sales, cost: P.cost_of_goods, profit: P.profit, margin_percent: P.margin_percent,
      invoices: rep.sales.invoices, packets: rep.sales.packets, kg: rep.sales.kg, received: rep.sales.received, credit_notes: rep.returns.credit_notes },
    trend,
    // Normal (invoices) / Stall (stall sales entries) / Combined for the period; daily_trend has the same days as `trend`
    combined_sales: { ...rep.combined, period: range, daily_trend: dailyTrend },
    top_products: rep.by_product.slice(0, 5),
    top_customers: rep.by_customer.slice(0, 5),
    recent: recent.map((x) => ({ ...x, invoice_date: String(x.invoice_date).slice(0, 10), total_amount: n(x.total_amount), packets: n(x.packets) })),
    fg_stock: { packets: fgNow.totals.packets, value: fgNow.totals.value, short_skus: fgNow.totals.short_skus,
      kg: S.r3(fgNow.items.reduce((a, i) => a + i.available_kg, 0)),
      top: fgNow.items.filter((i) => i.available > 0).sort((a, b) => b.available - a.available).slice(0, 6)
        .map((i) => ({ packing_rate_id: i.packing_rate_id, product_name: i.product_name, packing_size_label: i.packing_size_label, sku_code: i.sku_code, available: i.available, available_kg: i.available_kg, shortage: i.shortage })) },
    pending_returns: { count: n(pr.n), value: S.r2(pr.v) },
    dispatch,
    orders: { to_accept: n(o.to_accept), to_accept_value: S.r2(o.to_accept_value), to_deliver: n(o.to_deliver) },
    receivable: rep.position.receivable,
  };
}

/* ---------- SKU stock flow: GET /sales/report/stock-flow?from&to&product_id ----------
   Packets per pack size: opening + produced - sold + returned - replaced - stall (issued - brought back) +/- adjustment = closing (from finished goods transactions)
   Money: gross sales (invoices) - returns (refund / credit notes) = net;  COGS = invoiced cost - restocked returns + replacement packets */
const FLOW_CAT = `CASE
    WHEN t.txn_type = 'ADJUSTMENT' THEN 'ADJ'
    WHEN t.packing_id IS NOT NULL THEN 'PROD'
    WHEN t.credit_note_id IS NOT NULL AND t.txn_type = 'INWARD' THEN 'RET'
    WHEN t.credit_note_id IS NOT NULL AND t.remarks LIKE 'Replacement%' THEN 'REPL'
    WHEN t.credit_note_id IS NOT NULL THEN 'RET'
    WHEN t.invoice_id IS NOT NULL THEN 'SALE'
    WHEN t.stall_txn_type IS NOT NULL THEN 'STALL'
    ELSE 'ADJ' END`;
const FLOW_SIGNED = "CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END";

async function stockFlow(q = {}, user) {
  const { from, to } = period(q);
  const productId = v.clean(q.product_id) ? v.toId(q.product_id, 'product') : null;
  const pf = productId ? 'AND fg.product_id = ?' : '';
  const pa = productId ? [productId] : [];
  const txn = `(SELECT fg.packing_rate_id AS rid, t.txn_date, ${FLOW_CAT} AS cat, ${FLOW_SIGNED} AS sq
                  FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id WHERE t.txn_date <= ? ${pf})`;
  const flowCols = `SUM(IF(x.cat = 'PROD', x.sq, 0)) AS produced, SUM(IF(x.cat = 'SALE', -x.sq, 0)) AS sold, SUM(IF(x.cat = 'RET', x.sq, 0)) AS returned,
                    SUM(IF(x.cat = 'REPL', -x.sq, 0)) AS replaced, SUM(IF(x.cat = 'STALL', -x.sq, 0)) AS stall, SUM(IF(x.cat = 'ADJ', x.sq, 0)) AS adjustment`;
  const [flow] = await pool.query(
    `SELECT x.rid, SUM(IF(x.txn_date < ?, x.sq, 0)) AS opening, SUM(x.sq) AS closing,
            ${flowCols.replace(/x\.cat = /g, 'x.txn_date >= ? AND x.cat = ')}
       FROM ${txn} x GROUP BY x.rid`, [from, from, from, from, from, from, from, to, ...pa]);
  const [flowM] = await pool.query(
    `SELECT DATE_FORMAT(x.txn_date, '%Y-%m') AS m, ${flowCols} FROM ${txn} x WHERE x.txn_date >= ? GROUP BY m`, [to, ...pa, from]);
  const [[openAll]] = await pool.query(`SELECT COALESCE(SUM(x.sq), 0) AS v FROM ${txn} x WHERE x.txn_date < ?`, [to, ...pa, from]);

  const ip = productId ? 'AND d.product_id = ?' : '';
  const [sales] = await pool.query(
    `SELECT d.packing_rate_id AS rid, DATE_FORMAT(i.invoice_date, '%Y-%m') AS m, SUM(d.taxable_amount) AS gross, SUM(d.cost_value) AS cost
       FROM sales_invoice_details d JOIN sales_invoices i ON i.id = d.invoice_id
      WHERE i.status = 'POSTED' AND i.invoice_date BETWEEN ? AND ? ${ip} GROUP BY rid, m`, [from, to, ...pa]);
  const [cns] = await pool.query(
    `SELECT d.packing_rate_id AS rid, DATE_FORMAT(cn.cn_date, '%Y-%m') AS m, SUM(IF(cn.resolution IN ${S.CN_MONEY_SQL}, d.taxable_amount, 0)) AS returns, SUM(d.cost_value) AS restock
       FROM sales_credit_note_details d JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE cn.status = 'POSTED' AND cn.cn_date BETWEEN ? AND ? ${ip} GROUP BY rid, m`, [from, to, ...pa]);
  const [reps] = await pool.query(
    `SELECT d.packing_rate_id AS rid, DATE_FORMAT(cn.settled_at, '%Y-%m') AS m, SUM(k.quantity * k.unit_cost) AS cost
       FROM sales_credit_note_picks k JOIN sales_credit_note_details d ON d.id = k.credit_note_detail_id JOIN sales_credit_notes cn ON cn.id = d.credit_note_id
      WHERE k.kind = 'REPLACE' AND cn.status = 'POSTED' AND DATE(cn.settled_at) BETWEEN ? AND ? ${ip} GROUP BY rid, m`, [from, to, ...pa]);

  const stall = await stallFigures(from, to, user, { productId });
  const stRate = new Map(stall.by_rate.map((x) => [x.packing_rate_id, x]));
  const stMonth = new Map(stall.monthly.map((x) => [x.month, x]));
  const ids = [...new Set([...flow, ...sales, ...cns, ...reps, ...stall.by_rate.map((x) => ({ rid: x.packing_rate_id }))].map((x) => x.rid))];
  const [skus] = ids.length ? await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, p.id AS product_id, p.product_name FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id IN (?)`, [ids]) : [[]];
  const skuMap = new Map(skus.map((s) => [s.id, s]));
  const sumBy = (rows, key, field) => { const m = new Map(); rows.forEach((x) => m.set(x[key], (m.get(x[key]) || 0) + n(x[field]))); return m; };
  const gR = sumBy(sales, 'rid', 'gross'); const cR = sumBy(sales, 'rid', 'cost'); const rR = sumBy(cns, 'rid', 'returns');
  const rsR = sumBy(cns, 'rid', 'restock'); const rpR = sumBy(reps, 'rid', 'cost');
  const fMap = new Map(flow.map((x) => [x.rid, x]));
  const kgOf = (packs, s) => S.r3((packs * n(s.weight_grams)) / 1000);
  const rows = ids.filter((id) => skuMap.has(id)).map((id) => {
    const s = skuMap.get(id); const f = fMap.get(id) || {};
    const gross = S.r2(gR.get(id)); const returns = S.r2(rR.get(id)); const net = S.r2(gross - returns);
    const cogs = S.r2(n(cR.get(id)) - n(rsR.get(id)) + n(rpR.get(id)));
    const o = { packing_rate_id: id, product_id: s.product_id, product_name: s.product_name, sku_code: s.sku_code, packing_size_label: s.packing_size_label, weight_grams: n(s.weight_grams),
      opening: n(f.opening), produced: n(f.produced), sold: n(f.sold), returned: n(f.returned), replaced: n(f.replaced), stall: n(f.stall), adjustment: n(f.adjustment), closing: n(f.closing),
      gross, returns, net, cogs, profit: S.r2(net - cogs), margin_percent: net > 0 ? S.r2(((net - cogs) / net) * 100) : null };
    ['opening', 'produced', 'sold', 'returned', 'replaced', 'stall', 'adjustment', 'closing'].forEach((k) => { o[`${k}_kg`] = kgOf(o[k], s); });
    const sr = stRate.get(id); const ss = S.r2(sr && sr.sales); const sc = S.r2(sr && sr.cost);
    Object.assign(o, { stall_sales: ss, stall_cost: sc, stall_profit: S.r2(ss - sc), combined_profit: S.r2(o.profit + ss - sc) });
    return o;
  }).filter((r) => r.opening || r.produced || r.sold || r.returned || r.replaced || r.stall || r.adjustment || r.closing || r.gross || r.returns || r.stall_sales)
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.weight_grams - b.weight_grams);

  // month-wise (all pack sizes of the filter together)
  const months = [];
  for (let k = from.slice(0, 7); k <= to.slice(0, 7);) {
    months.push(k);
    const [y, m] = k.split('-').map(Number);
    const d = new Date(Date.UTC(y, m, 1));
    k = `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}`;
    if (months.length > 120) break;
  }
  const fM = new Map(flowM.map((x) => [x.m, x]));
  const gM = sumBy(sales, 'm', 'gross'); const cM = sumBy(sales, 'm', 'cost'); const rM = sumBy(cns, 'm', 'returns');
  const rsM = sumBy(cns, 'm', 'restock'); const rpM = sumBy(reps, 'm', 'cost');
  let running = n(openAll.v);
  const monthRows = months.map((mm) => {
    const f = fM.get(mm) || {};
    const opening = running;
    const closing = opening + n(f.produced) - n(f.sold) + n(f.returned) - n(f.replaced) - n(f.stall) + n(f.adjustment);
    running = closing;
    const gross = S.r2(gM.get(mm)); const returns = S.r2(rM.get(mm)); const net = S.r2(gross - returns);
    const cogs = S.r2(n(cM.get(mm)) - n(rsM.get(mm)) + n(rpM.get(mm)));
    const sm = stMonth.get(mm); const ss = S.r2(sm && sm.sales); const sc = S.r2(sm && sm.cost);
    return { month: mm, opening, produced: n(f.produced), sold: n(f.sold), returned: n(f.returned), replaced: n(f.replaced), stall: n(f.stall), adjustment: n(f.adjustment), closing,
      gross, returns, net, cogs, profit: S.r2(net - cogs), margin_percent: net > 0 ? S.r2(((net - cogs) / net) * 100) : null,
      stall_sales: ss, stall_cost: sc, stall_profit: S.r2(ss - sc), combined_sales: S.r2(net + ss), combined_cost: S.r2(cogs + sc), combined_profit: S.r2((net - cogs) + (ss - sc)) };
  });
  const sum = (k) => rows.reduce((a, r) => a + r[k], 0);
  const totals = {
    opening: sum('opening'), produced: sum('produced'), sold: sum('sold'), returned: sum('returned'), replaced: sum('replaced'), stall: sum('stall'), adjustment: sum('adjustment'), closing: sum('closing'),
    opening_kg: S.r3(sum('opening_kg')), produced_kg: S.r3(sum('produced_kg')), sold_kg: S.r3(sum('sold_kg')), returned_kg: S.r3(sum('returned_kg')), closing_kg: S.r3(sum('closing_kg')),
    gross: S.r2(sum('gross')), returns: S.r2(sum('returns')), net: S.r2(sum('net')), cogs: S.r2(sum('cogs')), profit: S.r2(sum('profit')),
  };
  totals.margin_percent = totals.net > 0 ? S.r2((totals.profit / totals.net) * 100) : null;
  Object.assign(totals, { stall_sales: S.r2(stall.net_sales), stall_cost: S.r2(stall.cost), stall_profit: S.r2(stall.profit), stall_margin_percent: pctOf(stall.profit, stall.net_sales),
    stall_packets: stall.sold_packets, ...(() => { const c = combine({ sales: totals.net, cost: totals.cogs, profit: totals.profit }, stall); return { combined_sales: c.total_sales, combined_cost: c.total_cost, combined_profit: c.total_profit, combined_margin_percent: c.profit_margin }; })() });
  const [products] = await pool.query('SELECT id, product_name FROM product_master WHERE is_active = 1 ORDER BY product_name');
  return { from, to, product_id: productId, rows, months: monthRows, totals, products, stall_access: stall.access, stall_data_warnings: stall.data_warnings };
}


/* ---------- Orders & Dispatch: one row per customer + order date ----------
 * received   = sales orders taken on that date (not rejected / cancelled)
 * dispatched = those orders already fully dispatched (every ordered packet has gone out), or short-closed
 * pending    = received - dispatched   (dispatch status is as of today)
 * Every order comes with its items (product + pack: ordered / dispatched) and its dispatch notes, so the screen can open the details. */
const dayText = (d) => (d instanceof Date
  ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  : String(d).slice(0, 10));

async function orderDispatch(q = {}) {
  const { from, to } = period(q);
  const cid = v.clean(q.customer_id) ? v.toId(q.customer_id, 'customer') : null;
  const [heads] = await pool.query(
    `SELECT o.id, o.order_no, o.order_date, o.status, o.customer_id, c.customer_name
       FROM sales_orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.status NOT IN ('REJECTED','CANCELLED') AND o.order_date BETWEEN ? AND ? ${cid ? 'AND o.customer_id = ?' : ''}
      ORDER BY o.order_date, c.customer_name, o.id`, cid ? [from, to, cid] : [from, to]);
  const ids = heads.map((h) => h.id);
  const [items] = ids.length ? await pool.query(
    `SELECT d.id, d.order_id, p.product_name, r.packing_size_label, d.quantity + d.free_qty AS ordered, COALESCE(x.dispatched, 0) AS dispatched, COALESCE(u.q, 0) AS unsent_returned
       FROM sales_order_details d
       JOIN product_master p ON p.id = d.product_id
       JOIN product_packing_rates r ON r.id = d.packing_rate_id
       LEFT JOIN (SELECT idt.order_detail_id, SUM(dd.quantity) AS dispatched
                    FROM sales_dispatch_details dd
                    JOIN sales_dispatches ds ON ds.id = dd.dispatch_id AND ds.status <> 'CANCELLED'
                    JOIN sales_invoice_details idt ON idt.id = dd.invoice_detail_id
                   GROUP BY idt.order_detail_id) x ON x.order_detail_id = d.id
       LEFT JOIN (SELECT idt.order_detail_id, SUM(cd.undispatched_qty) AS q
                    FROM sales_credit_note_details cd
                    JOIN sales_credit_notes cn ON cn.id = cd.credit_note_id AND cn.status = 'POSTED'
                    JOIN sales_invoice_details idt ON idt.id = cd.invoice_detail_id
                   GROUP BY idt.order_detail_id) u ON u.order_detail_id = d.id
      WHERE d.order_id IN (?) ORDER BY d.id`, [ids]) : [[]];
  const [notes] = ids.length ? await pool.query(
    `SELECT i.order_id, ds.dispatch_no, ds.dispatch_date, ds.status, ds.vehicle_no, ds.total_qty
       FROM sales_dispatches ds JOIN sales_invoices i ON i.id = ds.invoice_id
      WHERE i.order_id IN (?) AND ds.status <> 'CANCELLED' ORDER BY ds.id`, [ids]) : [[]];

  const orders = heads.map((h) => {
    const its = items.filter((x) => x.order_id === h.id).map((x) => ({
      product: `${x.product_name} ${x.packing_size_label || ''}`.trim(), ordered: Number(x.ordered), dispatched: Number(x.dispatched),
      pending: h.status === 'CLOSED' ? 0 : Math.max(Number(x.ordered) - Number(x.dispatched) - Number(x.unsent_returned), 0) }));
    const ordered = its.reduce((t, i) => t + i.ordered, 0);
    const sent = its.reduce((t, i) => t + i.dispatched, 0);
    return {
      id: h.id, order_no: h.order_no, order_date: dayText(h.order_date), status: h.status, customer_id: h.customer_id, customer_name: h.customer_name,
      fully: h.status === 'CLOSED' || its.every((i) => i.pending <= 0), items: its,
      dispatches: notes.filter((n) => n.order_id === h.id).map((n) => ({ dispatch_no: n.dispatch_no, date: dayText(n.dispatch_date), status: n.status, vehicle_no: n.vehicle_no, qty: Number(n.total_qty) })),
    };
  });

  const groups = new Map();
  for (const o of orders) {
    const key = `${o.order_date}|${o.customer_id}`;
    if (!groups.has(key)) groups.set(key, { date: o.order_date, customer_id: o.customer_id, customer_name: o.customer_name, received: 0, dispatched: 0, order_ids: [] });
    const g = groups.get(key);
    g.received += 1;
    if (o.fully) g.dispatched += 1;
    g.order_ids.push(o.id);
  }
  const rows = [...groups.values()].map((g) => ({ ...g, pending: g.received - g.dispatched }));
  const total = (k) => rows.reduce((t, r) => t + r[k], 0);
  const [customers] = await pool.query('SELECT id, customer_name FROM customers WHERE is_active = 1 ORDER BY customer_name');
  return {
    from, to, customers, rows, orders, generated_at: new Date().toISOString(),
    totals: { received: total('received'), dispatched: total('dispatched'), pending: total('pending') },
  };
}

module.exports = { lookups, summary, report, receivable, returnsIn, dashboard, stockFlow, orderDispatch, combine };
