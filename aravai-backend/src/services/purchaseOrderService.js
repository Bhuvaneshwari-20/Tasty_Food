// Purchase Order: made from an APPROVED quotation, or directly from an approved indent (no quotation).
//   PENDING_APPROVAL -> (approve) APPROVED -> PARTIALLY_RECEIVED -> COMPLETED      (worked out from the GRNs)
//                    -> (reject)  REJECTED  (edit = sent for approval again)
//   CLOSED    = short-closed: nothing more will come; the quantity not received goes back to the indent
//   CANCELLED = only while there is no GRN and no payment
// The ordered quantity of every line is checked against what is still pending on the indent line.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const directFg = require('../utils/directFg');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const indents = require('./indentService');
const mail = require('./purchaseEmailService');
const alerts = require('./purchaseNotifyService');
const { coverIds } = require('../utils/materialKind');
// REQUIRE_EMAIL_FOR_PO=true in .env: a PO can be made from a quotation only after the award e-mail reached the vendor
const emailRequired = () => String(process.env.REQUIRE_EMAIL_FOR_PO || '').toLowerCase() === 'true';

const HEAD_SELECT = `
  SELECT p.*, i.indent_no, i.indent_type, i.department, q.quotation_no,
         vn.vendor_code, vn.vendor_name, vn.mobile AS vendor_mobile, vn.email AS vendor_email, vn.address AS vendor_address,
         vn.city AS vendor_city, vn.state AS vendor_state, vn.pin_code AS vendor_pin, vn.gst_number AS vendor_gst,
         u.full_name AS created_by_name, a.full_name AS approved_by_name,
         (SELECT COUNT(*) FROM purchase_order_details d WHERE d.po_id = p.id) AS item_count,
         (SELECT COALESCE(SUM(g.grn_value), 0) FROM grn_master g WHERE g.po_id = p.id AND g.status = 'POSTED') AS grn_value,
         (SELECT COUNT(*) FROM grn_master g WHERE g.po_id = p.id AND g.status = 'POSTED') AS grn_count,
         (SELECT COALESCE(SUM(vp.amount), 0) FROM vendor_payments vp WHERE vp.po_id = p.id AND vp.status = 'POSTED') AS paid_amount,
         (SELECT COALESCE(SUM(vp.amount), 0) FROM vendor_payments vp WHERE vp.po_id = p.id AND vp.status = 'PENDING') AS pending_payment
    FROM purchase_order_master p
    JOIN indent_master i ON i.id = p.indent_id
    JOIN vendors vn ON vn.id = p.vendor_id
    LEFT JOIN quotation_master q ON q.id = p.quotation_id
    JOIN users u ON u.id = p.created_by
    LEFT JOIN users a ON a.id = p.approved_by`;

const MONEY = ['advance_amount', 'sub_total', 'gst_total', 'additional_charges', 'freight_amount', 'total_amount', 'grn_value', 'paid_amount', 'pending_payment'];

// Amount the vendor is owed for this PO. A short-closed PO is owed only for what was accepted (+ the charges).
function money(p) {
  const payable = p.status === 'CLOSED' ? P.r2(p.grn_value + p.additional_charges + p.freight_amount) : p.total_amount;
  const outstanding = P.r2(Math.max(payable - p.paid_amount, 0));
  const payment_status = p.paid_amount <= 0.004 ? 'UNPAID' : p.paid_amount < payable - 0.004 ? 'PARTIALLY_PAID' : 'PAID';
  const to_pay = P.r2(Math.max(outstanding - (p.pending_payment || 0), 0));   // what a new payment may still be: payments waiting for approval are kept aside
  return { payable, outstanding, payment_status, to_pay };
}

const shapeHead = (r) => {
  const o = { ...r, po_date: String(r.po_date).slice(0, 10), delivery_date: r.delivery_date ? String(r.delivery_date).slice(0, 10) : null,
    item_count: Number(r.item_count), grn_count: Number(r.grn_count), source: r.quotation_id ? 'QUOTATION' : 'DIRECT' };
  MONEY.forEach((k) => { o[k] = Number(r[k] || 0); });
  return { ...o, ...money(o) };
};

// The stage of one received item, the most urgent first (several GRNs of one PO item: the most urgent one is shown)
const CHECKS = ['QC_PENDING', 'LAB_FAILED', 'LAB_PENDING', 'LAB_APPROVAL', 'QC_REJECTED', 'LAB_PASSED', 'QC_DONE'];
function checkOf(x) {
  if (x.raw_qc_status === 'REJECTED' || x.approval_status === 'REJECTED') return 'QC_REJECTED';
  if (x.approval_status !== 'APPROVED') return 'QC_PENDING';
  if (!Number(x.lab_required)) return 'QC_DONE';
  if (x.result === 'FAIL') return 'LAB_FAILED';
  if (x.result !== 'PASS') return 'LAB_PENDING';
  if (x.submit_state == null) return 'LAB_PASSED';
  if (!x.approved_at) return 'LAB_APPROVAL';
  return Number(x.qc_approved_qty) > 0 ? 'LAB_PASSED' : 'LAB_FAILED';
}
async function loadLines(db, poId) {
  const [rows] = await db.query(
    `SELECT d.*, idd.required_qty AS indent_required_qty, idd.specification, idd.machine_name, idd.machine_model, idd.machine_ref,
            m.material_code, m.unit AS material_unit, m.material_type,
            COALESCE(g.received, 0) AS received_qty, COALESCE(g.accepted, 0) AS accepted_qty, COALESCE(g.rejected, 0) AS rejected_qty
       FROM purchase_order_details d
       LEFT JOIN indent_details idd ON idd.id = d.indent_detail_id
       LEFT JOIN materials m ON m.id = d.material_id
       LEFT JOIN (SELECT gd.po_detail_id, SUM(gd.received_qty) AS received, SUM(gd.accepted_qty) AS accepted, SUM(gd.rejected_qty) AS rejected
                    FROM grn_details gd JOIN grn_master gm ON gm.id = gd.grn_id AND gm.status = 'POSTED' GROUP BY gd.po_detail_id) g ON g.po_detail_id = d.id
      WHERE d.po_id = ? ORDER BY d.id`, [poId]);
  const [[ph]] = await db.query('SELECT i.indent_type FROM purchase_order_master p JOIN indent_master i ON i.id = p.indent_id WHERE p.id = ?', [poId]);   // raw material: GRN -> Quality Check -> lab test (only materials that have one configured)
  const needLab = !!ph && ph.indent_type === 'RAW_MATERIAL';
  const [lt] = await db.query(
    `SELECT po_detail_id, SUM(IF(result = 'PASS', tested_qty - consumed_qty, 0)) AS passed_free,
          SUM(result IN ('PENDING','HOLD','RETEST_REQUIRED')) AS open_tests, SUM(result = 'FAIL') AS failed_tests,
            SUBSTRING_INDEX(GROUP_CONCAT(IF(result = 'PASS' AND (submit_state IS NULL OR approved_at IS NOT NULL), moisture_pct, NULL) ORDER BY id DESC), ',', 1) AS moisture_pct
       FROM lab_tests WHERE po_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1 GROUP BY po_detail_id`, [poId]);
  const labBy = new Map(lt.map((x) => [x.po_detail_id, x]));
  // where the RECEIVED goods of every item are now. Nothing received = no entry, so the PO asks for no test
  const [recv] = await db.query(
    `SELECT d.po_detail_id, d.physical_status, d.approval_status, d.raw_qc_status, d.lab_required, x.result, x.submit_state, x.approved_at, x.qc_approved_qty
       FROM grn_details d JOIN grn_master g ON g.id = d.grn_id AND g.status = 'POSTED'
       LEFT JOIN lab_tests x ON x.grn_detail_id = d.id AND x.stage = 'RAW_MATERIAL' AND x.is_current = 1
      WHERE g.po_id = ? AND d.physical_status IS NOT NULL`, [poId]);
  const checkBy = new Map();
  recv.forEach((x) => { const c = checkOf(x); const o = checkBy.get(x.po_detail_id); if (o === undefined || CHECKS.indexOf(c) < CHECKS.indexOf(o)) checkBy.set(x.po_detail_id, c); });
  const [comps] = await db.query(
  `SELECT t.po_detail_id, c.test_code, c.results_json FROM lab_tests t JOIN lab_test_components c ON c.test_id = t.id
    WHERE c.result = 'PASS' AND t.id IN (SELECT MAX(id) FROM lab_tests WHERE po_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1
      AND result = 'PASS' AND (submit_state IS NULL OR approved_at IS NOT NULL) GROUP BY po_detail_id) ORDER BY c.id`, [poId]);
const SHOW = { MOISTURE: ['Moisture %', 'moisture_pct'], SIEVE: ['Sieve (BD)', 'bd'], BULK_DENSITY: ['Bulk Density', 'average'],
  COLOUR: ['ASTA Colour', 'asta_colour'], HEAT: ['Heat', 'heat_value'], CURCUMIN: ['Curcumin %', 'curcumin_pct'], PIPERINE: ['Piperine %', 'piperine_pct'] };
  const free = await directFg.labFree(db, rows.map((r) => r.material_id));
    const covers = await coverIds(db, rows.map((r) => r.material_id));
  const links = await directFg.packLinks(db, rows.map((r) => r.material_id));
  const num = ['ordered_qty', 'rate', 'gross_amount', 'discount_percent', 'discount_amount', 'gst_percent', 'gst_amount', 'line_total',
    'indent_required_qty', 'received_qty', 'accepted_qty', 'rejected_qty'];
  return rows.map((r) => {
    const o = { ...r };
    num.forEach((k) => { o[k] = r[k] == null ? null : Number(r[k]); });
    o.pending_qty = P.r3(Math.max(o.ordered_qty - o.accepted_qty, 0));
    o.unit_cost = o.ordered_qty > 0 ? Math.round((o.line_total / o.ordered_qty) * 10000) / 10000 : 0;
        const lx = labBy.get(r.id);
    o.lab_required = !!(r.material_id && needLab && !free.has(r.material_id) && !covers.has(r.material_id));
        o.direct_fg = links.get(r.material_id) || null;
    o.is_cover = String(r.material_type || '').toUpperCase() === 'COVER';
    o.check_status = checkBy.get(r.id) || null;
    o.lab_passed_free = lx ? P.r3(lx.passed_free) : 0;
    o.lab_open_tests = lx ? Number(lx.open_tests) : 0;
    o.lab_failed_tests = lx ? Number(lx.failed_tests) : 0;
    o.moisture_pct = lx && lx.moisture_pct != null ? Number(lx.moisture_pct) : null;
    o.lab_results = comps.filter((c) => c.po_detail_id === r.id && SHOW[c.test_code]).map((c) => {
  const j = typeof c.results_json === 'string' ? JSON.parse(c.results_json) : (c.results_json || {});
  const [label, key] = SHOW[c.test_code];
  return { label, value: j[key] == null ? 'PASS' : String(j[key]) };
});
    return o;
  });
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'purchase order id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE p.id = ?`, [id]);
  if (!rows.length) throw new AppError('Purchase order not found', 404);
  const [grns] = await db.query(
    `SELECT g.id, g.grn_no, g.grn_date, g.invoice_no, g.challan_no, g.grn_value, g.status, u.full_name AS created_by_name
       FROM grn_master g JOIN users u ON u.id = g.created_by WHERE g.po_id = ? ORDER BY g.id`, [id]);
  const [payments] = await db.query(
    `SELECT vp.id, vp.payment_no, vp.payment_date, vp.payment_type, vp.amount, vp.payment_mode, vp.reference_no, vp.status, u.full_name AS created_by_name
       FROM vendor_payments vp JOIN users u ON u.id = vp.created_by WHERE vp.po_id = ? ORDER BY vp.id`, [id]);
  return {
    ...shapeHead(rows[0]),
    lines: await loadLines(db, id),
    grns: grns.map((g) => ({ ...g, grn_date: String(g.grn_date).slice(0, 10), grn_value: Number(g.grn_value) })),
    payments: payments.map((x) => ({ ...x, payment_date: String(x.payment_date).slice(0, 10), amount: Number(x.amount) })),
  };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(p.po_number LIKE ? OR i.indent_no LIKE ? OR vn.vendor_name LIKE ? OR q.quotation_no LIKE ? OR p.subject LIKE ?)');
    args.push(like, like, like, like, like);
  }
  if (q.status) { where.push('p.status IN (?)'); args.push(String(q.status).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean)); }
  if (q.vendor_id) { where.push('p.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  if (q.indent_id) { where.push('p.indent_id = ?'); args.push(v.toId(q.indent_id, 'indent id')); }
 if (q.receivable === 'true') {
  // GRN comes first: every approved PO with goods still to come. Quality Check and the lab test are done on the received goods.
  where.push('p.status IN (?)'); args.push(P.PO_RECEIVABLE);
}
  if (q.payable === 'true') { where.push('p.status IN (?)'); args.push(P.PO_PAYABLE); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = 'FROM purchase_order_master p JOIN indent_master i ON i.id = p.indent_id JOIN vendors vn ON vn.id = p.vendor_id LEFT JOIN quotation_master q ON q.id = p.quotation_id';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from} ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY p.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const items = rows.map(shapeHead);
  const [counts] = await pool.query('SELECT status, COUNT(*) AS n FROM purchase_order_master GROUP BY status');
  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])) };
}

/* ---------- write ---------- */
async function cleanInput(conn, body, selfId = 0) {
  const indentId = v.toId(body.indent_id, 'indent');
  const [[ind]] = await conn.query('SELECT id, indent_no, indent_type, status FROM indent_master WHERE id = ? FOR UPDATE', [indentId]);
  if (!ind) throw new AppError('Indent not found', 404);
  if (!P.INDENT_OPEN.includes(ind.status)) {
    throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')}. A PO can be made only from an approved indent that is not fully ordered`);
  }

  let quotation = null;
  const qLines = new Map();
  if (body.quotation_id) {
    const qid = v.toId(body.quotation_id, 'quotation');
    const [[qt]] = await conn.query('SELECT id, quotation_no, indent_id, vendor_id, status, payment_terms, emailed_at FROM quotation_master WHERE id = ? FOR UPDATE', [qid]);
    if (!qt) throw new AppError('Quotation not found', 404);
    if (qt.indent_id !== indentId) throw new AppError(`Quotation ${qt.quotation_no} is not for indent ${ind.indent_no}`);
    if (qt.status !== 'APPROVED') throw new AppError(`Quotation ${qt.quotation_no} is ${qt.status.toLowerCase()}. Only an approved quotation can be turned into a PO`);
    if (!selfId && emailRequired() && !qt.emailed_at) {
      throw new AppError(`Quotation ${qt.quotation_no} has not been e-mailed to the vendor yet. Send the e-mail first (Resend email)`, 409);
    }
    quotation = qt;
    const [ql] = await conn.query('SELECT * FROM quotation_details WHERE quotation_id = ?', [qid]);
    // awarded items only: when some items of the quotation are chosen, only those can be ordered from it
    const anyChosen = ql.some((l) => l.is_chosen);
    ql.filter((l) => !anyChosen || l.is_chosen).forEach((l) => qLines.set(l.indent_detail_id, l));
    quotation.partial = anyChosen && ql.some((l) => !l.is_chosen);
  }

  const vendorId = quotation ? quotation.vendor_id : v.toId(body.vendor_id, 'vendor');
  if (quotation && body.vendor_id && Number(body.vendor_id) !== quotation.vendor_id) throw new AppError('The vendor of a quotation-based PO is the quotation vendor');
  const [[vn]] = await conn.query('SELECT id, vendor_name, status FROM vendors WHERE id = ?', [vendorId]);
  if (!vn) throw new AppError('Vendor not found', 404);
  if (vn.status !== 'ACTIVE') throw new AppError(`Vendor ${vn.vendor_name} is ${vn.status.toLowerCase()}`);

  const d = {
    indent_id: indentId, quotation_id: quotation ? quotation.id : null, vendor_id: vendorId,
    po_date: v.date(body.po_date, 'PO date'),
    delivery_date: v.clean(body.delivery_date) ? v.date(body.delivery_date, 'Expected delivery date', { allowFuture: true }) : null,
    delivery_address: v.optStr(body.delivery_address, 'Delivery location', 1000),
    payment_terms: v.optStr(body.payment_terms, 'Payment terms', 100) || (quotation ? quotation.payment_terms : null),
    payment_days: v.intRange(body.payment_days, 'Payment days', 0, 365, null),
    advance_amount: v.num(body.advance_amount, 'Advance amount', { max: 999999999999, decimals: 2 }),
    subject: v.optStr(body.subject, 'Subject', 255),
    standard_terms: v.optStr(body.standard_terms, 'Standard terms', 5000),
    additional_terms: v.optStr(body.additional_terms, 'Additional terms', 5000),
    notes: v.optStr(body.notes, 'Notes', 255),
    additional_charges: v.num(body.additional_charges, 'Other charges', { max: 999999999, decimals: 2 }),
    freight_amount: v.num(body.freight_amount, 'Freight', { max: 999999999, decimals: 2 }),
  };
  if (d.delivery_date && d.delivery_date < d.po_date) throw new AppError('Expected delivery date cannot be before the PO date');

  const [ilines] = await conn.query('SELECT * FROM indent_details WHERE indent_id = ? FOR UPDATE', [indentId]);
  const byId = new Map(ilines.map((l) => [l.id, l]));
  const ordered = await indents.orderedByLine(conn, ilines.map((l) => l.id), selfId);
  const seen = new Set();
  d.lines = P.cleanLines(body.lines, 'item').map((l, i) => {
    const lid = v.toId(l.indent_detail_id, `Item ${i + 1}: indent item`);
    const il = byId.get(lid);
    if (!il) throw new AppError(`Item ${i + 1} is not an item of indent ${ind.indent_no}`);
    const name = il.material_description;
    if (seen.has(lid)) throw new AppError(`${name} is added twice`);
    seen.add(lid);
    const ql = qLines.get(lid);
    if (quotation && !ql) {
      throw new AppError(quotation.partial ? `${name} is not awarded to this vendor in quotation ${quotation.quotation_no}` : `${name} is not in quotation ${quotation.quotation_no}`);
    }
    const qty = v.positive(l.ordered_qty, `${name}: order quantity`);
    const pending = P.r3(Number(il.required_qty) - (ordered.get(lid)?.ordered || 0));
    // new PO: the quantity is the approved one (indent, or the approved quotation), it is not typed again
    const fixed = ql ? Math.min(pending, Number(ql.quantity)) : pending;
    if (!selfId && fixed > P.EPS && Math.abs(qty - fixed) > P.EPS) throw new AppError(`${name}: the quantity is fixed at ${fixed} ${il.material_units || ''} by the approved ${ql ? 'quotation' : 'indent'}`);
    if (qty > pending + P.EPS) throw new AppError(`${name}: only ${pending} ${il.material_units || ''} is still to be ordered on indent ${ind.indent_no} (requested ${qty})`);
    // from an approved quotation: rate, discount and GST are the approved ones
    const priced = ql ? { rate: ql.rate, disc_percent: ql.disc_percent, gst_percent: ql.gst_percent } : {
      rate: l.rate ?? ql?.rate, disc_percent: l.discount_percent ?? l.disc_percent ?? ql?.disc_percent, gst_percent: l.gst_percent ?? ql?.gst_percent,
    };
    const { rate, disc, gst } = P.cleanPriceFields(priced, name);
    return { il, ql, qty, rate, disc, gst, p: P.priceLine(qty, rate, disc, gst) };
  });
  d.totals = P.totals(d.lines.map((l) => l.p), d.additional_charges, d.freight_amount);
  if (d.advance_amount > d.totals.total_amount) throw new AppError('Advance amount cannot be more than the PO total');
  return { d, ind, quotation };
}

async function insertLines(conn, poId, lines) {
  for (const l of lines) {
    await conn.query(
      `INSERT INTO purchase_order_details (po_id, indent_detail_id, quotation_detail_id, material_id, category_id, material_description, ordered_qty, unit,
         rate, gross_amount, discount_percent, discount_amount, gst_percent, gst_amount, line_total)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [poId, l.il.id, l.ql ? l.ql.id : null, l.il.material_id, l.il.category_id, l.il.material_description, l.qty, l.il.material_units,
        l.rate, l.p.gross, l.disc, l.p.discount, l.gst, l.p.gst, l.p.total]);
  }
}

async function create(body, userId, ip) {
  const out = await withTransaction(async (conn) => {
    const { d, ind } = await cleanInput(conn, body);

          if (!d.quotation_id) {
  const [[q]] = await conn.query("SELECT COUNT(*) AS n FROM quotation_master WHERE indent_id = ? AND status <> 'CANCELLED'", [d.indent_id]);
  if (Number(q.n)) throw new AppError('This indent has a quotation. Create the PO from the quotation');
}

    const no = await nextNumber(conn, 'PO');
    const [r] = await conn.query(
      `INSERT INTO purchase_order_master (po_number, po_date, subject, po_type, purchase_type, advance_amount, indent_id, quotation_id, vendor_id,
         delivery_date, payment_terms, payment_days, standard_terms, additional_terms, delivery_address,
         sub_total, gst_total, additional_charges, freight_amount, total_amount, status, notes, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'PENDING_APPROVAL', ?, ?)`,
      [no, d.po_date, d.subject, ind.indent_type, d.quotation_id ? 'QUOTATION' : 'DIRECT', d.advance_amount, d.indent_id, d.quotation_id, d.vendor_id,
        d.delivery_date, d.payment_terms, d.payment_days, d.standard_terms, d.additional_terms, d.delivery_address,
        d.totals.sub_total, d.totals.gst_total, d.additional_charges, d.freight_amount, d.totals.total_amount, d.notes, userId]);
    await insertLines(conn, r.insertId, d.lines);
    await indents.refreshStatus(conn, d.indent_id);
    await audit({ userId, action: 'CREATE', table: 'purchase_order_master', recordId: r.insertId,
      newValues: { po_number: no, indent_id: d.indent_id, quotation_id: d.quotation_id, vendor_id: d.vendor_id, total: d.totals.total_amount }, ip }, conn);
    return getById(r.insertId, conn);
  });
  alerts.poPending(out, userId);
  return out;
}

async function lockPo(conn, id) {
  const [[p]] = await conn.query('SELECT * FROM purchase_order_master WHERE id = ? FOR UPDATE', [id]);
  if (!p) throw new AppError('Purchase order not found', 404);
  return p;
}

async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'purchase order id');
  const out = await withTransaction(async (conn) => {
    const cur = await lockPo(conn, id);
    if (!['PENDING_APPROVAL', 'REJECTED'].includes(cur.status)) throw new AppError(`PO ${cur.po_number} is ${cur.status.toLowerCase().replace(/_/g, ' ')} and cannot be edited`);
    // a rejected PO no longer holds indent quantity; it must still fit when it is sent again
    const { d } = await cleanInput(conn, { ...body, indent_id: cur.indent_id, quotation_id: cur.quotation_id }, id);
    await conn.query(
      `UPDATE purchase_order_master SET po_date=?, subject=?, advance_amount=?, vendor_id=?, delivery_date=?, payment_terms=?, payment_days=?,
         standard_terms=?, additional_terms=?, delivery_address=?, sub_total=?, gst_total=?, additional_charges=?, freight_amount=?, total_amount=?,
         notes=?, status='PENDING_APPROVAL', approved_by=NULL, approved_at=NULL, approval_remarks=NULL WHERE id=?`,
      [d.po_date, d.subject, d.advance_amount, d.vendor_id, d.delivery_date, d.payment_terms, d.payment_days, d.standard_terms, d.additional_terms,
        d.delivery_address, d.totals.sub_total, d.totals.gst_total, d.additional_charges, d.freight_amount, d.totals.total_amount, d.notes, id]);
    await conn.query('DELETE FROM purchase_order_details WHERE po_id = ?', [id]);
    await insertLines(conn, id, d.lines);
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: 'UPDATE', table: 'purchase_order_master', recordId: id, oldValues: { status: cur.status, total: Number(cur.total_amount) },
      newValues: { status: 'PENDING_APPROVAL', total: d.totals.total_amount }, ip }, conn);
    return { ...(await getById(id, conn)), resent: cur.status === 'REJECTED' };
  });
  if (out.resent) alerts.poPending(out, userId);
  return out;
}

async function decide(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'purchase order id');
  const approve = v.toBool(body.approve, 'Approve');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  const out = await withTransaction(async (conn) => {
    const cur = await lockPo(conn, id);
    if (cur.status !== 'PENDING_APPROVAL') throw new AppError(`PO ${cur.po_number} is not waiting for approval`);
    const status = approve ? 'APPROVED' : 'REJECTED';
    await conn.query('UPDATE purchase_order_master SET status = ?, approved_by = ?, approved_at = NOW(), approval_remarks = ? WHERE id = ?', [status, userId, remarks, id]);
    if (approve) await require('./labTestService').createForPo(conn, id, userId, ip);   // raw material lines get their lab test now (lazy require: labTestService needs this file)
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: approve ? 'APPROVE' : 'REJECT', table: 'purchase_order_master', recordId: id, oldValues: { status: cur.status }, newValues: { status, remarks }, ip }, conn);
    return getById(id, conn);
  });
    alerts.poDecided(out, approve, remarks, userId);
  if (approve) { // the approved PO goes to the vendor by e-mail (a mail problem never fails the approval)
   try { out.email = await mail.sendPurchaseOrder(id); alerts.poEmailed(out, out.email, userId); } catch (e) { console.error('PO vendor email:', e.message); }
  }
  return out;
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'purchase order id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const cur = await lockPo(conn, id);
    if (!['PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'REJECTED'].includes(cur.status)) throw new AppError(`PO ${cur.po_number} is ${cur.status.toLowerCase().replace(/_/g, ' ')} and cannot be cancelled`);
    const [[g]] = await conn.query("SELECT COUNT(*) AS n FROM grn_master WHERE po_id = ? AND status = 'POSTED'", [id]);
    if (Number(g.n)) throw new AppError('Goods were already received against this PO. Use Close instead of Cancel');
    const [[pay]] = await conn.query("SELECT COUNT(*) AS n FROM vendor_payments WHERE po_id = ? AND status IN ('POSTED','PENDING')", [id]);
    if (Number(pay.n)) throw new AppError('Payments were recorded against this PO. Cancel those payments first');
    await conn.query("UPDATE purchase_order_master SET status = 'CANCELLED', approval_remarks = ? WHERE id = ?", [reason, id]);
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: 'CANCEL', table: 'purchase_order_master', recordId: id, oldValues: { status: cur.status }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// Short close: the rest will not be delivered. What was not accepted goes back to the indent (can be ordered again).
async function close(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'purchase order id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const cur = await lockPo(conn, id);
    if (!P.PO_RECEIVABLE.includes(cur.status)) throw new AppError(`PO ${cur.po_number} is ${cur.status.toLowerCase().replace(/_/g, ' ')} and cannot be closed`);
    const po = await getById(id, conn);
    if (po.paid_amount > P.r2(po.grn_value + po.additional_charges + po.freight_amount) + 0.004) {
      throw new AppError(`More has been paid (${po.paid_amount}) than the value received (${P.r2(po.grn_value + po.additional_charges + po.freight_amount)}). Settle the difference with the vendor first`);
    }
    await conn.query("UPDATE purchase_order_master SET status = 'CLOSED', approval_remarks = ? WHERE id = ?", [reason, id]);
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: 'CLOSE', table: 'purchase_order_master', recordId: id, oldValues: { status: cur.status }, newValues: { status: 'CLOSED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// After a GRN is saved / cancelled: APPROVED -> PARTIALLY_RECEIVED -> COMPLETED (and back when a GRN is cancelled).
async function refreshReceipt(conn, poId) {
  const [[p]] = await conn.query('SELECT id, status, indent_id FROM purchase_order_master WHERE id = ? FOR UPDATE', [poId]);
  if (!p || !['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED'].includes(p.status)) return p && p.status;
  const lines = await loadLines(conn, poId);
  const full = lines.every((l) => l.accepted_qty >= l.ordered_qty - P.EPS);
  const any = lines.some((l) => l.accepted_qty > P.EPS || l.received_qty > P.EPS);
  const status = full ? 'COMPLETED' : any ? 'PARTIALLY_RECEIVED' : 'APPROVED';
  if (status !== p.status) await conn.query('UPDATE purchase_order_master SET status = ? WHERE id = ?', [status, poId]);
  await indents.refreshStatus(conn, p.indent_id);
  return status;
}

/* ---------- Receipt tracker: every line of the approved POs with ordered / received / accepted / rejected / pending (read only) ---------- */
const TRACKED = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CLOSED'];
async function tracker(q = {}) {
  const where = ['p.status IN (?)'];
  const args = [TRACKED];
  const s = v.clean(q.search);
  if (s) {
    const like = `%${s}%`;
    where.push('(p.po_number LIKE ? OR vn.vendor_name LIKE ? OR i.indent_no LIKE ? OR d.material_description LIKE ?)');
    args.push(like, like, like, like);
  }
  if (v.clean(q.from)) { where.push('p.po_date >= ?'); args.push(v.date(q.from, 'From date', { allowFuture: true })); }
  if (v.clean(q.to)) { where.push('p.po_date <= ?'); args.push(v.date(q.to, 'To date', { allowFuture: true })); }
  if (q.vendor_id) { where.push('p.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  const [rows] = await pool.query(
    `SELECT d.id, p.id AS po_id, p.po_number, p.po_date, p.delivery_date, p.status AS po_status, i.indent_no, vn.vendor_name,
            d.material_description, d.unit, d.ordered_qty, d.line_total, d.gst_amount,
            COALESCE(g.received, 0) AS received_qty, COALESCE(g.accepted, 0) AS accepted_qty, COALESCE(g.rejected, 0) AS rejected_qty,
            COALESCE(g.grns, 0) AS grn_count, g.last_date
       FROM purchase_order_details d
       JOIN purchase_order_master p ON p.id = d.po_id
       JOIN indent_master i ON i.id = p.indent_id
       JOIN vendors vn ON vn.id = p.vendor_id
       LEFT JOIN (SELECT gd.po_detail_id, SUM(gd.received_qty) AS received, SUM(gd.accepted_qty) AS accepted, SUM(gd.rejected_qty) AS rejected,
                         COUNT(DISTINCT gd.grn_id) AS grns, MAX(gm.grn_date) AS last_date
                    FROM grn_details gd JOIN grn_master gm ON gm.id = gd.grn_id AND gm.status = 'POSTED' GROUP BY gd.po_detail_id) g ON g.po_detail_id = d.id
      WHERE ${where.join(' AND ')}
      ORDER BY p.id DESC, d.id LIMIT 1000`, args);
  const today = v.date(null);
  const items = rows.map((r) => {
    const ordered = Number(r.ordered_qty); const accepted = P.r3(r.accepted_qty);
    const closed = r.po_status === 'CLOSED';
    const pending = closed ? 0 : P.r3(Math.max(ordered - accepted, 0));
    const unitCost = ordered > 0 ? Number(r.line_total) / ordered : 0;
    const status = pending <= P.EPS && !closed ? 'COMPLETED' : closed ? 'SHORT_CLOSED' : accepted > P.EPS || Number(r.received_qty) > P.EPS ? 'PARTIAL' : 'NOT_STARTED';
    const delivery = r.delivery_date ? String(r.delivery_date).slice(0, 10) : null;
    return {
      ...r, po_date: String(r.po_date).slice(0, 10), delivery_date: delivery, last_date: r.last_date ? String(r.last_date).slice(0, 10) : null,
      ordered_qty: ordered, received_qty: P.r3(r.received_qty), accepted_qty: accepted, rejected_qty: P.r3(r.rejected_qty), pending_qty: pending,
      line_total: Number(r.line_total), received_value: P.r2(accepted * unitCost), grn_count: Number(r.grn_count), status,
      overdue: !!delivery && pending > P.EPS && delivery < today,
    };
  });
  const sum = (k) => P.r2(items.reduce((a, x) => a + x[k], 0));
  return {
    items,
    summary: {
      lines: items.length, pos: new Set(items.map((x) => x.po_id)).size,
      completed: items.filter((x) => x.status === 'COMPLETED').length, partial: items.filter((x) => x.status === 'PARTIAL').length,
      not_started: items.filter((x) => x.status === 'NOT_STARTED').length, short_closed: items.filter((x) => x.status === 'SHORT_CLOSED').length,
      overdue: items.filter((x) => x.overdue).length, ordered_value: sum('line_total'), received_value: sum('received_value'),
    },
  };
}

// POST /orders/:id/email - send the approved PO to the vendor (the result is saved on the PO)
async function email(idRaw, userId) {
  const r = await mail.sendPurchaseOrder(idRaw);
  const po = await getById(idRaw);
  alerts.poEmailed(po, r, userId);
  return { ...po, email: r };
}
module.exports = { list, getById, create, update, decide, cancel, close, refreshReceipt, loadLines, money, tracker, email };