// Quotation (optional stage): the rates one vendor offers for the items of an approved indent.
//   SUBMITTED -> (approve = selected vendor) APPROVED  |  (reject) REJECTED  |  CANCELLED
//   REJECTED  -> (edit & resend) SUBMITTED again with revision + 1; every rejection keeps a snapshot in quotation_revisions
// One QUOTATION (group_no) = all vendors that quoted for the same indent. Each vendor is still stored as its own
// quotation_master row (own number, own status), and they share group_no = the number of the first one.
// The comparison is in indentService.comparison().
// Award (POST /indents/:id/award): each item goes to one vendor (quotation_details.is_chosen); vendors with chosen items
// are APPROVED, open quotations that won nothing are REJECTED.  A PO from a quotation orders only its chosen items.
// A PO can be made from an APPROVED quotation, or directly from the indent without any quotation.
// After an approval / award the vendor gets an e-mail (purchaseEmailService) - a mail problem never fails the approval.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const indents = require('./indentService');
const mail = require('./purchaseEmailService');
const alerts = require('./purchaseNotifyService');

const HEAD_SELECT = `
  SELECT q.*, i.indent_no, i.indent_type, i.department, i.status AS indent_status, vn.vendor_code, vn.vendor_name, vn.mobile AS vendor_mobile, vn.email AS vendor_email,
         vn.address AS vendor_address, vn.city AS vendor_city, vn.gst_number AS vendor_gst, u.full_name AS created_by_name, a.full_name AS approved_by_name,
         (SELECT COUNT(*) FROM quotation_details d WHERE d.quotation_id = q.id) AS item_count,
         (SELECT COUNT(*) FROM quotation_details d WHERE d.quotation_id = q.id AND d.is_chosen = 1) AS chosen_count,
         (SELECT COUNT(*) FROM purchase_order_master pm WHERE pm.quotation_id = q.id AND pm.status NOT IN ('REJECTED','CANCELLED')) AS po_count
    FROM quotation_master q
    JOIN indent_master i ON i.id = q.indent_id
    JOIN vendors vn ON vn.id = q.vendor_id
    JOIN users u ON u.id = q.created_by
    LEFT JOIN users a ON a.id = q.approved_by`;

const MONEY = ['freight_amount', 'additional_charges', 'sub_total', 'gst_total', 'total_amount'];
const shapeHead = (r) => {
  const o = { ...r, quotation_date: String(r.quotation_date).slice(0, 10), valid_until: r.valid_until ? String(r.valid_until).slice(0, 10) : null,
    is_best_vendor: !!r.is_best_vendor, item_count: Number(r.item_count), chosen_count: Number(r.chosen_count || 0), po_count: Number(r.po_count),
    revision: Number(r.revision || 1), delivery_days: r.delivery_days == null ? null : Number(r.delivery_days), group_no: r.group_no || r.quotation_no };
  MONEY.forEach((k) => { o[k] = Number(r[k]); });
  return o;
};

const parseJson = (s) => { if (!s || typeof s === 'object') return s || null; try { return JSON.parse(s); } catch (e) { return null; } };

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'quotation id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE q.id = ?`, [id]);
  if (!rows.length) throw new AppError('Quotation not found', 404);
  const [lines] = await db.query(
    `SELECT d.*, idd.required_qty AS indent_required_qty, idd.material_units AS indent_unit
       FROM quotation_details d JOIN indent_details idd ON idd.id = d.indent_detail_id WHERE d.quotation_id = ? ORDER BY d.id`, [id]);
  const [hist] = await db.query(
    `SELECT r.id, r.revision, r.action, r.remarks, r.snapshot, r.decided_at, u.full_name AS decided_by_name
       FROM quotation_revisions r LEFT JOIN users u ON u.id = r.decided_by WHERE r.quotation_id = ? ORDER BY r.id DESC`, [id]);
  const num = ['required_qty', 'quantity', 'rate', 'gst_percent', 'line_amount', 'disc_percent', 'disc_amount', 'gst_amount', 'line_total', 'indent_required_qty'];
  return {
    ...shapeHead(rows[0]),
    lines: lines.map((l) => { const o = { ...l, is_best_price: !!l.is_best_price, is_chosen: !!l.is_chosen }; num.forEach((k) => { o[k] = Number(l[k]); }); return o; }),
    history: hist.map((h) => ({ ...h, snapshot: parseJson(h.snapshot) })),
  };
}

// GET /quotations?grouped=true - one row per quotation (all its vendors together).
// Group status: any vendor selected -> APPROVED, else any pending -> SUBMITTED, else REJECTED / CANCELLED.
const groupSql = (w) => `
  SELECT COALESCE(q.group_no, q.quotation_no) AS group_no, MIN(q.id) AS id, MIN(q.indent_id) AS indent_id,
         MIN(i.indent_no) AS indent_no, MIN(i.department) AS department, MIN(i.status) AS indent_status, MIN(q.quotation_date) AS quotation_date,
         SUM(q.status <> 'CANCELLED') AS vendor_count,
         GROUP_CONCAT(CASE WHEN q.status <> 'CANCELLED' THEN vn.vendor_name END ORDER BY q.total_amount SEPARATOR ', ') AS vendors,
         MIN(CASE WHEN q.status <> 'CANCELLED' THEN q.total_amount END) AS lowest_total,
         GROUP_CONCAT(CASE WHEN q.status = 'APPROVED' THEN vn.vendor_name END ORDER BY q.id SEPARATOR ', ') AS selected_vendors,
         SUM(COALESCE(po.n, 0)) AS po_count,
         CASE WHEN SUM(q.status = 'APPROVED') > 0 THEN 'APPROVED' WHEN SUM(q.status = 'SUBMITTED') > 0 THEN 'SUBMITTED'
              WHEN SUM(q.status = 'REJECTED') > 0 THEN 'REJECTED' ELSE 'CANCELLED' END AS status
    FROM quotation_master q
    JOIN indent_master i ON i.id = q.indent_id
    JOIN vendors vn ON vn.id = q.vendor_id
    LEFT JOIN (SELECT quotation_id, COUNT(*) AS n FROM purchase_order_master
                WHERE quotation_id IS NOT NULL AND status NOT IN ('REJECTED','CANCELLED') GROUP BY quotation_id) po ON po.quotation_id = q.id
    ${w}
   GROUP BY COALESCE(q.group_no, q.quotation_no)`;

async function listGroups(q) {
  const { page, limit, offset } = v.paging(q);
  const inner = [];
  const innerArgs = [];
  if (q.indent_id) { inner.push('q.indent_id = ?'); innerArgs.push(v.toId(q.indent_id, 'indent id')); }
  const iw = inner.length ? `WHERE ${inner.join(' AND ')}` : '';
  const outer = [];
  const outerArgs = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    outer.push('(g.group_no LIKE ? OR g.indent_no LIKE ? OR g.vendors LIKE ?)');
    outerArgs.push(like, like, like);
  }
  if (q.status) { outer.push('g.status IN (?)'); outerArgs.push(String(q.status).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean)); }
  const ow = outer.length ? `WHERE ${outer.join(' AND ')}` : '';
  const args = [...innerArgs, ...outerArgs];
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM (${groupSql(iw)}) g ${ow}`, args);
  const [rows] = await pool.query(`SELECT g.* FROM (${groupSql(iw)}) g ${ow} ORDER BY g.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [counts] = await pool.query(`SELECT g.status, COUNT(*) AS n FROM (${groupSql(iw)}) g GROUP BY g.status`, innerArgs);
  return {
    items: rows.map((r) => ({ ...r, quotation_date: String(r.quotation_date).slice(0, 10), vendor_count: Number(r.vendor_count),
      lowest_total: r.lowest_total == null ? null : Number(r.lowest_total), po_count: Number(r.po_count) })),
    page, limit, total: Number(total), total_pages: Math.max(Math.ceil(Number(total) / limit), 1),
    summary: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])),
  };
}

async function list(q) {
  if (q.grouped === 'true') return listGroups(q);
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(q.quotation_no LIKE ? OR q.group_no LIKE ? OR i.indent_no LIKE ? OR vn.vendor_name LIKE ? OR q.vendor_ref_no LIKE ?)');
    args.push(like, like, like, like, like);
  }
  if (q.indent_id) { where.push('q.indent_id = ?'); args.push(v.toId(q.indent_id, 'indent id')); }
  if (q.vendor_id) { where.push('q.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  if (q.status) { where.push('q.status IN (?)'); args.push(String(q.status).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean)); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM quotation_master q JOIN indent_master i ON i.id = q.indent_id JOIN vendors vn ON vn.id = q.vendor_id ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY q.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [counts] = await pool.query('SELECT status, COUNT(*) AS n FROM quotation_master GROUP BY status');
  return { items: rows.map(shapeHead), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])) };
}

async function cleanInput(conn, body, selfId = 0) {
  const indentId = v.toId(body.indent_id, 'indent');
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const [[ind]] = await conn.query('SELECT id, indent_no, status FROM indent_master WHERE id = ? FOR UPDATE', [indentId]);
  if (!ind) throw new AppError('Indent not found', 404);
  if (!P.INDENT_OPEN.includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')}. Quotations can be added only to an approved indent that is not fully ordered`);
  const [[vn]] = await conn.query('SELECT id, vendor_name, status FROM vendors WHERE id = ?', [vendorId]);
  if (!vn) throw new AppError('Vendor not found', 404);
  if (vn.status !== 'ACTIVE') throw new AppError(`Vendor ${vn.vendor_name} is ${vn.status.toLowerCase()}`);
  const [[dup]] = await conn.query(
    "SELECT quotation_no FROM quotation_master WHERE indent_id = ? AND vendor_id = ? AND status <> 'CANCELLED' AND id <> ? LIMIT 1", [indentId, vendorId, selfId]);
  if (dup) throw new AppError(`${vn.vendor_name} already has quotation ${dup.quotation_no} for this indent. Edit that one instead`, 409);

  const d = {
    indent_id: indentId, vendor_id: vendorId,
    quotation_date: v.date(body.quotation_date, 'Quotation date'),
    vendor_ref_no: v.optStr(body.vendor_ref_no, 'Vendor quotation ref no', 50),
    valid_until: v.clean(body.valid_until) ? v.date(body.valid_until, 'Valid until', { allowFuture: true }) : null,
    delivery_period: v.optStr(body.delivery_period, 'Delivery period', 100),
    delivery_days: v.intRange(body.delivery_days, 'Delivery days', 0, 365, null),
    payment_terms: v.optStr(body.payment_terms, 'Payment terms', 100),
    additional_charges: v.num(body.additional_charges, 'Additional charges', { max: 999999999, decimals: 2 }),
    charges_note: v.optStr(body.charges_note, 'Charges note', 150),
    remarks: v.optStr(body.remarks, 'Remarks', 255),

        freight_amount: v.num(body.freight_amount, 'Freight', { max: 999999999, decimals: 2 }),
    standard_terms: v.optStr(body.standard_terms, 'Terms', 5000),
    additional_terms: v.optStr(body.additional_terms, 'Other terms', 5000),
  };
  if (d.valid_until && d.valid_until < d.quotation_date) throw new AppError('Valid until cannot be before the quotation date');
  const [ilines] = await conn.query('SELECT id, material_id, material_description, material_units, required_qty FROM indent_details WHERE indent_id = ?', [indentId]);
  const byId = new Map(ilines.map((l) => [l.id, l]));
  const seen = new Set();
  d.lines = P.cleanLines(body.lines, 'item').map((l, i) => {
    const label = `Item ${i + 1}`;
    const lid = v.toId(l.indent_detail_id, `${label}: indent item`);
    const il = byId.get(lid);
    if (!il) throw new AppError(`${label} is not an item of indent ${ind.indent_no}`);
    if (seen.has(lid)) throw new AppError(`${il.material_description} is added twice`);
    seen.add(lid);
    const qty = Number(il.required_qty);   // the indent is approved: its quantity is fixed, whatever the form sends
    const { rate, disc, gst } = P.cleanPriceFields(l, il.material_description);
    const p = P.priceLine(qty, rate, disc, gst);
    return { il, qty, rate, disc, gst, p, remark: v.optStr(l.remark ?? l.remarks, `${il.material_description}: remark`, 255) };
  });
   d.totals = P.totals(d.lines.map((l) => l.p), Number(d.freight_amount || 0) + Number(d.additional_charges || 0));
  return { d, ind, vn };
}

const LINE_COLS = `indent_detail_id = ?, material_id = ?, material_description = ?, unit = ?, required_qty = ?, quantity = ?, rate = ?,
  gst_percent = ?, line_amount = ?, disc_percent = ?, disc_amount = ?, gst_amount = ?, line_total = ?, remark = ?`;
const lineArgs = (l) => [l.il.id, l.il.material_id, l.il.material_description, l.il.material_units, l.il.required_qty, l.qty, l.rate,
  l.gst, l.p.gross, l.disc, l.p.discount, l.p.gst, l.p.total, l.remark];

async function insertLines(conn, qid, lines) {
  for (const l of lines) await conn.query(`INSERT INTO quotation_details SET quotation_id = ?, ${LINE_COLS}`, [qid, ...lineArgs(l)]);
}

// Edit keeps the line ids (a cancelled / rejected PO may still point at them); the award is cleared.
async function saveLines(conn, qid, lines) {
  const [cur] = await conn.query('SELECT id, indent_detail_id, material_description FROM quotation_details WHERE quotation_id = ? FOR UPDATE', [qid]);
  const byLine = new Map(cur.map((r) => [r.indent_detail_id, r]));
  const keep = new Set();
  for (const l of lines) {
    const row = byLine.get(l.il.id);
    if (row) { keep.add(row.id); await conn.query(`UPDATE quotation_details SET ${LINE_COLS}, is_chosen = 0 WHERE id = ?`, [...lineArgs(l), row.id]); } else await insertLines(conn, qid, [l]);
  }
  const removed = cur.filter((r) => !keep.has(r.id));
  if (!removed.length) return;
  const [ref] = await conn.query('SELECT DISTINCT quotation_detail_id AS id FROM purchase_order_details WHERE quotation_detail_id IN (?)', [removed.map((r) => r.id)]);
  if (ref.length) {
    const r = removed.find((x) => ref.some((y) => y.id === x.id));
    throw new AppError(`${r.material_description} was used in a purchase order of this quotation and cannot be removed`);
  }
  await conn.query('DELETE FROM quotation_details WHERE id IN (?)', [removed.map((r) => r.id)]);
}

// Keeps what was rejected (prices, terms, lines) before the vendor sends a revised quotation
async function snapshot(conn, q, action, remarks, userId) {
  const [lines] = await conn.query(
    'SELECT indent_detail_id, material_description, unit, quantity, rate, disc_percent, gst_percent, gst_amount, line_total FROM quotation_details WHERE quotation_id = ? ORDER BY id', [q.id]);
  const snap = {
    quotation_no: q.quotation_no, quotation_date: q.quotation_date ? String(q.quotation_date).slice(0, 10) : null, vendor_ref_no: q.vendor_ref_no,
    valid_until: q.valid_until ? String(q.valid_until).slice(0, 10) : null, delivery_period: q.delivery_period, delivery_days: q.delivery_days,
    payment_terms: q.payment_terms, additional_charges: Number(q.additional_charges), charges_note: q.charges_note,
    sub_total: Number(q.sub_total), gst_total: Number(q.gst_total), total_amount: Number(q.total_amount),
    lines: lines.map((l) => ({ ...l, quantity: Number(l.quantity), rate: Number(l.rate), disc_percent: Number(l.disc_percent), gst_percent: Number(l.gst_percent),
      gst_amount: Number(l.gst_amount), line_total: Number(l.line_total) })),
  };
  await conn.query('INSERT INTO quotation_revisions (quotation_id, revision, action, remarks, snapshot, decided_by) VALUES (?,?,?,?,?,?)',
    [q.id, Number(q.revision || 1), action, remarks ? String(remarks).slice(0, 255) : null, JSON.stringify(snap), userId || null]);
}

// const saveExtra = (conn, id, d) => conn.query(
//   'UPDATE quotation_master SET freight_amount = ?, standard_terms = ?, additional_terms = ? WHERE id = ?',
//   [d.freight_amount || 0, d.standard_terms, d.additional_terms, id]);

const saveExtra = async (conn, id, d) => {
  await conn.query(
    `UPDATE quotation_master
        SET freight_amount = ?,
            standard_terms = ?,
            additional_terms = ?
      WHERE id = ?`,
    [
      Number(d.freight_amount || 0),
      d.standard_terms || null,
      d.additional_terms || null,
      id
    ]
  );
};


async function create(body, userId, ip) {
  const out = await withTransaction(async (conn) => {
    const { d } = await cleanInput(conn, body);
    const no = await nextNumber(conn, 'QUOTATION');
    // every vendor of the same indent joins the same quotation (the first vendor's number)
    const [[g]] = await conn.query(
      "SELECT group_no FROM quotation_master WHERE indent_id = ? AND status <> 'CANCELLED' AND group_no IS NOT NULL ORDER BY id LIMIT 1", [d.indent_id]);
    const groupNo = g ? g.group_no : no;
    const [r] = await conn.query(
      `INSERT INTO quotation_master (quotation_no, group_no, indent_id, vendor_id, quotation_date, vendor_ref_no, valid_until, delivery_period, delivery_days, payment_terms,
         additional_charges, charges_note, sub_total, gst_total, total_amount, status, remarks, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'SUBMITTED', ?, ?)`,
      [no, groupNo, d.indent_id, d.vendor_id, d.quotation_date, d.vendor_ref_no, d.valid_until, d.delivery_period, d.delivery_days, d.payment_terms,
        d.additional_charges, d.charges_note, d.totals.sub_total, d.totals.gst_total, d.totals.total_amount, d.remarks, userId]);
    await insertLines(conn, r.insertId, d.lines);
    await saveExtra(conn, r.insertId, d);
    await indents.refreshStatus(conn, d.indent_id);
    await audit({ userId, action: 'CREATE', table: 'quotation_master', recordId: r.insertId, newValues: { quotation_no: no, group_no: groupNo, indent_id: d.indent_id, vendor_id: d.vendor_id, total: d.totals.total_amount }, ip }, conn);
    return getById(r.insertId, conn);
  });
  alerts.quotationPending(out, userId);
    // mail.sendQuotationReceived(out.id).catch(() => {}); // verification mail to the vendor; a mail problem never stops the save
  return out;
}

async function lockQuotation(conn, id) {
  const [[q]] = await conn.query('SELECT * FROM quotation_master WHERE id = ? FOR UPDATE', [id]);
  if (!q) throw new AppError('Quotation not found', 404);
  return q;
}

// SUBMITTED: plain edit.  REJECTED (indent still open): edit & send again -> revision + 1, back to SUBMITTED, decision and e-mail cleared.
async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'quotation id');
  let resent = false;
  const out = await withTransaction(async (conn) => {
    const cur = await lockQuotation(conn, id);
    if (!['SUBMITTED', 'REJECTED'].includes(cur.status)) throw new AppError(`Quotation ${cur.quotation_no} is ${cur.status.toLowerCase().replace(/_/g, ' ')} and cannot be edited`);
    if (body.indent_id && Number(body.indent_id) !== cur.indent_id) throw new AppError('The indent of a quotation cannot be changed');
    resent = cur.status === 'REJECTED';
    const { d } = await cleanInput(conn, { ...body, indent_id: cur.indent_id }, id); // also checks that the indent is still open
    await conn.query(
      `UPDATE quotation_master SET vendor_id=?, quotation_date=?, vendor_ref_no=?, valid_until=?, delivery_period=?, delivery_days=?, payment_terms=?,
         additional_charges=?, charges_note=?, sub_total=?, gst_total=?, total_amount=?, remarks=? WHERE id=?`,
      [d.vendor_id, d.quotation_date, d.vendor_ref_no, d.valid_until, d.delivery_period, d.delivery_days, d.payment_terms,
        d.additional_charges, d.charges_note, d.totals.sub_total, d.totals.gst_total, d.totals.total_amount, d.remarks, id]);
    if (resent) {
      await conn.query(
        `UPDATE quotation_master SET status = 'SUBMITTED', revision = revision + 1, is_best_vendor = 0, approved_by = NULL, approved_at = NULL,
           approval_remarks = NULL, emailed_at = NULL, email_status = NULL WHERE id = ?`, [id]);
    }
    await saveLines(conn, id, d.lines);
        await saveExtra(conn, id, d);
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: 'UPDATE', table: 'quotation_master', recordId: id, oldValues: { status: cur.status, total: Number(cur.total_amount), revision: Number(cur.revision || 1) },
      newValues: { status: 'SUBMITTED', total: d.totals.total_amount, revision: Number(cur.revision || 1) + (resent ? 1 : 0) }, ip }, conn);
    return getById(id, conn);
  });
  if (resent) alerts.quotationPending(out, userId, true);
  return { ...out, resent };
}

// mail + alerts after an approval (never throws)
async function afterApproval(q, userId) {
  alerts.quotationApproved(q, userId, null);   // quotations are not mailed, only the PO is
  return { sent: false, message: '' };
}

// approve = this vendor is selected (several quotations may be approved, e.g. different items from different vendors).
// Its items that are not already awarded to another vendor become its chosen items.
async function decide(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'quotation id');
  const approve = v.toBool(body.approve, 'Approve');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  const out = await withTransaction(async (conn) => {
    const cur = await lockQuotation(conn, id);
    if (cur.status !== 'SUBMITTED') throw new AppError(`Quotation ${cur.quotation_no} is not waiting for approval`);
    if (approve) {
      const [[ind]] = await conn.query('SELECT indent_no, status FROM indent_master WHERE id = ?', [cur.indent_id]);
      if (!P.INDENT_OPEN.includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')}`);
      const [taken] = await conn.query(
        `SELECT d2.indent_detail_id AS id FROM quotation_details d2 JOIN quotation_master q2 ON q2.id = d2.quotation_id
          WHERE q2.indent_id = ? AND q2.id <> ? AND q2.status = 'APPROVED' AND d2.is_chosen = 1`, [cur.indent_id, id]);
      await conn.query(`UPDATE quotation_details SET is_chosen = 1 WHERE quotation_id = ?${taken.length ? ' AND indent_detail_id NOT IN (?)' : ''}`,
        taken.length ? [id, taken.map((t) => t.id)] : [id]);
      const [[c]] = await conn.query('SELECT COUNT(*) AS n FROM quotation_details WHERE quotation_id = ? AND is_chosen = 1', [id]);
      if (!Number(c.n)) throw new AppError('Every item of this quotation is already awarded to another vendor. Use "Approve selection" on the indent to change the award');
    } else {
      await snapshot(conn, cur, 'REJECTED', remarks, userId);
    }
    const status = approve ? 'APPROVED' : 'REJECTED';
    await conn.query('UPDATE quotation_master SET status = ?, is_best_vendor = ?, approved_by = ?, approved_at = NOW(), approval_remarks = ? WHERE id = ?',
      [status, approve ? 1 : 0, userId, remarks, id]);
    await audit({ userId, action: approve ? 'APPROVE' : 'REJECT', table: 'quotation_master', recordId: id, oldValues: { status: cur.status }, newValues: { status, remarks }, ip }, conn);
    return getById(id, conn);
  });
  if (!approve) { alerts.quotationRejected(out, remarks, userId); return out; }
  const email = await afterApproval(out, userId);
  return { ...(await getById(id)), email };
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'quotation id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const cur = await lockQuotation(conn, id);
    if (!['SUBMITTED', 'APPROVED', 'REJECTED'].includes(cur.status)) throw new AppError(`Quotation ${cur.quotation_no} is ${cur.status.toLowerCase()} and cannot be cancelled`);
    const [[po]] = await conn.query('SELECT COUNT(*) AS n FROM purchase_order_master WHERE quotation_id = ? AND status NOT IN (?)', [id, ['REJECTED', 'CANCELLED']]);
    if (Number(po.n)) throw new AppError('A purchase order was made from this quotation. Cancel the PO first');
    await conn.query("UPDATE quotation_master SET status = 'CANCELLED', is_best_vendor = 0, approval_remarks = ? WHERE id = ?", [reason, id]);
    await conn.query('UPDATE quotation_details SET is_chosen = 0 WHERE quotation_id = ?', [id]);
    await indents.refreshStatus(conn, cur.indent_id);
    await audit({ userId, action: 'CANCEL', table: 'quotation_master', recordId: id, oldValues: { status: cur.status }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

/**
 * Award each indent item to one vendor: body { awards: [{ indent_detail_id, quotation_id }], remarks }.
 *   - every item that has an open (SUBMITTED / APPROVED) quotation must be awarded exactly once
 *   - an item already on a live PO of a quotation must stay with that quotation
 *   - quotations with awarded items -> APPROVED (the one with most items = best vendor); open ones without -> REJECTED
 * After commit: each awarded vendor gets the award e-mail, and the alerts go out.
 */
async function award(indentIdRaw, body, userId, ip) {
  const indentId = v.toId(indentIdRaw, 'indent id');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!Array.isArray(body.awards) || !body.awards.length) throw new AppError('Choose a vendor for each item');
  if (body.awards.length > 500) throw new AppError('Too many items');

  const res = await withTransaction(async (conn) => {
    const ind = await indents.lockIndent(conn, indentId);
    if (!P.INDENT_OPEN.includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')}. Items can be awarded only on an approved indent that is not fully ordered`);
    const [qs] = await conn.query(
      `SELECT q.*, vn.vendor_name FROM quotation_master q JOIN vendors vn ON vn.id = q.vendor_id
        WHERE q.indent_id = ? AND q.status IN (?) ORDER BY q.id FOR UPDATE`, [indentId, indents.AWARDABLE]);
    if (!qs.length) throw new AppError('This indent has no open quotation to award');
    const qById = new Map(qs.map((q) => [q.id, q]));
    const [details] = await conn.query('SELECT * FROM quotation_details WHERE quotation_id IN (?) ORDER BY id FOR UPDATE', [qs.map((q) => q.id)]);
    const [ilines] = await conn.query('SELECT id, material_description FROM indent_details WHERE indent_id = ?', [indentId]);
    const nameOf = new Map(ilines.map((l) => [l.id, l.material_description]));

    const chosen = new Map(); // indent_detail_id -> quotation_details row
    body.awards.forEach((a, i) => {
      const lid = v.toId(a && a.indent_detail_id, `Award ${i + 1}: item`);
      const qid = v.toId(a && a.quotation_id, `Award ${i + 1}: quotation`);
      if (!nameOf.has(lid)) throw new AppError(`Award ${i + 1} is not an item of indent ${ind.indent_no}`);
      if (chosen.has(lid)) throw new AppError(`${nameOf.get(lid)} is awarded twice`);
      const q = qById.get(qid);
      if (!q) throw new AppError(`${nameOf.get(lid)}: that quotation is not open for award (only pending / approved quotations of this indent)`);
      const det = details.find((d) => d.quotation_id === qid && d.indent_detail_id === lid);
      if (!det) throw new AppError(`${q.vendor_name} did not quote for ${nameOf.get(lid)}`);
      chosen.set(lid, det);
    });
    const quoted = [...new Set(details.map((d) => d.indent_detail_id))];
    const missing = quoted.find((lid) => !chosen.has(lid));
    if (missing) throw new AppError(`Choose a vendor for ${nameOf.get(missing)}`);

    // an item already ordered from a quotation stays with it
    const [poLines] = await conn.query(
      `SELECT pm.po_number, pm.quotation_id, qd.indent_detail_id
         FROM purchase_order_details pd JOIN purchase_order_master pm ON pm.id = pd.po_id JOIN quotation_details qd ON qd.id = pd.quotation_detail_id
        WHERE pm.indent_id = ? AND pm.quotation_id IS NOT NULL AND pm.status IN (?)`, [indentId, [...P.PO_LIVE, 'CLOSED']]);
    for (const pl of poLines) {
      const det = chosen.get(pl.indent_detail_id);
      if (det && det.quotation_id !== pl.quotation_id) {
        const q = qById.get(pl.quotation_id);
        throw new AppError(`${nameOf.get(pl.indent_detail_id)} is already ordered on ${pl.po_number}${q ? ` from ${q.vendor_name}` : ''}. It cannot be awarded to another vendor`);
      }
    }

    const chosenIds = [...chosen.values()].map((d) => d.id);
    const before = new Map(qs.map((q) => [q.id, details.filter((d) => d.quotation_id === q.id && d.is_chosen).map((d) => d.id).sort().join(',')]));
    await conn.query('UPDATE quotation_details SET is_chosen = IF(id IN (?), 1, 0) WHERE quotation_id IN (?)', [chosenIds, qs.map((q) => q.id)]);
    const count = (qid) => chosenIds.filter((cid) => details.find((d) => d.id === cid).quotation_id === qid).length;
    const winners = qs.filter((q) => count(q.id) > 0);
    const losers = qs.filter((q) => count(q.id) === 0);
    const best = [...winners].sort((a, b) => (count(b.id) - count(a.id)) || (Number(a.total_amount) - Number(b.total_amount)))[0];
    const names = winners.map((q) => q.vendor_name).join(', ');
    const changed = [];
    for (const q of winners) {
      const after = details.filter((d) => d.quotation_id === q.id && chosenIds.includes(d.id)).map((d) => d.id).sort().join(',');
      if (q.status === 'SUBMITTED') {
        await conn.query("UPDATE quotation_master SET status = 'APPROVED', approved_by = ?, approved_at = NOW(), approval_remarks = ? WHERE id = ?", [userId, remarks, q.id]);
      }
      await conn.query('UPDATE quotation_master SET is_best_vendor = ? WHERE id = ?', [q.id === best.id ? 1 : 0, q.id]);
      if (q.status === 'SUBMITTED' || after !== before.get(q.id) || !q.emailed_at) changed.push(q.id);
    }
    const reason = `Not selected (awarded to ${names})`.slice(0, 255);
    for (const q of losers) {
      await snapshot(conn, q, 'REJECTED', reason, userId);
      await conn.query("UPDATE quotation_master SET status = 'REJECTED', is_best_vendor = 0, approved_by = ?, approved_at = NOW(), approval_remarks = ? WHERE id = ?", [userId, reason, q.id]);
    }
    await indents.refreshStatus(conn, indentId);
    await audit({ userId, action: 'APPROVE', table: 'indent_master', recordId: indentId,
      newValues: { award: [...chosen.entries()].map(([lid, d]) => ({ indent_detail_id: lid, quotation_id: d.quotation_id })), approved: winners.map((q) => q.id), rejected: losers.map((q) => q.id), remarks }, ip }, conn);
    return { ind, winners, losers, changed, reason };
  });

  // after commit: vendor e-mails + alerts (never fail the award)
  const emails = [];
  for (const q of res.winners) {
    const info = { ...q, indent_no: res.ind.indent_no, indent_id: indentId };
    if (res.changed.includes(q.id)) {
      const email = await afterApproval(info, userId);
      emails.push({ quotation_id: q.id, vendor_name: q.vendor_name, sent: !!email.sent, message: email.message });
    }
  }
  res.losers.forEach((q) => alerts.quotationRejected({ ...q, indent_no: res.ind.indent_no }, res.reason, userId));
  return { ...(await indents.comparison(indentId)), emails, approved: res.winners.length, rejected: res.losers.length };
}

// POST /quotations/:id/email {force} - (re)send the award e-mail of an approved quotation
async function email(idRaw, body = {}) {
  const id = v.toId(idRaw, 'quotation id');
  const q = await getById(id);
  if (q.status !== 'APPROVED') throw new AppError(`Quotation ${q.quotation_no} is ${q.status.toLowerCase()}. Only an approved quotation is e-mailed to the vendor`, 409);
  const force = body.force === undefined ? true : v.toBool(body.force, 'Force');
  const r = await mail.sendQuotationAward(id, { force });
  return { ...(await getById(id)), email: r };
}

module.exports = { list, getById, create, update, decide, cancel, award, email };