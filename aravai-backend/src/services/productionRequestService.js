// Production Request = "product preparation" for a sales order that finished goods stock cannot cover (or to build stock).
// A request can be made in several batches (production_request_batches); each batch may be smaller than what is left.
//   planned_kg  = what the request asks for
//   batched_kg  = kg put into batches: a running batch counts with its planned kg, a completed batch with what it really packed
//   to_produce  = planned_kg - batched_kg (still to be put into a batch)
// Stage (worked out, never typed):
//   NO_RECIPE         the product has no recipe / the recipe has no quantity per kg
//   SHORT             something is still to be batched, ingredients for it are short and at least one short material has no open indent
//   WAITING_MATERIAL  every short material has an open indent (Purchase: Indent -> PO -> GRN)
//   READY             every ingredient for what is left is in stock                 -> Start batch
//   IN_PRODUCTION     everything is batched, a batch is still running              -> Batching ... Packing
//   COMPLETED         everything is batched and every batch is completed (packets are in finished goods stock)
//   CANCELLED
// Ingredient check: recipe quantity (kg of material for 1 kg of product) x kg still to make, against material stock.
// Per short material: procurement_status AVAILABLE | SHORTAGE_PENDING (no open indent) | INDENT_RAISED (open indent, not fully received).
// Indents are raised only for the materials the user selects (production_request_indents = one row per indent line).
// Batch gate: a batch started for a request is refused when any recipe ingredient is short for the batch kg (409 + the list).
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const indents = require('./indentService');
const fg = require('./finishedGoodsService');

const INDENT_DEAD = ['REJECTED', 'CANCELLED', 'CLOSED'];
const KG_EPS = 0.0005;

const HEAD_SELECT = `
  SELECT q.*, p.product_code, p.product_name, o.order_no, o.status AS order_status, c.customer_name,
         b.batch_no, b.status AS batch_status, b.current_stage AS batch_stage, b.production_date AS batch_date,
         im.indent_no, im.status AS indent_status, u.full_name AS created_by_name
    FROM production_requests q
    JOIN product_master p ON p.id = q.product_id
    JOIN users u ON u.id = q.created_by
    LEFT JOIN sales_orders o ON o.id = q.order_id
    LEFT JOIN customers c ON c.id = o.customer_id
    LEFT JOIN batch_master b ON b.id = q.batch_id
    LEFT JOIN indent_master im ON im.id = q.indent_id`;

const day = (d) => (d ? String(d).slice(0, 10) : null);

// Ingredient check: recipe (per kg) x kg against material stock. Quantities are in the material's own unit.
async function materialCheck(db, productId, plannedKg) {
  const [[rec]] = await db.query('SELECT id, recipe_no, version_no FROM recipe_master WHERE product_id = ? AND is_active = 1 ORDER BY version_no DESC LIMIT 1', [productId]);
  if (!rec) return { recipe: null, ingredients: [], missing_qty: [], short: [], ready: false, kg: Number(plannedKg) };
  const [rows] = await db.query(
    `SELECT d.material_id, d.quantity_kg, m.material_code, m.material_name, m.unit, m.current_stock
       FROM recipe_details d JOIN materials m ON m.id = d.material_id WHERE d.recipe_id = ? ORDER BY d.id`, [rec.id]);
  const ingredients = rows.map((r) => {
    const f = S.unitFactor(r.unit);
    const perKg = Number(r.quantity_kg);
    const required = S.r3(perKg * Number(plannedKg) * f);
    const stock = Number(r.current_stock);
    return { material_id: r.material_id, material_code: r.material_code, material_name: r.material_name, unit: r.unit || 'KG', // no unit yet (nothing received so far) = kg, like the recipe
      per_kg: perKg, required, in_stock: stock, short: S.r3(Math.max(required - stock, 0)), has_qty: perKg > 0 };
  });
  const missing = ingredients.filter((i) => !i.has_qty);
  const short = ingredients.filter((i) => i.short > 0);
  return { recipe: rec, kg: Number(plannedKg), ingredients, missing_qty: missing.map((i) => i.material_name), short, ready: !!ingredients.length && !missing.length && !short.length };
}

/* ---------- orders the godown can already supply ---------- */
// Set of request ids whose order can get all its packets of that product from the godown (bundled or not): nothing is left to make.
// The packets are given to the open orders in the order they came (oldest first), so one stock never covers two orders.
async function coveredByStock(db, requests) {
  const reqs = requests.filter((r) => r.order_id && r.status !== 'CANCELLED');
  const out = new Set();
  if (!reqs.length) return out;
  const [rows] = await db.query(
    `SELECT d.order_id, d.product_id, d.packing_rate_id, SUM(GREATEST(d.quantity + d.free_qty - COALESCE(x.q, 0), 0)) AS pending
       FROM sales_order_details d JOIN sales_orders o ON o.id = d.order_id
       LEFT JOIN (SELECT z.order_detail_id, SUM(z.quantity + z.free_qty) AS q FROM sales_invoice_details z
                    JOIN sales_invoices i ON i.id = z.invoice_id AND i.status = 'POSTED' GROUP BY z.order_detail_id) x ON x.order_detail_id = d.id
      WHERE d.product_id IN (?) AND o.status IN (?) GROUP BY d.order_id, d.product_id, d.packing_rate_id ORDER BY d.order_id`, [[...new Set(reqs.map((r) => r.product_id))], S.ORDER_OPEN]);
  const left = await fg.godownByRate(db, rows.map((r) => r.packing_rate_id));
  const state = new Map();   // order:product -> every pack size can be supplied
  for (const r of rows) {
    const need = Number(r.pending); const have = left.get(r.packing_rate_id) || 0; const k = `${r.order_id}:${r.product_id}`;
    left.set(r.packing_rate_id, Math.max(have - need, 0));
    state.set(k, (state.has(k) ? state.get(k) : true) && have >= need);
  }
  reqs.forEach((r) => { if (state.get(`${r.order_id}:${r.product_id}`)) out.add(r.id); });
  return out;
}

/* ---------- batches of each request ---------- */
// Map(request_id -> { batched_kg, packed_kg, packed_packets, active, closed, batches: [] })
async function progress(db, ids) {
  const map = new Map(ids.map((id) => [id, { batched_kg: 0, packed_kg: 0, packed_packets: 0, active: 0, closed: 0, batches: [] }]));
  if (!ids.length) return map;
  const [rows] = await db.query(
    `SELECT rb.request_id, rb.batch_id, rb.planned_kg, b.batch_no, b.status, b.current_stage, b.production_date,
            COALESCE((SELECT SUM(pd.accepted_weight) FROM packing_details pd WHERE pd.batch_id = rb.batch_id AND pd.status <> 'CANCELLED'), 0) AS packed_kg,
            COALESCE((SELECT SUM(pd.accepted_bag_count) FROM packing_details pd WHERE pd.batch_id = rb.batch_id AND pd.status <> 'CANCELLED'), 0) AS packed_packets
       FROM production_request_batches rb JOIN batch_master b ON b.id = rb.batch_id
      WHERE rb.request_id IN (?) ORDER BY rb.id`, [ids]);
  for (const x of rows) {
    const p = map.get(x.request_id);
    const planned = Number(x.planned_kg); const packedKg = Number(x.packed_kg);
    const cancelled = x.status === 'CANCELLED';
    const closed = x.status === 'COMPLETED' || x.current_stage === 'COMPLETED';
    // a completed batch counts for what it really packed, so an unpacked rest becomes "to produce" again
    const counted = cancelled ? 0 : closed ? Math.min(packedKg, planned) : planned;
    if (!cancelled) {
      p.batched_kg = S.r3(p.batched_kg + counted);
      p.packed_kg = S.r3(p.packed_kg + packedKg);
      p.packed_packets += Number(x.packed_packets);
      if (closed) p.closed += 1; else p.active += 1;
    }
    p.batches.push({ batch_id: x.batch_id, batch_no: x.batch_no, status: x.status, stage: x.current_stage, production_date: day(x.production_date),
      planned_kg: planned, counted_kg: S.r3(counted), packed_kg: S.r3(packedKg), packed_packets: Number(x.packed_packets) });
  }
  return map;
}

/* ---------- indents raised per material ---------- */
async function indentLinks(db, requestIds) {
  if (!requestIds.length) return [];
  const [rows] = await db.query(
    `SELECT l.request_id, l.indent_id, l.indent_detail_id, l.material_id, l.indented_qty, l.unit, im.indent_no, im.status AS indent_status,
            (SELECT d.id FROM indent_details d WHERE d.indent_id = l.indent_id AND d.material_id = l.material_id ORDER BY d.id DESC LIMIT 1) AS detail_now,
            (SELECT d.required_qty FROM indent_details d WHERE d.indent_id = l.indent_id AND d.material_id = l.material_id ORDER BY d.id DESC LIMIT 1) AS qty_now
       FROM production_request_indents l JOIN indent_master im ON im.id = l.indent_id
      WHERE l.request_id IN (?) ORDER BY l.id`, [requestIds]);
  const ord = await indents.orderedByLine(db, rows.map((r) => r.detail_now).filter(Boolean));
  return rows.map((r) => {
    const o = ord.get(r.detail_now) || { ordered: 0, accepted: 0 };
    const indented = Number(r.qty_now ?? r.indented_qty);
    const open = !INDENT_DEAD.includes(r.indent_status) && o.accepted < indented - S.EPS;
    return { request_id: r.request_id, indent_id: r.indent_id, indent_no: r.indent_no, indent_status: r.indent_status, material_id: r.material_id, unit: r.unit,
      indented_qty: indented, ordered_qty: o.ordered, received_qty: o.accepted, is_open: open };
  });
}

// ingredient rows + procurement status of each (links = indentLinks of this request)
function withProcurement(chk, links) {
  const ingredients = chk.ingredients.map((i) => {
    const mine = links.filter((l) => l.material_id === i.material_id);
    const open = mine.filter((l) => l.is_open).pop() || null;
    const last = open || mine[mine.length - 1] || null;
    return { ...i, procurement_status: i.short <= 0 ? 'AVAILABLE' : open ? 'INDENT_RAISED' : 'SHORTAGE_PENDING',
      indent: last ? { indent_id: last.indent_id, indent_no: last.indent_no, status: last.indent_status, indented_qty: last.indented_qty,
        ordered_qty: last.ordered_qty, received_qty: last.received_qty, is_open: last.is_open } : null };
  });
  return { ...chk, ingredients, short: ingredients.filter((i) => i.short > 0) };
}

function stageOf(h, chk, prog) {
  if (h.status === 'CANCELLED') return 'CANCELLED';
  if (['DELIVERED', 'CLOSED'].includes(h.order_status) && prog.active === 0) return 'COMPLETED';   // the order is already supplied (from other stock): nothing to make
  if (h.covered_by_stock) return 'COMPLETED';   // the godown has every packet the order still needs
  if (h.to_produce_kg <= KG_EPS && prog.active + prog.closed > 0) return prog.active > 0 ? 'IN_PRODUCTION' : 'COMPLETED';
  if (!chk.recipe || !chk.ingredients.length || chk.missing_qty.length) return 'NO_RECIPE';
  if (chk.ready) return 'READY';
  if (chk.short.every((s) => s.procurement_status === 'INDENT_RAISED')) return 'WAITING_MATERIAL';
  return 'SHORT';
}

const shapeHead = (r, prog) => {
  const planned = Number(r.planned_kg);
  const p = prog || { batched_kg: 0, packed_kg: 0, packed_packets: 0, active: 0, closed: 0, batches: [] };
  return {
    ...r, request_date: day(r.request_date), required_by: day(r.required_by), batch_date: day(r.batch_date), planned_kg: planned,
    batched_kg: p.batched_kg, packed_kg: p.packed_kg, packed_packets: p.packed_packets, to_produce_kg: S.r3(Math.max(planned - p.batched_kg, 0)),
    active_batches: p.active, completed_batches: p.closed, batch_count: p.active + p.closed, batches: p.batches,
    progress_percent: planned > 0 ? Math.min(100, Math.round((p.packed_kg / planned) * 100)) : 0,
    batched_percent: planned > 0 ? Math.min(100, Math.round((p.batched_kg / planned) * 100)) : 0,
  };
};

// one request, fully worked out (head + progress + ingredient check for what is left + procurement)
async function evaluate(db, row, prog, links, covered) {
  const h = shapeHead(row, prog);
  h.covered_by_stock = !!covered && h.active_batches === 0;
  if (h.covered_by_stock) h.to_produce_kg = 0;
  const kg = h.status === 'CANCELLED' ? h.planned_kg : h.to_produce_kg;
  const chk = withProcurement(await materialCheck(db, h.product_id, kg), links);
  return { h, chk, stage: stageOf(h, chk, prog || { active: 0, closed: 0 }) };
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'production request id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE q.id = ?`, [id]);
  if (!rows.length) throw new AppError('Production request not found', 404);
  const prog = (await progress(db, [id])).get(id);
  const links = await indentLinks(db, [id]);
  const { h, chk, stage } = await evaluate(db, rows[0], prog, links, (await coveredByStock(db, rows)).has(id));
  // every indent raised for this request, with its lines
  const byIndent = new Map();
  links.forEach((l) => {
    const x = byIndent.get(l.indent_id) || { id: l.indent_id, indent_no: l.indent_no, status: l.indent_status, lines: [] };
    x.lines.push(l); byIndent.set(l.indent_id, x);
  });
  const [mats] = links.length ? await db.query('SELECT id, material_name FROM materials WHERE id IN (?)', [[...new Set(links.map((l) => l.material_id))]]) : [[]];
  const mName = new Map(mats.map((m) => [m.id, m.material_name]));
  const indentList = [...byIndent.values()].map((x) => ({ ...x, lines: x.lines.map((l) => ({ material_id: l.material_id, material_description: mName.get(l.material_id) || '',
    unit: l.unit, required_qty: l.indented_qty, ordered_qty: l.ordered_qty, received_qty: l.received_qty, is_open: l.is_open })) }));
  const latest = indentList[indentList.length - 1] || null;
  return { ...h, stage, check: chk, indents: indentList, indent: latest,
    pending_materials: chk.ingredients.filter((i) => i.procurement_status === 'SHORTAGE_PENDING').map((i) => i.material_id) };
}

const STAGES = ['NO_RECIPE', 'SHORT', 'WAITING_MATERIAL', 'READY', 'IN_PRODUCTION', 'COMPLETED', 'CANCELLED'];

// all requests matching the search, worked out (production requests are few, so the stage filter runs in memory)
async function evaluateAll(q = {}) {
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) { const like = `%${search}%`; where.push('(q.request_no LIKE ? OR p.product_name LIKE ? OR o.order_no LIKE ?)'); args.push(like, like, like); }
  if (q.order_id) { where.push('q.order_id = ?'); args.push(v.toId(q.order_id, 'order')); }
  if (q.product_id) { where.push('q.product_id = ?'); args.push(v.toId(q.product_id, 'product')); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY q.id DESC LIMIT 2000`, args);
  const ids = rows.map((r) => r.id);
  const prog = await progress(pool, ids);
  const links = await indentLinks(pool, ids);
  const covered = await coveredByStock(pool, rows);
  const out = [];
  for (const r of rows) {
    const { h, chk, stage } = await evaluate(pool, r, prog.get(r.id), links.filter((l) => l.request_id === r.id), covered.has(r.id));
    const pending = chk.short.filter((s) => s.procurement_status === 'SHORTAGE_PENDING');
    out.push({ ...h, stage, short_count: chk.short.length, pending_count: pending.length,
      short_text: chk.short.map((s) => `${s.material_name} ${s.short} ${s.unit}`).join(', ') });
  }
  return out;
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const found = await evaluateAll(q);
  // source: ORDER = made for a sales order, DIRECT = made for stock without an order
  const source = v.clean(q.source) ? S.enumOf(q.source, ['ORDER', 'DIRECT'], 'Source') : null;
  const all = source ? found.filter((x) => !!x.order_id === (source === 'ORDER')) : found;
  const summary = Object.fromEntries(STAGES.map((s) => [s, 0]));
  all.forEach((x) => { summary[x.stage] += 1; });
  const isOpen = (x) => !['COMPLETED', 'CANCELLED'].includes(x.stage);
  summary.SOURCE = { ORDER: found.filter((x) => x.order_id && isOpen(x)).length, DIRECT: found.filter((x) => !x.order_id && isOpen(x)).length };   // open requests of each kind
  summary.ACTIVE = all.filter((x) => !['COMPLETED', 'CANCELLED'].includes(x.stage)).length;
  summary.RUNNING = all.filter((x) => x.active_batches > 0).length; // has a batch in production (even when more is still to batch)
  let items = all;
  const stage = v.clean(q.stage) && String(q.stage).toUpperCase();
  if (stage === 'RUNNING') items = items.filter((x) => x.active_batches > 0);
  else if (stage) items = items.filter((x) => x.stage === stage);
  if (q.status === 'ACTIVE') items = items.filter((x) => !['COMPLETED', 'CANCELLED'].includes(x.stage));
  else if (q.status === 'COMPLETED') items = items.filter((x) => x.stage === 'COMPLETED');
  else if (q.status === 'CANCELLED') items = items.filter((x) => x.stage === 'CANCELLED');
  const total = items.length;
  return { items: items.slice(offset, offset + limit), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1), summary };
}

// Map(request id -> stage), for the sales order page
async function stagesOf(db, ids) {
  const [rows] = await db.query(`${HEAD_SELECT} WHERE q.id IN (?)`, [ids]);
  const prog = await progress(db, ids); const links = await indentLinks(db, ids); const covered = await coveredByStock(db, rows);
  const out = new Map();
  for (const r of rows) out.set(r.id, (await evaluate(db, r, prog.get(r.id), links.filter((l) => l.request_id === r.id), covered.has(r.id))).stage);
  return out;
}

// open requests (not completed / cancelled) - for the sales summary
async function openCount() {
  const all = await evaluateAll({});
  return all.filter((x) => !['COMPLETED', 'CANCELLED'].includes(x.stage)).length;
}

/* ---------- write ---------- */
async function insertOne(conn, { orderId, productId, plannedKg, requiredBy, remarks }, userId) {
  const [[p]] = await conn.query('SELECT id, product_name, is_active FROM product_master WHERE id = ?', [productId]);
  if (!p) throw new AppError('Product not found', 404);
  if (!p.is_active) throw new AppError(`${p.product_name} is inactive`);
  const no = await nextNumber(conn, 'PROD_REQ');
  const [r] = await conn.query(
    `INSERT INTO production_requests (request_no, request_date, order_id, product_id, planned_kg, required_by, status, remarks, created_by)
     VALUES (?, CURDATE(), ?, ?, ?, ?, 'ACTIVE', ?, ?)`, [no, orderId, productId, plannedKg, requiredBy, remarks, userId]);
  return { id: r.insertId, request_no: no, product_name: p.product_name };
}

// kg still to be batched for one request (inside a transaction, after the request row is locked)
async function remainingKg(conn, r) {
  const prog = (await progress(conn, [r.id])).get(r.id);
  return { prog, remaining: S.r3(Math.max(Number(r.planned_kg) - prog.batched_kg, 0)) };
}

/**
 * New request(s).
 *   { product_id, planned_kg, required_by?, remarks? }                       one request, for stock
 *   { order_id, items: [{ product_id, planned_kg }], required_by?, remarks? }  one request per product of a sales order
 */
async function create(body, userId, ip) {
  const requiredBy = v.clean(body.required_by) ? v.date(body.required_by, 'Required by', { allowFuture: true }) : null;
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    let orderId = null;
    let raw;
    if (body.order_id) {
      orderId = v.toId(body.order_id, 'sales order');
      const [[o]] = await conn.query('SELECT id, order_no, status FROM sales_orders WHERE id = ? FOR UPDATE', [orderId]);
      if (!o) throw new AppError('Sales order not found', 404);
      if (!S.ORDER_OPEN.includes(o.status)) throw new AppError(`Order ${o.order_no} must be accepted (and not fully delivered) before production is started`);
      raw = S.cleanLines(body.items, 'product');
      const [ol] = await conn.query('SELECT DISTINCT product_id FROM sales_order_details WHERE order_id = ?', [orderId]);
      const onOrder = new Set(ol.map((x) => x.product_id));
      raw.forEach((x, i) => { if (!onOrder.has(Number(x && x.product_id))) throw new AppError(`Product ${i + 1} is not on order ${o.order_no}`); });
    } else {
      raw = [{ product_id: body.product_id, planned_kg: body.planned_kg }];
    }
    const seen = new Set();
    const out = [];
    for (const [i, x] of raw.entries()) {
      const productId = v.toId(x && x.product_id, `Product ${i + 1}`);
      if (seen.has(productId)) throw new AppError('The same product is added twice');
      seen.add(productId);
      const plannedKg = v.positive(x.planned_kg, `Product ${i + 1}: quantity to make (kg)`, { max: 1000000 });
      if (orderId) {
        const [open] = await conn.query("SELECT * FROM production_requests WHERE order_id = ? AND product_id = ? AND status = 'ACTIVE'", [orderId, productId]);
        for (const q of open) {
          const { prog, remaining } = await remainingKg(conn, q);
          if (remaining > KG_EPS || prog.active > 0) throw new AppError(`${q.request_no} is already open for this product of the order`, 409);
        }
      }
      out.push(await insertOne(conn, { orderId, productId, plannedKg, requiredBy, remarks }, userId));
    }
    await audit({ userId, action: 'CREATE', table: 'production_requests', recordId: out[0].id, newValues: { order_id: orderId, requests: out }, ip }, conn);
    return Promise.all(out.map((x) => getById(x.id, conn)));
  });
}

async function lockReq(conn, id) {
  const [[r]] = await conn.query('SELECT * FROM production_requests WHERE id = ? FOR UPDATE', [id]);
  if (!r) throw new AppError('Production request not found', 404);
  return r;
}

/**
 * Raise a Raw Material indent for the SELECTED short materials only (goes through the normal purchase approval).
 *   body: { material_ids: [..], lines?: [{ material_id, required_qty }], required_date?, remarks? }
 *   A material that already has an open indent for this request, or is not short, is refused (409).
 *   Without material_ids every short material without an open indent is taken (older clients).
 */
async function raiseIndent(idRaw, body, user, ip) {
  const id = v.toId(idRaw, 'production request id');
  const b = body || {};
  const requiredDate = v.clean(b.required_date) ? v.date(b.required_date, 'Required date', { allowFuture: true }) : null;
  return withTransaction(async (conn) => {
    const r = await lockReq(conn, id);
    if (r.status !== 'ACTIVE') throw new AppError(`${r.request_no} is cancelled`);
    const { remaining } = await remainingKg(conn, r);
    if (remaining <= KG_EPS) throw new AppError(`${r.request_no} is fully batched. Nothing more is needed`);
    const links = await indentLinks(conn, [id]);
    const chk = withProcurement(await materialCheck(conn, r.product_id, remaining), links);
    if (!chk.recipe) throw new AppError('This product has no recipe. Add it in Recipe Management first');
    if (chk.missing_qty.length) throw new AppError(`Enter the quantity per kg in the recipe for: ${chk.missing_qty.join(', ')}`);
    if (!chk.short.length) throw new AppError('Every ingredient is in stock. Start the batch instead');
    let ids;
    if (Array.isArray(b.material_ids)) {
      if (!b.material_ids.length) throw new AppError('Select at least one material for the indent');
      ids = [...new Set(b.material_ids.map((x, i) => v.toId(x, `material ${i + 1}`)))];
    } else {
      ids = chk.short.filter((s) => s.procurement_status === 'SHORTAGE_PENDING').map((s) => s.material_id);
      if (!ids.length) throw new AppError(`Every short material already has an open indent for ${r.request_no}`, 409);
    }
    const extra = new Map((Array.isArray(b.lines) ? b.lines : []).map((l) => [Number(l && l.material_id), l]));
    const picked = ids.map((mid) => {
      const m = chk.ingredients.find((x) => x.material_id === mid);
      if (!m) throw new AppError(`Material ${mid} is not an ingredient of the recipe`);
      if (m.short <= 0) throw new AppError(`${m.material_name} is in stock, no indent is needed`, 409);
      if (m.procurement_status === 'INDENT_RAISED') throw new AppError(`${m.material_name} already has an open indent (${m.indent.indent_no}) for ${r.request_no}`, 409);
      const e = extra.get(mid);
      // the user may buy more than the shortage (e.g. a full bag)
      const qty = e && e.required_qty !== undefined && e.required_qty !== '' ? v.positive(e.required_qty, `${m.material_name}: quantity`) : m.short;
      if (qty < m.short - S.EPS) throw new AppError(`${m.material_name}: at least ${m.short} ${m.unit} is needed`);
      return { m, qty };
    });
    const [[o]] = r.order_id ? await conn.query('SELECT order_no FROM sales_orders WHERE id = ?', [r.order_id]) : [[null]];
    const due = requiredDate || (r.required_by ? day(r.required_by) : null);
    const indent = await indents.createIn(conn, {
      indent_type: 'RAW_MATERIAL', department: 'Production', requester_name: user.full_name || null,
      purpose: `For ${r.request_no}${o ? ` (order ${o.order_no})` : ''}`.slice(0, 255),
      remarks: v.optStr(b.remarks, 'Remarks', 255),
      lines: picked.map(({ m, qty }) => ({ material_id: m.material_id, unit: m.unit, required_qty: qty, required_delivery_date: due, purpose: `Production ${r.request_no}` })),
    }, user.id, ip);
    const [lines] = await conn.query('SELECT id, material_id, required_qty, material_units FROM indent_details WHERE indent_id = ?', [indent.id]);
    for (const l of lines) {
      await conn.query(
        'INSERT INTO production_request_indents (request_id, indent_id, indent_detail_id, material_id, indented_qty, unit, created_by) VALUES (?,?,?,?,?,?,?)',
        [id, indent.id, l.id, l.material_id, l.required_qty, l.material_units, user.id]);
    }
    await conn.query('UPDATE production_requests SET indent_id = ? WHERE id = ?', [indent.id, id]);
    await audit({ userId: user.id, action: 'UPDATE', table: 'production_requests', recordId: id,
      newValues: { indent_id: indent.id, indent_no: indent.indent_no, materials: picked.map(({ m, qty }) => ({ material_id: m.material_id, qty, unit: m.unit })) }, ip }, conn);
    const after = await getById(id, conn);
    return { ...after, raised_indent: { id: indent.id, indent_no: indent.indent_no },
      still_pending: after.check.ingredients.filter((i) => i.procurement_status === 'SHORTAGE_PENDING').map((i) => ({ material_id: i.material_id, material_name: i.material_name, short: i.short, unit: i.unit })) };
  });
}

async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'production request id');
  const plannedKg = v.positive(body.planned_kg, 'Quantity to make (kg)', { max: 1000000 });
  const requiredBy = v.clean(body.required_by) ? v.date(body.required_by, 'Required by', { allowFuture: true }) : null;
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const r = await lockReq(conn, id);
    if (r.status !== 'ACTIVE') throw new AppError(`${r.request_no} is cancelled`);
    const { prog } = await remainingKg(conn, r);
    if (plannedKg < prog.batched_kg - KG_EPS) throw new AppError(`${prog.batched_kg} kg is already in batches. The quantity cannot be less than that`);
    await conn.query('UPDATE production_requests SET planned_kg = ?, required_by = ?, remarks = ? WHERE id = ?', [plannedKg, requiredBy, remarks, id]);
    await audit({ userId, action: 'UPDATE', table: 'production_requests', recordId: id, oldValues: { planned_kg: Number(r.planned_kg) }, newValues: { planned_kg: plannedKg, required_by: requiredBy }, ip }, conn);
    return getById(id, conn);
  });
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'production request id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const r = await lockReq(conn, id);
    if (r.status === 'CANCELLED') throw new AppError(`${r.request_no} is already cancelled`);
    const { prog } = await remainingKg(conn, r);
    if (prog.active + prog.closed > 0) throw new AppError(`${r.request_no} already has batches and cannot be cancelled. Change the kg instead`);
    await conn.query("UPDATE production_requests SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await audit({ userId, action: 'CANCEL', table: 'production_requests', recordId: id, oldValues: { status: r.status }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// Batch gate: every recipe ingredient must be in stock for `kg` of product. Throws 409 with the short materials in `details`.
/**
 * Called by New Batch (batchService.start) inside its transaction, before the materials are issued: the new batch makes (part of) this request.
 *   batch = { id, product_id, planned_kg }  planned_kg = kg of this batch (the weighed total)
 *   The batch may be smaller or bigger than what is left. A batch can be linked once (409).
 */
async function linkBatch(conn, requestIdRaw, batch, userId = null) {
  const id = v.toId(requestIdRaw, 'production request');
  const r = await lockReq(conn, id);
  if (r.status !== 'ACTIVE') throw new AppError(`${r.request_no} is cancelled`);
  if (r.product_id !== batch.product_id) throw new AppError(`${r.request_no} is for a different product`);
  const [[dup]] = await conn.query('SELECT rb.request_id, q.request_no FROM production_request_batches rb JOIN production_requests q ON q.id = rb.request_id WHERE rb.batch_id = ?', [batch.id]);
  if (dup) throw new AppError(`This batch is already linked to ${dup.request_no}`, 409);
  const { remaining } = await remainingKg(conn, r);
  if (remaining <= KG_EPS) throw new AppError(`${r.request_no} is already fully batched`, 409);
  const kg = batch.planned_kg === undefined || batch.planned_kg === null ? remaining : S.r3(batch.planned_kg);
  // No upper limit and no recipe check: the operator enters what really goes in (order kg + wastage).
  // Stock is checked when each material is issued.
  await conn.query('INSERT INTO production_request_batches (request_id, batch_id, planned_kg, created_by) VALUES (?,?,?,?)', [id, batch.id, Math.min(kg, remaining), userId]);
  if (!r.batch_id) await conn.query('UPDATE production_requests SET batch_id = ? WHERE id = ?', [batch.id, id]); // first batch (older screens read it)
  return r.request_no;
}

// A batch started from the Batching page without choosing a request: it makes the oldest open request of the product (customer orders first).
// Returns the request id, or null when nothing is waiting (then it is a batch for stock).
async function openRequestFor(conn, productId) {
  const [rows] = await conn.query(
    `SELECT q.* FROM production_requests q LEFT JOIN sales_orders o ON o.id = q.order_id
      WHERE q.product_id = ? AND q.status = 'ACTIVE' AND (o.id IS NULL OR o.status IN (?)) ORDER BY (q.order_id IS NULL), q.id FOR UPDATE`, [productId, S.ORDER_OPEN]);
  if (!rows.length) return null;
  const covered = await coveredByStock(conn, rows);
  for (const r of rows) if (!covered.has(r.id) && (await remainingKg(conn, r)).remaining > KG_EPS) return r.id;   // eslint-disable-line no-await-in-loop
  return null;
}

// At start-up: batches that were started from the Batching page before openRequestFor existed are linked to the request they were made for
// (same product, started after the request, request still has something to batch). A batch that is linked already is never changed.
async function linkOldBatches(log = console) {
  const [batches] = await pool.query(
    `SELECT b.id, b.batch_no, b.product_id, b.planned_qty_kg, b.created_at, b.created_by FROM batch_master b
      WHERE b.status <> 'CANCELLED' AND NOT EXISTS (SELECT 1 FROM production_request_batches x WHERE x.batch_id = b.id)
        AND EXISTS (SELECT 1 FROM production_requests q WHERE q.product_id = b.product_id AND q.status = 'ACTIVE' AND q.created_at <= b.created_at) ORDER BY b.id`);
  for (const b of batches) {
    await withTransaction(async (conn) => {   // eslint-disable-line no-await-in-loop
      const [reqs] = await conn.query("SELECT * FROM production_requests WHERE product_id = ? AND status = 'ACTIVE' AND created_at <= ? ORDER BY (order_id IS NULL), id FOR UPDATE", [b.product_id, b.created_at]);
      for (const r of reqs) {
        if ((await remainingKg(conn, r)).remaining <= KG_EPS) continue;   // eslint-disable-line no-await-in-loop, no-continue
        const no = await linkBatch(conn, r.id, { id: b.id, product_id: b.product_id, planned_kg: Number(b.planned_qty_kg) }, b.created_by);   // eslint-disable-line no-await-in-loop
        log.log(`Production: ${b.batch_no} linked to ${no}`);
        break;
      }
    });
  }
}

// Read-only check for New Batch: GET /sales/production/:id/readiness?planned_kg=
async function readiness(idRaw, q = {}) {
  const id = v.toId(idRaw, 'production request id');
  const [[r]] = await pool.query('SELECT * FROM production_requests WHERE id = ?', [id]);
  if (!r) throw new AppError('Production request not found', 404);
  const prog = (await progress(pool, [id])).get(id);
  const remaining = S.r3(Math.max(Number(r.planned_kg) - prog.batched_kg, 0));
  const kg = v.clean(q.planned_kg) ? v.positive(q.planned_kg, 'Batch kg', { max: 1000000 }) : remaining;
  const chk = await materialCheck(pool, r.product_id, kg);
  const reasons = [];
  if (r.status !== 'ACTIVE') reasons.push('The request is cancelled');
  if (remaining <= KG_EPS) reasons.push('Everything is already batched');
  if (!chk.recipe) reasons.push('No active recipe');
  return { request_id: id, request_no: r.request_no, planned_kg: Number(r.planned_kg), batched_kg: prog.batched_kg, remaining_kg: remaining, batch_kg: kg,
    check: chk, can_create_batch: !reasons.length, reasons };
}

// Requests still waiting for (more) batches of this product (for New Batch)
async function openForProduct(productIdRaw) {
  const productId = v.toId(productIdRaw, 'product');
  const [rows] = await pool.query(
    `SELECT q.id, q.request_no, q.planned_kg, q.required_by, o.order_no, c.customer_name
       FROM production_requests q LEFT JOIN sales_orders o ON o.id = q.order_id LEFT JOIN customers c ON c.id = o.customer_id
      WHERE q.product_id = ? AND q.status = 'ACTIVE' AND (o.id IS NULL OR o.status NOT IN ('DELIVERED','CLOSED')) ORDER BY q.id`, [productId]);
  const prog = await progress(pool, rows.map((r) => r.id));
  return rows.map((r) => {
    const p = prog.get(r.id);
    return { ...r, planned_kg: Number(r.planned_kg), required_by: day(r.required_by), batched_kg: p.batched_kg, remaining_kg: S.r3(Math.max(Number(r.planned_kg) - p.batched_kg, 0)) };
  }).filter((r) => r.remaining_kg > KG_EPS);
}

module.exports = { coveredByStock, stagesOf, openRequestFor, linkOldBatches, list, getById, create, update, cancel, raiseIndent, linkBatch, readiness, openForProduct, openCount, materialCheck, progress };
