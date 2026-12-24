// Factory dashboard: GET /dashboard/main?period=daily|monthly|yearly|custom&from&to
// Money comes from the Business Report (salesReportService.report), process weights from the Batch Timeline.
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const salesReport = require('./salesReportService');
const fg = require('./finishedGoodsService');
const stock = require('./stockService');
const tracking = require('./trackingService');
const orderTracking = require('./orderTrackingService');
const dispatchSvc = require('./salesDispatchService');

const n = (x) => Number(x || 0);
const r2 = (x) => Math.round(n(x) * 100) / 100;
const r3 = (x) => Math.round(n(x) * 1000) / 1000;
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const KG = `CASE UPPER(m.unit) WHEN 'KG' THEN 1 WHEN 'GRAM' THEN 0.001 ELSE 0 END`;
const STAGES = [['BATCHING', 'Batching'], ['FILTERING', 'Filtering'], ['ROASTING', 'Roasting'], ['GRINDING', 'Grinding'],
  ['BLENDING', 'Blending'], ['LAB_TESTING', 'Lab test'], ['PACKING', 'Packing']];
const EXPIRING_DAYS = 30;

function range(q) {
  const today = ymd(new Date());
  if (q.period === 'daily') return { from: today, to: today };
  if (q.period === 'yearly') return { from: `${today.slice(0, 4)}-01-01`, to: today };
  if (q.period === 'custom') {
    const from = v.date(q.from, 'From date', { allowFuture: true });
    const to = v.date(q.to, 'To date', { allowFuture: true });
    if (to < from) throw new AppError('To date cannot be before the from date');
    return { from, to };
  }
  return { from: `${today.slice(0, 7)}-01`, to: today };
}

async function stockPart(rawValue) {
  const [[raw]] = await pool.query(
    `SELECT COALESCE(SUM(m.current_stock * ${KG}), 0) AS kg, COUNT(*) AS materials, COALESCE(SUM(m.current_stock <= 0), 0) AS out_of_stock
       FROM materials m WHERE m.is_active = 1`);
  const goods = await fg.list();
  const low = await stock.lowStock();
  return {
    raw_material: { kg: r3(raw.kg), materials: n(raw.materials), out_of_stock: n(raw.out_of_stock) },
    stock_value: { raw_material: rawValue },
    finished_goods: { packets: goods.totals.packets, value: goods.totals.value, kg: r3(goods.items.reduce((a, i) => a + i.available_kg, 0)) },
    low_stock: { count: low.count, items: low.items.slice(0, 10).map((m) => ({ material_id: m.id, material_name: m.material_name, unit: m.unit,
      current_stock: n(m.current_stock), minimum_stock: n(m.minimum_stock) })) },
  };
}

async function productionPart(from, to) {
  const [[t]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(planned_qty_kg), 0) AS planned_kg,
            COALESCE(SUM(status IN ('RUNNING','IN_PROGRESS')), 0) AS running, COALESCE(SUM(status = 'ON_HOLD'), 0) AS on_hold,
            COALESCE(SUM(status = 'COMPLETED'), 0) AS completed
       FROM batch_master WHERE status <> 'CANCELLED' AND DATE(production_date) BETWEEN ? AND ?`, [from, to]);
  const [active] = await pool.query(
    "SELECT current_stage AS stage, COUNT(*) AS c FROM batch_master WHERE status NOT IN ('COMPLETED','CANCELLED') GROUP BY current_stage");
  const [latest] = await pool.query(
    `SELECT b.id, b.batch_no, b.status, b.current_stage, p.product_name FROM batch_master b JOIN product_master p ON p.id = b.product_id
      WHERE b.status <> 'CANCELLED' ORDER BY b.id DESC LIMIT 5`);
  const by = new Map(active.map((x) => [x.stage, n(x.c)]));
  return {
    total: n(t.total), planned_kg: r3(t.planned_kg), running: n(t.running), on_hold: n(t.on_hold), completed: n(t.completed),
    waiting: n(t.total) - n(t.running) - n(t.on_hold) - n(t.completed),
    active_by_stage: STAGES.map(([stage, label]) => ({ stage, label, batches: by.get(stage) || 0 })),
    latest,
  };
}

// uses the latest 100 batches created in the period (limit of the Batch Timeline report)
async function weightPart(from, to) {
  const { items } = await tracking.processWeights({ from, to });
  const process_weights = STAGES.map(([key, label]) => {
    const rows = items.filter((i) => i.process === key && i.status === 'DONE');
    const input = rows.reduce((a, i) => a + n(i.in_kg), 0);
    const loss = rows.reduce((a, i) => a + n(i.loss_kg), 0);
    return { process: key, label, entries: rows.length, input_kg: r3(input), output_kg: r3(rows.reduce((a, i) => a + n(i.out_kg), 0)),
      loss_kg: r3(loss), loss_pct: input > 0 ? r2((loss / input) * 100) : 0 };
  }).filter((x) => x.entries > 0);
  const [done] = await pool.query("SELECT id FROM batch_master WHERE status = 'COMPLETED'");
  const ids = new Set(done.map((b) => b.id));
  const of = (key) => new Map(items.filter((i) => i.process === key && ids.has(i.batch_id)).map((i) => [i.batch_id, n(i.out_kg)]));
  const inMap = of('BATCHING'); const outMap = of('PACKING');
  let input = 0; let output = 0; let count = 0;
  outMap.forEach((out, id) => { if (inMap.has(id)) { input += inMap.get(id); output += out; count += 1; } });
  return { process_weights, weight_loss: { input_kg: r3(input), output_kg: r3(output), loss_kg: r3(input - output),
    loss_pct: input > 0 ? r2(((input - output) / input) * 100) : 0, completed_batches: count } };
}

async function purchasePart(from, to) {
  const [[po]] = await pool.query(
    `SELECT COUNT(*) AS c, COALESCE(SUM(total_amount), 0) AS v FROM purchase_order_master
      WHERE status NOT IN ('CANCELLED','REJECTED','DRAFT') AND po_date BETWEEN ? AND ?`, [from, to]);
  const [[g]] = await pool.query(
    "SELECT COUNT(*) AS c, COALESCE(SUM(grn_value), 0) AS v FROM grn_master WHERE status = 'POSTED' AND grn_date BETWEEN ? AND ?", [from, to]);
  const [[k]] = await pool.query(
    `SELECT COALESCE(SUM(d.accepted_qty * ${KG}), 0) AS kg FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN materials m ON m.id = d.material_id
      WHERE g.status = 'POSTED' AND g.grn_date BETWEEN ? AND ?`, [from, to]);
  const [[w]] = await pool.query(
    `SELECT COUNT(DISTINCT p.id) AS pos, COUNT(*) AS line_count,
            COALESCE(SUM((d.ordered_qty - COALESCE(x.q, 0)) * d.line_total / d.ordered_qty), 0) AS v
       FROM purchase_order_details d JOIN purchase_order_master p ON p.id = d.po_id
       LEFT JOIN (SELECT gd.po_detail_id, SUM(gd.accepted_qty) AS q FROM grn_details gd JOIN grn_master gm ON gm.id = gd.grn_id
                   WHERE gm.status = 'POSTED' GROUP BY gd.po_detail_id) x ON x.po_detail_id = d.id
      WHERE p.status IN ('APPROVED','ISSUED','PARTIALLY_RECEIVED') AND d.ordered_qty > COALESCE(x.q, 0)`);
  const [latest] = await pool.query(
    `SELECT p.id, p.po_number, p.total_amount, vn.vendor_name FROM purchase_order_master p JOIN vendors vn ON vn.id = p.vendor_id
      WHERE p.status <> 'CANCELLED' ORDER BY p.id DESC LIMIT 5`);
  return { purchase_orders: n(po.c), purchase_amount: r2(po.v), grns: n(g.c), received_value: r2(g.v), received_kg: r3(k.kg),
    awaiting_goods: { purchase_orders: n(w.pos), lines: n(w.line_count), value: r2(w.v) },
    latest: latest.map((x) => ({ ...x, total_amount: n(x.total_amount) })) };
}

async function expiryPart() {
  const [rows] = await pool.query(
    `SELECT b.batch_no, p.product_name, r.sku_code, r.packing_size_label, DATE_FORMAT(u.use_by, '%Y-%m-%d') AS use_by_date,
            SUM(s.available_qty) AS packs, IF(u.use_by < CURDATE(), 'EXPIRED', 'EXPIRING') AS status
       FROM finished_goods_stock s
       JOIN (SELECT batch_id, packing_rate_id, MIN(use_by_date) AS use_by FROM packing_details WHERE status <> 'CANCELLED'
              GROUP BY batch_id, packing_rate_id) u ON u.batch_id = s.batch_id AND u.packing_rate_id = s.packing_rate_id
       JOIN batch_master b ON b.id = s.batch_id JOIN product_packing_rates r ON r.id = s.packing_rate_id JOIN product_master p ON p.id = r.product_id
      WHERE s.available_qty > 0 AND u.use_by <= DATE_ADD(CURDATE(), INTERVAL ? DAY)
      GROUP BY b.id, r.id, p.id, u.use_by ORDER BY u.use_by`, [EXPIRING_DAYS]);
  const sum = (status) => {
    const list = rows.filter((x) => x.status === status);
    return { packs: list.reduce((a, x) => a + n(x.packs), 0), batches: new Set(list.map((x) => x.batch_no)).size };
  };
  return { expiring_days: EXPIRING_DAYS, expired: sum('EXPIRED'), expiring: sum('EXPIRING'), items: rows.map((x) => ({ ...x, packs: n(x.packs) })) };
}

const STAGE_LABEL = { AWAITING_ACCEPTANCE: 'Waiting to accept', PRODUCTION_PENDING: 'Production pending', IN_PRODUCTION: 'In production',
  READY: 'Ready to bill / send', PARTIALLY_DELIVERED: 'Partly delivered', DELIVERED: 'Delivered' };
function stageOf(o) {
  const t = o.totals;
  if (['DELIVERED', 'CLOSED'].includes(o.status) || (t.ordered > 0 && t.delivered >= t.ordered)) return 'DELIVERED';
  if (o.status === 'PENDING') return 'AWAITING_ACCEPTANCE';
  if (t.delivered > 0) return 'PARTIALLY_DELIVERED';
  if (o.production_requests.some((p) => p.batches.some((b) => b.status !== 'COMPLETED'))) return 'IN_PRODUCTION';
  return o.lines.some((l) => l.short > 0) ? 'PRODUCTION_PENDING' : 'READY';
}

async function ordersPart(from, to) {
  const [ids] = await pool.query(
    "SELECT id FROM sales_orders WHERE status NOT IN ('REJECTED','CANCELLED') AND order_date BETWEEN ? AND ? ORDER BY id DESC LIMIT 200", [from, to]);
  const today = ymd(new Date());
  const days = (a, b) => Math.max(0, Math.round((new Date(b) - new Date(a)) / 86400000));
  const items = (await orderTracking.track(ids.map((x) => x.id))).map((o) => {
    const stage = stageOf(o);
    const sent = o.dispatches.filter((d) => d.status === 'DELIVERED').map((d) => d.date).sort();
    return { order_id: o.id, order_no: o.order_no, customer_name: o.customer_name, order_date: o.order_date, stage, stage_label: STAGE_LABEL[stage],
      ordered: o.totals.ordered, delivered: o.totals.delivered, pending_days: days(o.order_date, today),
      turnaround_days: sent.length ? days(o.order_date, sent[sent.length - 1]) : null, late: o.overdue };
  });
  const delivered = items.filter((o) => o.stage === 'DELIVERED').length;
  items.sort((a, b) => (a.stage === 'DELIVERED') - (b.stage === 'DELIVERED') || b.pending_days - a.pending_days);
  return { summary: { open: items.length - delivered, delivered }, items: items.slice(0, 10) };
}

async function recentPart() {
  const q = async (sql, type, icon, module) => (await pool.query(sql))[0].map((x) => ({ ...x, type, icon, module }));
  const AT = (c) => `DATE_FORMAT(${c}, '%Y-%m-%d %H:%i:%s') AS at`;
  const lists = await Promise.all([
    q(`SELECT batch_no AS title, 'Batch created' AS text, ${AT('created_at')} FROM batch_master ORDER BY id DESC LIMIT 4`, 'batch', 'factory', 'Production'),
    q(`SELECT order_no AS title, 'Sales order received' AS text, ${AT('created_at')} FROM sales_orders ORDER BY id DESC LIMIT 4`, 'order', 'clipboard-list-outline', 'Sales'),
    q(`SELECT invoice_no AS title, 'Invoice raised' AS text, ${AT('created_at')} FROM sales_invoices WHERE status = 'POSTED' ORDER BY id DESC LIMIT 4`, 'invoice', 'receipt', 'Sales'),
    q(`SELECT po_number AS title, 'Purchase order created' AS text, ${AT('created_at')} FROM purchase_order_master ORDER BY id DESC LIMIT 4`, 'po', 'cart-outline', 'Purchase'),
  ]);
  return lists.flat().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 10);
}

async function main(q = {}, user) {
  const { from, to } = range(q);
  const rep = await salesReport.report({ from, to }, user);
  const [[ord]] = await pool.query(
    `SELECT COALESCE(SUM(d.quantity + d.free_qty), 0) AS packets FROM sales_order_details d JOIN sales_orders o ON o.id = d.order_id
      WHERE o.status NOT IN ('REJECTED','CANCELLED') AND o.order_date BETWEEN ? AND ?`, [from, to]);
  const [[open]] = await pool.query("SELECT COUNT(*) AS c FROM sales_orders WHERE status IN ('PENDING','ACCEPTED','PARTIALLY_DELIVERED')");
  const [[pend]] = await pool.query("SELECT COUNT(*) AS c FROM sales_credit_notes WHERE status = 'POSTED' AND settlement_status = 'PENDING'");
  const dispatch = await dispatchSvc.summary();
  const [[sent]] = await pool.query("SELECT COUNT(*) AS c FROM sales_dispatches WHERE status = 'DELIVERED' AND DATE(delivered_at) BETWEEN ? AND ?", [from, to]);
  const weights = await weightPart(from, to);
  return {
    filter: { from, to },
    stock: await stockPart(rep.position.raw_stock_value),
    production: await productionPart(from, to),
    sales: { sales: rep.sales.taxable, billed: rep.sales.billed, invoices: rep.sales.invoices, packets: rep.sales.packets, kg: rep.sales.kg,
      orders: rep.sales.orders, ordered_packets: n(ord.packets), open_orders: n(open.c),
      returns: { value: rep.returns.total, pending: n(pend.c) }, dispatch: { in_transit: n(dispatch.in_transit), delivered: n(sent.c) } },
    profit: { profit: rep.profit.profit, margin_percent: rep.profit.margin_percent },
    ...weights,
    purchase: await purchasePart(from, to),
    position: { receivable: rep.position.receivable, payable: rep.position.payable },
    cash: rep.cash,
    expiry: await expiryPart(),
    orders: await ordersPart(from, to),
    recent: await recentPart(),
  };
}

module.exports = { main };