// Sales Order Tracking: where every customer order is now, what is finished and what is still pending.
//
//   Accepted -> Materials -> Batching -> Filtering -> Roasting -> Grinding -> Blending -> Lab Testing -> Packing
//            -> Invoice -> Dispatch -> Delivered -> Payment
//
// Nothing new is stored: it is worked out from sales orders, production requests (+ their batches), invoices, dispatches and receipts.
// Step status:  DONE | CURRENT (happening now) | PARTIAL (part done, part still to do) | PENDING | SKIPPED (not needed, e.g. served from stock)
// Production steps are SKIPPED when the order is served from finished goods stock (no production request, nothing short).
// With several batches, a production step is CURRENT when any batch is in it, DONE when every batch has passed it, PARTIAL otherwise.
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const fg = require('./finishedGoodsService');
const orders = require('./salesOrderService');
const production = require('./productionRequestService');

const EPS = 0.0005;
// ---- timing helpers. Times are 'YYYY-MM-DD HH:MM:SS' strings of the database clock; a value of 10 letters is a date without a time.
const minT = (a) => a.filter(Boolean).map(String).sort()[0] || null;
const maxT = (a) => a.filter(Boolean).map(String).sort().slice(-1)[0] || null;
const hasTime = (t) => !!t && String(t).length > 10;
const secsBetween = (a, b) => (hasTime(a) && hasTime(b) ? Math.max(Math.round((Date.parse(`${String(b).slice(0, 19).replace(' ', 'T')}Z`) - Date.parse(`${String(a).slice(0, 19).replace(' ', 'T')}Z`)) / 1000), 0) : null);
// document time = when it was saved; a back-dated document only has its date
const docTime = (date, created) => (date && created && String(date).slice(0, 10) !== String(created).slice(0, 10) ? String(date).slice(0, 10) : created || date || null);
const num = (x) => Number(x) || 0;
const day = (d) => (d ? String(d instanceof Date ? d.toISOString() : d).slice(0, 10) : null);
const todayStr = () => new Date().toISOString().slice(0, 10);

const STEPS = [
  { key: 'ACCEPT', label: 'Order accepted', phase: 'ACCEPT' },
  { key: 'MATERIAL', label: 'Raw materials', phase: 'PRODUCTION' },
  { key: 'BATCHING', label: 'Batching', phase: 'PRODUCTION' },
  { key: 'FILTERING', label: 'Filtering', phase: 'PRODUCTION' },
  { key: 'ROASTING', label: 'Roasting', phase: 'PRODUCTION' },
  { key: 'GRINDING', label: 'Grinding', phase: 'PRODUCTION' },
  { key: 'BLENDING', label: 'Blending', phase: 'PRODUCTION' },
  { key: 'LAB_TESTING', label: 'Lab testing', phase: 'PRODUCTION' },
  { key: 'PACKING', label: 'Packing', phase: 'PRODUCTION' },
  { key: 'INVOICE', label: 'Invoice', phase: 'INVOICE' },
  { key: 'DISPATCH', label: 'Dispatch', phase: 'DISPATCH' },
  { key: 'DELIVERED', label: 'Delivered', phase: 'DISPATCH' },
  { key: 'PAYMENT', label: 'Payment', phase: 'PAYMENT' },
];
const BATCH_STEPS = ['BATCHING', 'FILTERING', 'ROASTING', 'GRINDING', 'BLENDING', 'LAB_TESTING', 'PACKING'];
const BATCH_ORDER = [...BATCH_STEPS, 'COMPLETED'];
const PHASES = ['ACCEPT', 'PRODUCTION', 'INVOICE', 'DISPATCH', 'PAYMENT', 'COMPLETED', 'REJECTED', 'CANCELLED'];
const INDENT_DEAD = ['REJECTED', 'CANCELLED', 'CLOSED'];

// status of one batch at one production step
function batchStepStatus(b, key) {
  const cur = BATCH_ORDER.indexOf(b.stage);
  const i = BATCH_ORDER.indexOf(key);
  const finished = b.status === 'COMPLETED' || b.stage === 'COMPLETED';
  if (key === 'FILTERING' && !b.has_filtering && (finished || cur > i || !b.needs_filtering)) return 'SKIPPED';
  if (key === 'LAB_TESTING' && !b.has_lab && (finished || cur > i)) return 'SKIPPED';
  if (finished || i < cur) return 'DONE';
  if (i === cur) return 'CURRENT';
  return 'PENDING';
}

// many batches / the part not yet batched -> one status for the step
function combine(list) {
  const act = list.filter((x) => x !== 'SKIPPED');
  if (!list.length) return 'PENDING';
  if (!act.length) return 'SKIPPED';
  if (act.includes('CURRENT')) return 'CURRENT';
  if (act.every((x) => x === 'DONE')) return 'DONE';
  if (act.every((x) => x === 'PENDING')) return 'PENDING';
  return 'PARTIAL';
}

/* --------------------------------------------------------------- data loading */
async function load(ids) {
  const [heads] = await pool.query(
    `SELECT o.id, o.order_no, o.order_date, o.delivery_date, o.status, o.total_amount, o.created_at, o.decided_at, o.cancelled_at, o.customer_id, c.customer_name, c.mobile AS customer_mobile, c.city AS customer_city
       FROM sales_orders o JOIN customers c ON c.id = o.customer_id WHERE o.id IN (?) ORDER BY o.id DESC`, [ids]);
  const [lines] = await pool.query(
    `SELECT d.id, d.order_id, d.product_id, d.packing_rate_id, d.quantity + d.free_qty AS quantity, d.is_free, p.product_name, r.packing_size_label, r.weight_grams
       FROM sales_order_details d JOIN product_master p ON p.id = d.product_id JOIN product_packing_rates r ON r.id = d.packing_rate_id
      WHERE d.order_id IN (?) ORDER BY d.id`, [ids]);
  const lineIds = lines.map((l) => l.id);
  const invoiced = await orders.deliveredByLine(pool, lineIds);
  const [sentRows] = lineIds.length ? await pool.query(
    `SELECT idt.order_detail_id AS id, SUM(dd.quantity) AS sent, SUM(IF(ds.status = 'DELIVERED', dd.quantity, 0)) AS delivered
       FROM sales_dispatch_details dd JOIN sales_dispatches ds ON ds.id = dd.dispatch_id AND ds.status <> 'CANCELLED'
       JOIN sales_invoice_details idt ON idt.id = dd.invoice_detail_id
      WHERE idt.order_detail_id IN (?) GROUP BY idt.order_detail_id`, [lineIds]) : [[]];
  const [retRows] = lineIds.length ? await pool.query(
    `SELECT idt.order_detail_id AS id, SUM(cd.undispatched_qty) AS q
       FROM sales_credit_note_details cd JOIN sales_credit_notes cn ON cn.id = cd.credit_note_id AND cn.status = 'POSTED'
       JOIN sales_invoice_details idt ON idt.id = cd.invoice_detail_id
      WHERE idt.order_detail_id IN (?) GROUP BY idt.order_detail_id`, [lineIds]) : [[]];
  const sent = new Map(sentRows.map((r) => [r.id, r]));
  const returned = new Map(retRows.map((r) => [r.id, num(r.q)]));
  const stock = await fg.availableByRate(pool, lines.map((l) => l.packing_rate_id));
  const godown = await fg.godownByRate(pool, lines.map((l) => l.packing_rate_id));   // bundled + still to be bundled

  const [invoices] = await pool.query(
    `SELECT id, order_id, invoice_no, invoice_date, created_at, total_amount,
            (SELECT SUM(x.quantity) FROM sales_invoice_details x WHERE x.invoice_id = sales_invoices.id) AS packets FROM sales_invoices WHERE order_id IN (?) AND status = 'POSTED' ORDER BY id`, [ids]);
  const [paid] = await pool.query(
    `SELECT i.order_id, SUM(rc.amount) AS amt FROM customer_receipts rc JOIN sales_invoices i ON i.id = rc.invoice_id
      WHERE i.order_id IN (?) AND i.status = 'POSTED' AND rc.status = 'POSTED' GROUP BY i.order_id`, [ids]);
  const [credits] = await pool.query(
    `SELECT i.order_id, SUM(cn.total_amount) AS amt FROM sales_credit_notes cn JOIN sales_invoices i ON i.id = cn.invoice_id
      WHERE i.order_id IN (?) AND cn.status = 'POSTED' AND ${S.cnBalanceSql('cn')} GROUP BY i.order_id`, [ids]);
  const [receipts] = await pool.query(
    `SELECT i.order_id, rc.receipt_no, rc.receipt_date, rc.created_at, rc.amount FROM customer_receipts rc JOIN sales_invoices i ON i.id = rc.invoice_id
      WHERE i.order_id IN (?) AND i.status = 'POSTED' AND rc.status = 'POSTED' ORDER BY rc.id`, [ids]);
  const [dispatches] = await pool.query(
    `SELECT i.order_id, ds.id, ds.dispatch_no, ds.dispatch_date, ds.created_at, ds.status, ds.vehicle_no, ds.total_qty, ds.delivered_at, ds.product_received_at, ds.product_received_file
       FROM sales_dispatches ds JOIN sales_invoices i ON i.id = ds.invoice_id
      WHERE i.order_id IN (?) AND ds.status <> 'CANCELLED' ORDER BY ds.id`, [ids]);

  // production requests of these orders, their batches and what is left to batch
  const [reqs] = await pool.query(
    `SELECT q.id, q.order_id, q.status, q.request_no, q.product_id, q.planned_kg, q.created_at, p.product_name
       FROM production_requests q JOIN product_master p ON p.id = q.product_id
      WHERE q.order_id IN (?) AND q.status <> 'CANCELLED' ORDER BY q.id`, [ids]);
  const reqIds = reqs.map((r) => r.id);
  const prog = await production.progress(pool, reqIds);
  const batchIds = [...prog.values()].flatMap((p) => p.batches.map((b) => b.batch_id));
  const [bx] = batchIds.length ? await pool.query(
    `SELECT b.id, b.needs_filtering, b.hold_reason,
            EXISTS(SELECT 1 FROM filtering_details f WHERE f.batch_id = b.id) AS has_filtering,
            EXISTS(SELECT 1 FROM lab_tests t WHERE t.batch_id = b.id AND t.stage = 'FINISHED_PRODUCT') AS has_lab
       FROM batch_master b WHERE b.id IN (?)`, [batchIds]) : [[]];
  const bExtra = new Map(bx.map((b) => [b.id, b]));
  const times = await batchTimes(batchIds);
  const [[clock]] = await pool.query('SELECT NOW() AS now');
  const [indentRows] = reqIds.length ? await pool.query(
    `SELECT DISTINCT l.request_id FROM production_request_indents l JOIN indent_master im ON im.id = l.indent_id
      WHERE l.request_id IN (?) AND im.status NOT IN (?)`, [reqIds, INDENT_DEAD]) : [[]];
  const hasIndent = new Set(indentRows.map((r) => r.request_id));

  // ingredient check only for requests that still have something to batch
  const material = new Map();
  const covered = await production.coveredByStock(pool, reqs);
  for (const r of reqs) {
    const p = prog.get(r.id);
    const left = S.r3(Math.max(num(r.planned_kg) - p.batched_kg, 0));
    if (covered.has(r.id) && p.active === 0) { material.set(r.id, { state: 'DONE', left: 0 }); continue; }   // the godown already has these packets
    if (left <= EPS) { material.set(r.id, { state: 'DONE', left }); continue; }
    const chk = await production.materialCheck(pool, r.product_id, left);
    let state = 'READY';
    if (!chk.recipe || !chk.ingredients.length || chk.missing_qty.length) state = 'NO_RECIPE';
    else if (!chk.ready) state = hasIndent.has(r.id) ? 'INDENT_RAISED' : 'SHORT';
    material.set(r.id, { state, left, short: chk.short.map((s) => `${s.material_name} ${s.short} ${s.unit}`) });
  }
  return { heads, lines, invoiced, sent, returned, stock, godown, invoices, paid, credits, receipts, dispatches, reqs, prog, bExtra, material, times, now: clock.now };
}

// start and end of every production step, per batch: Map(batch_id -> { BATCHING: { start, end }, ... })
async function batchTimes(batchIds) {
  const out = new Map(batchIds.map((id) => [id, {}]));
  if (!batchIds.length) return out;
  const get = async (sql) => (await pool.query(sql, [batchIds]))[0];
  const [batches, filtering, roasting, grinding, blending, sessions, lab, packing] = await Promise.all([
    get('SELECT id AS batch_id, created_at, batching_completed_at, fp_qc_at, completed_at FROM batch_master WHERE id IN (?)'),
    get('SELECT batch_id, MIN(start_time) AS a, MAX(end_time) AS z FROM filtering_details WHERE batch_id IN (?) GROUP BY batch_id'),
    get('SELECT batch_id, MIN(start_time) AS a, MAX(end_time) AS z FROM roasting_details WHERE batch_id IN (?) GROUP BY batch_id'),
    get('SELECT batch_id, MIN(input_time) AS a, MAX(output_time) AS z FROM grinding_details WHERE batch_id IN (?) GROUP BY batch_id'),
    get('SELECT batch_id, MIN(start_time) AS a, MAX(end_time) AS z FROM blending_details WHERE batch_id IN (?) GROUP BY batch_id'),
    get('SELECT batch_id, MIN(start_time) AS a, MAX(actual_end) AS z FROM blending_sessions WHERE batch_id IN (?) GROUP BY batch_id'),
    get("SELECT batch_id, MIN(COALESCE(started_at, created_at)) AS a, MAX(approved_at) AS z FROM lab_tests WHERE stage = 'FINISHED_PRODUCT' AND batch_id IN (?) GROUP BY batch_id"),
    get("SELECT batch_id, MIN(created_at) AS a, MAX(created_at) AS z FROM packing_details WHERE status <> 'CANCELLED' AND batch_id IN (?) GROUP BY batch_id"),
  ]);
  const put = (rows, key) => rows.forEach((r) => { const t = out.get(r.batch_id); const o = t[key] || {}; t[key] = { start: minT([o.start, r.a]), end: maxT([o.end, r.z]) }; });
  put(filtering, 'FILTERING'); put(roasting, 'ROASTING'); put(grinding, 'GRINDING');
  put(blending, 'BLENDING'); put(sessions, 'BLENDING'); put(lab, 'LAB_TESTING'); put(packing, 'PACKING');
  batches.forEach((b) => {
    const t = out.get(b.batch_id);
    t.BATCHING = { start: b.created_at, end: b.batching_completed_at };
    if (b.fp_qc_at && t.LAB_TESTING) t.LAB_TESTING.end = b.fp_qc_at;
    if (b.completed_at) t.PACKING = { start: (t.PACKING || {}).start || null, end: maxT([(t.PACKING || {}).end, b.completed_at]) };
  });
  return out;
}

// adds start / end / how long to the steps of one order (only where the time is really known)
function addTimes(h, D, st, batches) {
  const mine = (list) => list.filter((x) => x.order_id === h.id);
  const put = (key, start, end, events) => {
    const s = st[key];
    if (!s || s.status === 'SKIPPED' || (s.status === 'PENDING' && !(events && events.length))) return;
    const done = s.status === 'DONE';
    const running = !done && s.status !== 'PENDING' && !events;
    s.started_at = start || null;
    s.ended_at = done ? end || null : null;
    s.took_secs = done ? secsBetween(start, end) : null;
    s.running_secs = running ? secsBetween(start, D.now) : null;
    if (events && events.length) s.events = events;
  };
  put('ACCEPT', docTime(h.order_date, h.created_at), h.decided_at);
  if (['REJECTED', 'CANCELLED'].includes(h.status)) st.ACCEPT.ended_at = (h.status === 'CANCELLED' ? h.cancelled_at : h.decided_at) || null;
  // raw materials: from the production request until the first batch was started with them
  put('MATERIAL', minT(mine(D.reqs).map((r) => r.created_at)), minT(batches.map((b) => ((D.times.get(b.batch_id) || {}).BATCHING || {}).start)));
  BATCH_STEPS.forEach((k) => {
    const t = batches.map((b) => (D.times.get(b.batch_id) || {})[k]).filter(Boolean);
    put(k, minT(t.map((x) => x.start)), maxT(t.map((x) => x.end)));
  });
  const doc = (key, events) => put(key, minT(events.map((e) => e.at)), maxT(events.map((e) => e.at)), events);
  const sent = mine(D.dispatches);
  doc('INVOICE', mine(D.invoices).map((i) => ({ text: i.invoice_no, qty: num(i.packets), at: docTime(i.invoice_date, i.created_at) })));
  doc('DISPATCH', sent.map((d) => ({ text: d.dispatch_no, qty: num(d.total_qty), at: docTime(d.dispatch_date, d.created_at) })));
  doc('DELIVERED', sent.filter((d) => d.status === 'DELIVERED').map((d) => ({ text: d.dispatch_no, qty: num(d.total_qty), at: d.delivered_at })));
  doc('PAYMENT', mine(D.receipts).map((r) => ({ text: r.receipt_no, amount: num(r.amount), at: docTime(r.receipt_date, r.created_at) })));
}

/* --------------------------------------------------------------- one order */
function build(h, D) {
  const lines = D.lines.filter((l) => l.order_id === h.id);
  const closed = h.status === 'CLOSED';
  const dead = ['REJECTED', 'CANCELLED'].includes(h.status);
  const waiting = h.status === 'PENDING';
  const open = S.ORDER_OPEN.includes(h.status);

  const allLeft = new Map(D.godown);
  const stockLeft = new Map(D.stock);   // paid line first, then the free line of the same pack size
  const L = lines.map((l) => {
    const inv = D.invoiced.get(l.id) || 0;
    const s = D.sent.get(l.id) || { sent: 0, delivered: 0 };
    const back = D.returned.get(l.id) || 0;
    const ordered = num(l.quantity);
    const eff = closed ? inv : ordered;                       // a short-closed order only needs what was invoiced
    const pending = Math.max(eff - inv, 0);
    const inStock = stockLeft.get(l.packing_rate_id) || 0;
    stockLeft.set(l.packing_rate_id, Math.max(inStock - pending, 0));
    const all = allLeft.get(l.packing_rate_id) || 0;
    allLeft.set(l.packing_rate_id, Math.max(all - pending, 0));
    return { id: l.id, product_name: l.product_name, pack: l.packing_size_label, is_free: Number(l.is_free) === 1, ordered, invoiced: inv, dispatched: num(s.sent), delivered: num(s.delivered),
      returned_unsent: back, to_invoice: pending, in_stock: inStock, short: Math.max(pending - all, 0), eff };
  });
  const tot = (k) => L.reduce((t, l) => t + num(l[k]), 0);
  const eff = tot('eff'); const invd = tot('invoiced'); const sentQ = tot('dispatched'); const delQ = tot('delivered'); const back = tot('returned_unsent');

  // ----- production -----
  const reqs = D.reqs.filter((r) => r.order_id === h.id).map((r) => {
    const p = D.prog.get(r.id);
    const m = D.material.get(r.id) || { state: 'DONE', left: 0 };
    return {
      id: r.id, request_no: r.request_no, product_name: r.product_name, planned_kg: num(r.planned_kg), batched_kg: p.batched_kg, packed_kg: p.packed_kg,
      to_batch_kg: m.left, material_state: m.state, short: m.short || [],
      batches: p.batches.filter((b) => b.status !== 'CANCELLED').map((b) => {
        const x = D.bExtra.get(b.batch_id) || {};
        return { batch_id: b.batch_id, batch_no: b.batch_no, status: b.status, stage: b.stage, planned_kg: b.planned_kg, packed_kg: b.packed_kg, packed_packets: b.packed_packets,
          on_hold: b.status === 'ON_HOLD', hold_reason: x.hold_reason || null, needs_filtering: !!x.needs_filtering, has_filtering: !!x.has_filtering, has_lab: !!x.has_lab };
      }),
    };
  });
  const allBatches = reqs.flatMap((r) => r.batches.map((b) => ({ ...b, request_no: r.request_no, product_name: r.product_name })));
  const shortNow = open && L.some((l) => l.short > 0);
  const needProd = reqs.length > 0 || shortNow;
  const left = reqs.reduce((t, r) => t + r.to_batch_kg, 0);

  const st = {};
  const set = (key, status, note, extra) => { st[key] = { status, note: note || null, ...(extra || {}) }; };

  // accept
  if (dead) set('ACCEPT', 'PENDING', h.status === 'REJECTED' ? 'Order was rejected' : 'Order was cancelled');
  else if (waiting) set('ACCEPT', 'CURRENT', 'Waiting to be accepted');
  else set('ACCEPT', 'DONE');

  // production
  if (dead || waiting) {
    ['MATERIAL', ...BATCH_STEPS].forEach((k) => set(k, 'PENDING'));
  } else if (!needProd) {
    ['MATERIAL', ...BATCH_STEPS].forEach((k) => set(k, 'SKIPPED', 'Served from stock'));
  } else if (!reqs.length) {
    ['MATERIAL', ...BATCH_STEPS].forEach((k) => set(k, 'PENDING', k === 'MATERIAL' ? 'Not enough stock - production request not raised yet' : null));
  } else {
    // raw materials
    const ms = reqs.map((r) => (r.material_state === 'DONE' || r.material_state === 'READY' ? 'DONE' : 'CURRENT'));
    const bad = reqs.filter((r) => ['SHORT', 'INDENT_RAISED', 'NO_RECIPE'].includes(r.material_state));
    const mNote = bad.length ? bad.map((r) => `${r.request_no}: ${r.material_state === 'INDENT_RAISED' ? 'waiting for purchase' : r.material_state === 'NO_RECIPE' ? 'recipe quantity missing' : 'ingredients short'}`).join(' · ')
      : reqs.some((r) => r.material_state === 'READY') ? 'Ready to start the batch' : null;
    set('MATERIAL', ms.includes('CURRENT') ? 'CURRENT' : 'DONE', mNote, { short: bad.flatMap((r) => r.short) });
    // batch steps: every batch, plus the part that is not batched yet (counts as pending everywhere)
    BATCH_STEPS.forEach((k) => {
      const list = allBatches.map((b) => batchStepStatus(b, k));
      if (left > EPS) list.push('PENDING');
      const status = combine(list);
      const here = allBatches.filter((b) => batchStepStatus(b, k) === 'CURRENT');
      let note = null;
      if (here.length) note = `${here.map((b) => `${b.batch_no}${b.on_hold ? ' (on hold)' : ''}`).join(', ')} in ${k === 'BATCHING' ? 'batching' : 'this step'}`;
      else if (status === 'PARTIAL') {
        const real = allBatches.map((b) => batchStepStatus(b, k)).filter((x) => x !== 'SKIPPED');
        note = k === 'BATCHING' && left > EPS ? `${S.r3(left)} kg still to batch` : `${real.filter((x) => x === 'DONE').length} of ${real.length} batches done${left > EPS ? ', rest not batched yet' : ''}`;
      }
      else if (status === 'PENDING' && !allBatches.length) note = 'Batch not started yet';
      set(k, status, note, { batches: here.map((b) => b.batch_no), on_hold: here.some((b) => b.on_hold) });
    });
  }

  // Every packet of the order is invoiced: nothing more has to be made for it. Production steps that never ran for this order
  // (its packets came from other stock) are not needed, so a delivered and paid order is COMPLETED.
  if (!dead && !waiting && eff > 0 && invd >= eff - 1e-9) {
    ['MATERIAL', ...BATCH_STEPS].forEach((k) => { if (st[k].status !== 'DONE') set(k, 'SKIPPED', 'Supplied from stock'); });
    if (!allBatches.length) ['MATERIAL', ...BATCH_STEPS].forEach((k) => set(k, 'SKIPPED', 'Supplied from stock'));
  }

  // invoice / dispatch / delivered / payment
  if (dead || waiting) {
    ['INVOICE', 'DISPATCH', 'DELIVERED', 'PAYMENT'].forEach((k) => set(k, 'PENDING'));
  } else {
    const q = (a, b) => (b <= 0 && a <= 0 ? 'SKIPPED' : a >= b - 1e-9 ? 'DONE' : a > 0 ? 'PARTIAL' : 'PENDING');
    const sentNeed = Math.max(eff - back, 0);
    if (closed && invd <= 0) {
      ['INVOICE', 'DISPATCH', 'DELIVERED', 'PAYMENT'].forEach((k) => set(k, 'SKIPPED', 'Order closed without supply'));
    } else {
      set('INVOICE', q(invd, eff), `${invd} of ${eff} packets invoiced`);
      set('DISPATCH', q(sentQ, sentNeed), `${sentQ} of ${sentNeed} packets sent`);
      set('DELIVERED', q(delQ, sentNeed), `${delQ} of ${sentNeed} packets delivered`);
      const billed = D.invoices.filter((i) => i.order_id === h.id).reduce((t, i) => t + num(i.total_amount), 0);
      const got = num((D.paid.find((p) => p.order_id === h.id) || {}).amt);
      const cr = num((D.credits.find((p) => p.order_id === h.id) || {}).amt);
      const owe = S.r2(billed - got - cr);
      set('PAYMENT', billed <= 0 ? 'PENDING' : owe <= 0.004 ? (st.INVOICE.status === 'DONE' ? 'DONE' : 'PARTIAL') : got > 0 ? 'PARTIAL' : 'PENDING',
        billed <= 0 ? 'Nothing invoiced yet' : owe <= 0.004 ? 'Fully paid' : `To collect Rs ${owe.toLocaleString('en-IN')}`, { billed, received: S.r2(got), to_collect: Math.max(owe, 0) });
    }
  }

  addTimes(h, D, st, allBatches);
  const steps = STEPS.map((s) => ({ key: s.key, label: s.label, phase: s.phase, ...st[s.key] }));
  const active = steps.filter((s) => s.status !== 'SKIPPED');
  const doneCount = active.filter((s) => s.status === 'DONE').length;
  const now = active.filter((s) => s.status === 'CURRENT' || s.status === 'PARTIAL');
  const nextStep = active.find((s) => s.status !== 'DONE');
  let phase;
  if (dead) phase = h.status;
  else if (!nextStep) phase = 'COMPLETED';
  else phase = nextStep.phase;
  // what is happening now: the running steps, otherwise the next one waiting
  const current = dead ? [] : now.length ? now : nextStep ? [nextStep] : [];

  return {
    id: h.id, order_no: h.order_no, order_date: day(h.order_date), delivery_date: day(h.delivery_date), status: h.status, total_amount: num(h.total_amount),
    customer_id: h.customer_id, customer_name: h.customer_name, customer_mobile: h.customer_mobile, customer_city: h.customer_city,
    placed_at: st.ACCEPT.started_at,
    finished_at: phase === 'COMPLETED' ? maxT(steps.map((s) => s.ended_at)) : dead ? st.ACCEPT.ended_at : null,
    total_secs: secsBetween(st.ACCEPT.started_at, phase === 'COMPLETED' ? maxT(steps.map((s) => s.ended_at)) : dead ? st.ACCEPT.ended_at : D.now),
    phase, overdue: !!h.delivery_date && day(h.delivery_date) < todayStr() && !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(phase) && !(invd >= eff && delQ >= Math.max(eff - back, 0) && eff > 0),
    progress_percent: dead || !active.length ? 0 : Math.round((doneCount / active.length) * 100),
    current_steps: current.map((s) => ({ key: s.key, label: s.label, note: s.note })),
    completed: active.filter((s) => s.status === 'DONE').map((s) => s.label),
    in_progress: now.map((s) => s.label),
    pending: dead ? [] : active.filter((s) => s.status === 'PENDING' || s.status === 'PARTIAL').map((s) => s.label),
    skipped: steps.filter((s) => s.status === 'SKIPPED').map((s) => s.label),
    steps,
    totals: { ordered: eff, invoiced: invd, dispatched: sentQ, delivered: delQ },
    lines: L.map(({ eff: _e, ...x }) => x),
    production_requests: reqs,
    invoices: D.invoices.filter((i) => i.order_id === h.id).map((i) => ({ id: i.id, invoice_no: i.invoice_no, invoice_date: day(i.invoice_date), at: docTime(i.invoice_date, i.created_at), total_amount: num(i.total_amount) })),
    dispatches: D.dispatches.filter((d) => d.order_id === h.id).map((d) => ({ id: d.id, delivered_at: d.delivered_at, product_received_at: d.product_received_at, has_receive_photo: !!d.product_received_file, dispatch_no: d.dispatch_no, date: day(d.dispatch_date), at: docTime(d.dispatch_date, d.created_at), status: d.status, vehicle_no: d.vehicle_no, qty: num(d.total_qty) })),
  };
}

async function track(ids) {
  if (!ids.length) return [];
  const D = await load(ids);
  return D.heads.map((h) => build(h, D));
}

/* --------------------------------------------------------------- API */
// All orders (newest first) with their tracking. Query: search, customer_id, phase, overdue=true, from, to, page, limit
async function list(q = {}) {
  const { page, limit, offset } = v.paging(q);
  const where = []; const args = [];
  const search = v.clean(q.search);
  if (search) { where.push('(o.order_no LIKE ? OR c.customer_name LIKE ? OR o.customer_ref LIKE ?)'); args.push(`%${search}%`, `%${search}%`, `%${search}%`); }
  if (q.customer_id) { where.push('o.customer_id = ?'); args.push(v.toId(q.customer_id, 'customer')); }
  const date = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || '')) ? x : null);
  if (date(q.from)) { where.push('o.order_date >= ?'); args.push(q.from); }
  if (date(q.to)) { where.push('o.order_date <= ?'); args.push(q.to); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [idRows] = await pool.query(
    `SELECT o.id FROM sales_orders o JOIN customers c ON c.id = o.customer_id ${w} ORDER BY o.id DESC LIMIT 1000`, args);
  const all = await track(idRows.map((r) => r.id));

  const summary = Object.fromEntries(PHASES.map((p) => [p, 0]));
  all.forEach((o) => { summary[o.phase] += 1; });
  summary.ALL = all.length;
  summary.OVERDUE = all.filter((o) => o.overdue).length;
  summary.IN_PROGRESS = all.filter((o) => !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(o.phase)).length;

  let items = all;
  // phase = one phase, a comma list (REJECTED,CANCELLED), IN_PROGRESS (everything still running) or ALL
  const phases = v.clean(q.phase) ? String(q.phase).toUpperCase().split(',').map((x) => x.trim()).filter(Boolean) : [];
  if (phases.includes('IN_PROGRESS')) items = items.filter((o) => !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(o.phase));
  else if (phases.length && !phases.includes('ALL')) items = items.filter((o) => phases.includes(o.phase));
  if (q.overdue === 'true') items = items.filter((o) => o.overdue);
  const total = items.length;
  return { items: items.slice(offset, offset + limit), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary };
}

async function detail(idRaw) {
  const id = v.toId(idRaw, 'order id');
  const [[o]] = await pool.query('SELECT id FROM sales_orders WHERE id = ?', [id]);
  if (!o) throw new AppError('Sales order not found', 404);
  return (await track([id]))[0];
}

module.exports = { list, detail, track, build, batchStepStatus, combine, STEPS, PHASES };
