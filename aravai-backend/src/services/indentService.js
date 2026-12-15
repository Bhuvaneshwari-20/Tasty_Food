// Indent = the first step of Purchase. Raw Material / Company Machine / Other.
//   PENDING -> (approve) APPROVED -> QUOTATION_RECEIVED -> PARTIALLY_ORDERED -> PO_CREATED (fully ordered)
//           -> (reject)  REJECTED  (edit = sent for approval again)
//   CLOSED    = no more ordering (rest of the quantity is not needed any more)
//   CANCELLED = only while no live PO exists
// Re-edit after approval: the requester asks (re_edit_status 1), an approver allows (2) or denies (0).
//   An allowed indent (APPROVED / QUOTATION_RECEIVED, no PO) can be edited once: it goes back to PENDING and its open quotations are cancelled.
// Only the person who raised the indent (or Super Admin) may edit it.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const { SUPER } = require('../utils/roles');
const alerts = require('./purchaseNotifyService');

const LIVE_OR_CLOSED = [...P.PO_LIVE, 'CLOSED'];
const RE_EDIT = { NONE: 0, REQUESTED: 1, ALLOWED: 2 };
const RE_EDITABLE = ['APPROVED', 'QUOTATION_RECEIVED'];
const isSuper = (user) => !!user && user.role_name === SUPER;
const idOf = (user) => (user && typeof user === 'object' ? user.id : user);

/**
 * Quantity already ordered per indent line.
 * Live POs count with their full ordered quantity; a CLOSED (short-closed) PO counts only what was accepted, so the rest can be ordered again.
 * excludePoId: the PO being edited (its old quantities must not count against itself).
 */
async function orderedByLine(db, lineIds, excludePoId = 0) {
  const out = new Map();
  if (!lineIds.length) return out;
  const [rows] = await db.query(
    `SELECT pd.indent_detail_id AS id,
            SUM(CASE WHEN pm.status = 'CLOSED' THEN COALESCE(acc.accepted, 0) ELSE pd.ordered_qty END) AS ordered,
            SUM(COALESCE(acc.accepted, 0)) AS accepted
       FROM purchase_order_details pd
       JOIN purchase_order_master pm ON pm.id = pd.po_id
       LEFT JOIN (SELECT gd.po_detail_id, SUM(gd.accepted_qty) AS accepted
                    FROM grn_details gd JOIN grn_master g ON g.id = gd.grn_id AND g.status = 'POSTED'
                   GROUP BY gd.po_detail_id) acc ON acc.po_detail_id = pd.id
      WHERE pd.indent_detail_id IN (?) AND pm.status IN (?) AND pm.id <> ?
      GROUP BY pd.indent_detail_id`, [lineIds, LIVE_OR_CLOSED, excludePoId]);
  rows.forEach((r) => out.set(r.id, { ordered: P.r3(r.ordered), accepted: P.r3(r.accepted) }));
  return out;
}

// Works out the status of an approved indent from what has been ordered. Call inside the transaction that changed a PO / quotation.
async function refreshStatus(conn, indentId) {
  const [[ind]] = await conn.query('SELECT id, status FROM indent_master WHERE id = ? FOR UPDATE', [indentId]);
  if (!ind || !['APPROVED', 'QUOTATION_RECEIVED', 'PARTIALLY_ORDERED', 'PO_CREATED'].includes(ind.status)) return ind && ind.status;
  const [lines] = await conn.query('SELECT id, required_qty FROM indent_details WHERE indent_id = ?', [indentId]);
  const ord = await orderedByLine(conn, lines.map((l) => l.id));
  const done = lines.filter((l) => (ord.get(l.id)?.ordered || 0) >= Number(l.required_qty) - P.EPS).length;
  const any = lines.some((l) => (ord.get(l.id)?.ordered || 0) > P.EPS);
  let status;
  if (lines.length && done === lines.length) status = 'PO_CREATED';
  else if (any) status = 'PARTIALLY_ORDERED';
  else {
    const [[qn]] = await conn.query("SELECT COUNT(*) AS n FROM quotation_master WHERE indent_id = ? AND status <> 'CANCELLED'", [indentId]);
    status = Number(qn.n) ? 'QUOTATION_RECEIVED' : 'APPROVED';
  }
  if (status !== ind.status) await conn.query('UPDATE indent_master SET status = ? WHERE id = ?', [status, indentId]);
  return status;
}

/* ---------- read ---------- */
const HEAD_SELECT = `
  SELECT i.*, u.full_name AS requested_by_name, a.full_name AS approved_by_name,
         rr.full_name AS re_edit_requested_by_name, rd.full_name AS re_edit_decided_by_name,
         (SELECT COUNT(*) FROM indent_details d WHERE d.indent_id = i.id) AS item_count,
         (SELECT GROUP_CONCAT(d.material_description ORDER BY d.id SEPARATOR ', ') FROM indent_details d WHERE d.indent_id = i.id) AS items_text,
         (SELECT COUNT(*) FROM quotation_master qm WHERE qm.indent_id = i.id AND qm.status <> 'CANCELLED') AS quotation_count,
         (SELECT COUNT(*) FROM purchase_order_master pm WHERE pm.indent_id = i.id AND pm.status NOT IN ('REJECTED','CANCELLED')) AS po_count
    FROM indent_master i
    JOIN users u ON u.id = i.requested_by
    LEFT JOIN users a ON a.id = i.approved_by
    LEFT JOIN users rr ON rr.id = i.re_edit_requested_by
    LEFT JOIN users rd ON rd.id = i.re_edit_decided_by`;

const shapeHead = (r) => ({
  ...r, indent_date: String(r.indent_date).slice(0, 10),
  item_count: Number(r.item_count), quotation_count: Number(r.quotation_count), po_count: Number(r.po_count),
  re_edit_status: Number(r.re_edit_status || 0),
});

async function loadLines(db, indentId) {
  const [rows] = await db.query(
    `SELECT d.*, m.material_code, m.unit AS material_unit, m.current_stock, c.category_name, mm.machine_code,
            vn.vendor_name AS preferred_vendor_name
       FROM indent_details d
       LEFT JOIN materials m ON m.id = d.material_id
       LEFT JOIN material_categories c ON c.id = COALESCE(d.category_id, m.category_id)
       LEFT JOIN machine_master mm ON mm.id = d.machine_id
       LEFT JOIN vendors vn ON vn.id = d.preferred_vendor_id
      WHERE d.indent_id = ? ORDER BY d.id`, [indentId]);
  const ord = await orderedByLine(db, rows.map((r) => r.id));
  return rows.map((r) => {
    const o = ord.get(r.id) || { ordered: 0, accepted: 0 };
    const req = Number(r.required_qty);
    return {
      ...r, required_qty: req, current_stock: r.current_stock == null ? null : Number(r.current_stock),
      stock_at_indent: Number(r.existing_functional_qty),
      required_delivery_date: r.required_delivery_date ? String(r.required_delivery_date).slice(0, 10) : null,
      ordered_qty: o.ordered, received_qty: o.accepted, pending_qty: P.r3(Math.max(req - o.ordered, 0)),
    };
  });
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'indent id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE i.id = ?`, [id]);
  if (!rows.length) throw new AppError('Indent not found', 404);
  const head = shapeHead(rows[0]);
  const [quotations] = await db.query(
    `SELECT q.id, q.quotation_no, q.group_no, q.quotation_date, q.status, q.total_amount, q.is_best_vendor, q.valid_until, q.revision, q.emailed_at, q.email_status,
            q.approval_remarks, vn.vendor_name,
            (SELECT COUNT(*) FROM quotation_details qd WHERE qd.quotation_id = q.id AND qd.is_chosen = 1) AS chosen_count
       FROM quotation_master q JOIN vendors vn ON vn.id = q.vendor_id WHERE q.indent_id = ? ORDER BY q.id`, [id]);
  const [orders] = await db.query(
    `SELECT p.id, p.po_number, p.po_date, p.status, p.total_amount, p.quotation_id, vn.vendor_name
       FROM purchase_order_master p JOIN vendors vn ON vn.id = p.vendor_id WHERE p.indent_id = ? ORDER BY p.id`, [id]);
  return {
    ...head,
    lines: await loadLines(db, id),
    quotations: quotations.map((q) => ({ ...q, quotation_date: String(q.quotation_date).slice(0, 10), total_amount: Number(q.total_amount), is_best_vendor: !!q.is_best_vendor,
      chosen_count: Number(q.chosen_count), revision: Number(q.revision || 1) })),
    orders: orders.map((o) => ({ ...o, po_date: String(o.po_date).slice(0, 10), total_amount: Number(o.total_amount), source: o.quotation_id ? 'QUOTATION' : 'DIRECT' })),
  };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push(`(i.indent_no LIKE ? OR i.department LIKE ? OR i.requester_name LIKE ? OR i.purpose LIKE ?
                 OR EXISTS (SELECT 1 FROM indent_details d WHERE d.indent_id = i.id AND d.material_description LIKE ?))`);
    args.push(like, like, like, like, like);
  }
  if (q.status) {
    const list = String(q.status).toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
    const statuses = list.filter((s) => s !== 'REEDIT');
    const cond = [];
    if (statuses.length) { cond.push('i.status IN (?)'); args.push(statuses); }
    if (list.includes('REEDIT')) cond.push(`i.re_edit_status = ${RE_EDIT.REQUESTED}`); // "Re-edit requested" filter
    if (cond.length) where.push(`(${cond.join(' OR ')})`);
  }
  if (q.indent_type) { where.push('i.indent_type = ?'); args.push(P.enumOf(q.indent_type, P.INDENT_TYPES, 'Indent type')); }
  if (q.open === 'true') { where.push('i.status IN (?)'); args.push(P.INDENT_OPEN); }
  if (q.quotable === 'true') where.push("i.status = 'APPROVED'"); // approved, no live quotation yet
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM indent_master i ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY i.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [counts] = await pool.query('SELECT status, COUNT(*) AS n FROM indent_master GROUP BY status');
  const [[re]] = await pool.query(`SELECT COUNT(*) AS n FROM indent_master WHERE re_edit_status = ${RE_EDIT.REQUESTED}`);
  return {
    items: rows.map(shapeHead), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    summary: { ...Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])), REEDIT: Number(re.n) }, // REEDIT overlaps the statuses (not part of "All")
  };
}

/* ---------- write ---------- */
async function cleanInput(db, body) {
  const d = {
    indent_type: P.enumOf(body.indent_type, P.INDENT_TYPES, 'Indent type', 'RAW_MATERIAL'),
    indent_date: v.date(body.indent_date, 'Indent date'),
    department: v.reqStr(body.department, 'Department', 80),
    requester_name: v.optStr(body.requester_name, 'Requested by', 100),
    purpose: v.optStr(body.purpose, 'Purpose', 255),
    remarks: v.optStr(body.remarks, 'Remarks', 255),
  };
  const raw = P.cleanLines(body.lines, 'item');
  const seen = new Set();
  d.lines = [];
  for (let i = 0; i < raw.length; i += 1) {
    const l = raw[i] || {};
    const label = `Item ${i + 1}`;
    const line = {
      id: l.id ? v.toId(l.id, `${label}: line id`) : null, // existing line (edit keeps it, so quotations / POs stay linked)
      required_qty: v.positive(l.required_qty, `${label}: required quantity`),
      required_delivery_date: v.clean(l.required_delivery_date) ? v.date(l.required_delivery_date, `${label}: required date`, { allowFuture: true }) : null,
      specification: v.optStr(l.specification, `${label}: specification`, 255),
      purpose: v.optStr(l.purpose, `${label}: purpose`, 255),
      remarks: v.optStr(l.remarks, `${label}: remarks`, 255),
      preferred_vendor_id: l.preferred_vendor_id ? v.toId(l.preferred_vendor_id, `${label}: preferred vendor`) : null,
      material_id: null, category_id: null, existing: 0, machine_id: null, machine_name: null, machine_model: null, machine_ref: null,
    };
    let unit = v.optStr(l.unit ?? l.material_units, `${label}: unit`, 20);
    if (d.indent_type === 'RAW_MATERIAL') {
      const mid = v.toId(l.material_id, `${label}: material`);
      if (seen.has(mid)) throw new AppError(`${label}: the same material is added twice`);
      seen.add(mid);
      const [[m]] = await db.query('SELECT id, material_name, unit, category_id, current_stock, is_active FROM materials WHERE id = ?', [mid]);
      if (!m) throw new AppError(`${label}: material not found`, 404);
      if (!m.is_active) throw new AppError(`${label}: ${m.material_name} is inactive`);
      if (m.unit) unit = m.unit; // a stocked material keeps its own unit
      else if (!unit) throw new AppError(`${label}: select the unit of ${m.material_name}`);
      Object.assign(line, { material_id: m.id, category_id: m.category_id, existing: Number(m.current_stock), material_description: m.material_name });
    } else {
      line.material_description = v.reqStr(l.material_description ?? l.item_name, `${label}: item name`, 255);
      if (!unit) unit = 'NOS';
      if (d.indent_type === 'MACHINE') {
        if (l.machine_id) {
          const mid = v.toId(l.machine_id, `${label}: machine`);
          const [[mm]] = await db.query('SELECT id, machine_name FROM machine_master WHERE id = ?', [mid]);
          if (!mm) throw new AppError(`${label}: machine not found`, 404);
          line.machine_id = mm.id;
        }
        line.machine_name = v.optStr(l.machine_name, `${label}: machine name`, 150);
        line.machine_model = v.optStr(l.machine_model, `${label}: model`, 100);
        line.machine_ref = v.optStr(l.machine_ref, `${label}: machine id / serial no`, 100);
      }
    }
    if (unit && d.indent_type === 'RAW_MATERIAL') {
      const [[u]] = await db.query('SELECT unit_name FROM material_units WHERE unit_name = ?', [unit]);
      if (!u) throw new AppError(`${label}: unit ${unit} does not exist. Add it in Material Master first`);
    }
    line.unit = unit;
    if (line.preferred_vendor_id) {
      const [[vn]] = await db.query('SELECT id FROM vendors WHERE id = ?', [line.preferred_vendor_id]);
      if (!vn) throw new AppError(`${label}: preferred vendor not found`, 404);
    }
    d.lines.push(line);
  }
  return d;
}

async function insertLines(conn, indentId, lines) {
  for (const l of lines) {
    await conn.query(
      `INSERT INTO indent_details (indent_id, material_id, category_id, material_description, specification, material_units,
         preferred_vendor_id, existing_functional_qty, required_qty, required_delivery_date, purpose, remarks,
         machine_id, machine_name, machine_model, machine_ref)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [indentId, l.material_id, l.category_id, l.material_description, l.specification, l.unit, l.preferred_vendor_id, l.existing,
        l.required_qty, l.required_delivery_date, l.purpose, l.remarks, l.machine_id, l.machine_name, l.machine_model, l.machine_ref]);
  }
}

/**
 * Edit = upsert by line id (quotation_details and purchase_order_details point at indent_details, so lines are never
 * deleted and re-inserted): existing lines are updated, new ones inserted, removed ones deleted only when nothing refers to them.
 * A raw-material line sent without its id is matched by material (older app versions).
 */
async function upsertLines(conn, indentId, lines) {
  const [cur] = await conn.query('SELECT id, material_id, material_description FROM indent_details WHERE indent_id = ? ORDER BY id FOR UPDATE', [indentId]);
  const byId = new Map(cur.map((r) => [r.id, r]));
  const used = new Set();
  const fresh = [];
  for (const l of lines) {
    let row = l.id ? byId.get(l.id) : null;
    if (l.id && !row) throw new AppError(`${l.material_description}: this line is not part of the indent`);
    if (!row && l.material_id) row = cur.find((r) => !used.has(r.id) && r.material_id === l.material_id && !lines.some((x) => x.id === r.id));
    if (row && used.has(row.id)) throw new AppError(`${l.material_description} is added twice`);
    if (!row) { fresh.push(l); continue; }
    used.add(row.id);
    await conn.query(
      `UPDATE indent_details SET material_id=?, category_id=?, material_description=?, specification=?, material_units=?, preferred_vendor_id=?,
         existing_functional_qty=?, required_qty=?, required_delivery_date=?, purpose=?, remarks=?, machine_id=?, machine_name=?, machine_model=?, machine_ref=?
       WHERE id=?`,
      [l.material_id, l.category_id, l.material_description, l.specification, l.unit, l.preferred_vendor_id, l.existing, l.required_qty,
        l.required_delivery_date, l.purpose, l.remarks, l.machine_id, l.machine_name, l.machine_model, l.machine_ref, row.id]);
  }
  const removed = cur.filter((r) => !used.has(r.id));
  if (removed.length) {
    const ids = removed.map((r) => r.id);
    const [refQ] = await conn.query('SELECT DISTINCT indent_detail_id AS id FROM quotation_details WHERE indent_detail_id IN (?)', [ids]);
    const [refP] = await conn.query('SELECT DISTINCT indent_detail_id AS id FROM purchase_order_details WHERE indent_detail_id IN (?)', [ids]);
    const ref = new Set([...refQ, ...refP].map((r) => r.id));
    const blocked = removed.find((r) => ref.has(r.id));
    if (blocked) {
      throw new AppError(`${blocked.material_description} has ${refP.some((r) => r.id === blocked.id) ? 'purchase orders' : 'quotations'}, it cannot be removed. Keep the item (you can change its quantity)`);
    }
    await conn.query('DELETE FROM indent_details WHERE id IN (?)', [ids]);
  }
  await insertLines(conn, indentId, fresh);
}

// Inside the caller's transaction (also used by Production Request -> "Raise purchase indent")
async function createIn(conn, body, userId, ip) {
  const d = await cleanInput(conn, body);
  const no = await nextNumber(conn, 'INDENT');
  const [r] = await conn.query(
    `INSERT INTO indent_master (indent_no, indent_date, indent_type, department, requester_name, purpose, requested_by, status, remarks)
     VALUES (?,?,?,?,?,?,?, 'PENDING', ?)`,
    [no, d.indent_date, d.indent_type, d.department, d.requester_name, d.purpose, userId, d.remarks]);
  await insertLines(conn, r.insertId, d.lines);
  const created = await getById(r.insertId, conn);
  await audit({ userId, action: 'CREATE', table: 'indent_master', recordId: r.insertId, newValues: { indent_no: no, type: d.indent_type, lines: d.lines.length }, ip }, conn);
  return created;
}

async function create(body, userId, ip) {
  const created = await withTransaction((conn) => createIn(conn, body, idOf(userId), ip));
  alerts.indentPending(created, idOf(userId));
  return created;
}

async function lockIndent(conn, id) {
  const [[ind]] = await conn.query('SELECT * FROM indent_master WHERE id = ? FOR UPDATE', [id]);
  if (!ind) throw new AppError('Indent not found', 404);
  return ind;
}

const livePoCount = async (conn, id) => Number((await conn.query('SELECT COUNT(*) AS n FROM purchase_order_master WHERE indent_id = ? AND status IN (?)', [id, LIVE_OR_CLOSED]))[0][0].n);

/**
 * Edit:
 *   PENDING / REJECTED                         -> saved and (again) waiting for approval
 *   APPROVED / QUOTATION_RECEIVED + re-edit allowed (no PO) -> back to PENDING, approval cleared,
 *                                                 SUBMITTED / APPROVED quotations cancelled ('Indent re-edited')
 * Only the requester (the user who raised it) or Super Admin may edit.  user = req.user (or a user id for old callers)
 */
async function update(idRaw, body, user, ip) {
  const id = v.toId(idRaw, 'indent id');
  const userId = idOf(user);
  let reEdited = false;
  const after = await withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (typeof user === 'object' && !isSuper(user) && ind.requested_by !== userId) {
      throw new AppError(`Only the person who raised indent ${ind.indent_no} (or Super Admin) can edit it`, 403);
    }
    reEdited = RE_EDITABLE.includes(ind.status) && Number(ind.re_edit_status) === RE_EDIT.ALLOWED;
    if (!['PENDING', 'REJECTED'].includes(ind.status) && !reEdited) {
      const hint = RE_EDITABLE.includes(ind.status) ? '. Ask for a re-edit first' : '';
      throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')} and cannot be edited${hint}`);
    }
    if (reEdited && await livePoCount(conn, id)) throw new AppError(`Indent ${ind.indent_no} already has purchase orders and cannot be re-edited`);
    const d = await cleanInput(conn, body);
    const before = await getById(id, conn);
    let cancelled = 0;
    if (reEdited) {
      const [r] = await conn.query(
        "UPDATE quotation_master SET status = 'CANCELLED', approval_remarks = 'Indent re-edited', is_best_vendor = 0 WHERE indent_id = ? AND status IN ('SUBMITTED','APPROVED')", [id]);
      cancelled = r.affectedRows;
      await conn.query("UPDATE quotation_details qd JOIN quotation_master q ON q.id = qd.quotation_id SET qd.is_chosen = 0 WHERE q.indent_id = ? AND q.status = 'CANCELLED'", [id]);
    }
    await conn.query(
      `UPDATE indent_master SET indent_date=?, indent_type=?, department=?, requester_name=?, purpose=?, remarks=?,
         status='PENDING', approved_by=NULL, approved_at=NULL, approval_remarks=NULL,
         re_edit_status=0, re_edit_decided_by=IF(?, re_edit_decided_by, NULL), re_edit_decided_at=IF(?, re_edit_decided_at, NULL) WHERE id=?`,
      [d.indent_date, d.indent_type, d.department, d.requester_name, d.purpose, d.remarks, reEdited ? 1 : 0, reEdited ? 1 : 0, id]);
    await upsertLines(conn, id, d.lines);
    const out = await getById(id, conn);
    await audit({ userId, action: 'UPDATE', table: 'indent_master', recordId: id,
      oldValues: { status: before.status, lines: before.lines.length }, newValues: { status: 'PENDING', lines: d.lines.length, re_edit: reEdited || undefined, quotations_cancelled: cancelled || undefined }, ip }, conn);
    return { ...out, quotations_cancelled: cancelled };
  });
  alerts.indentPending(after, userId, true);
  return after;
}

async function decide(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'indent id');
  const approve = v.toBool(body.approve, 'Approve');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  const out = await withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (ind.status !== 'PENDING') throw new AppError(`Indent ${ind.indent_no} is not waiting for approval`);
    const status = approve ? 'APPROVED' : 'REJECTED';
    await conn.query('UPDATE indent_master SET status = ?, approved_by = ?, approved_at = NOW(), approval_remarks = ? WHERE id = ?', [status, userId, remarks, id]);
    await audit({ userId, action: approve ? 'APPROVE' : 'REJECT', table: 'indent_master', recordId: id, oldValues: { status: ind.status }, newValues: { status, remarks }, ip }, conn);
    return getById(id, conn);
  });
  alerts.indentDecided(out, approve, remarks, userId);
  return out;
}

/* ---------- re-edit after approval ---------- */
// The requester (or Super Admin) asks to change an approved indent that has no PO yet.
async function reEditRequest(idRaw, body, user, ip) {
  const id = v.toId(idRaw, 'indent id');
  const remarks = v.reqStr(body.remarks ?? body.reason, 'Reason', 255);
  const out = await withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (!isSuper(user) && ind.requested_by !== user.id) throw new AppError(`Only the person who raised indent ${ind.indent_no} (or Super Admin) can ask for a re-edit`, 403);
    if (!RE_EDITABLE.includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')}. A re-edit can be asked only for an approved indent without PO`);
    if (await livePoCount(conn, id)) throw new AppError(`Indent ${ind.indent_no} already has purchase orders and cannot be re-edited`);
    if (Number(ind.re_edit_status) === RE_EDIT.REQUESTED) throw new AppError('A re-edit is already requested for this indent');
    if (Number(ind.re_edit_status) === RE_EDIT.ALLOWED) throw new AppError('Re-edit is already allowed. Edit the indent now');
    await conn.query(
      `UPDATE indent_master SET re_edit_status = ?, re_edit_remark = ?, re_edit_requested_by = ?, re_edit_requested_at = NOW(),
         re_edit_decided_by = NULL, re_edit_decided_at = NULL WHERE id = ?`, [RE_EDIT.REQUESTED, remarks, user.id, id]);
    await audit({ userId: user.id, action: 'UPDATE', table: 'indent_master', recordId: id, oldValues: { re_edit_status: Number(ind.re_edit_status) }, newValues: { re_edit_status: RE_EDIT.REQUESTED, remarks }, ip }, conn);
    return getById(id, conn);
  });
  alerts.reEditRequested(out, remarks, user.id);
  return out;
}

// An approver allows (the requester may then edit once) or denies the request.
async function reEditDecision(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'indent id');
  const allow = v.toBool(body.allow ?? body.approve, 'Allow');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!allow && !remarks) throw new AppError('Give the reason for denying');
  const out = await withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (Number(ind.re_edit_status) !== RE_EDIT.REQUESTED) throw new AppError(`No re-edit is requested for indent ${ind.indent_no}`);
    if (allow && await livePoCount(conn, id)) throw new AppError(`Indent ${ind.indent_no} already has purchase orders and cannot be re-edited`);
    await conn.query(
      'UPDATE indent_master SET re_edit_status = ?, re_edit_decided_by = ?, re_edit_decided_at = NOW(), re_edit_remark = ? WHERE id = ?',
      [allow ? RE_EDIT.ALLOWED : RE_EDIT.NONE, userId, allow ? ind.re_edit_remark : `Denied: ${remarks}`.slice(0, 255), id]);
    await audit({ userId, action: allow ? 'APPROVE' : 'REJECT', table: 'indent_master', recordId: id, oldValues: { re_edit_status: RE_EDIT.REQUESTED }, newValues: { re_edit_status: allow ? RE_EDIT.ALLOWED : RE_EDIT.NONE, remarks }, ip }, conn);
    return getById(id, conn);
  });
  alerts.reEditDecided(out, allow, remarks, userId);
  return out;
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'indent id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (['CANCELLED', 'CLOSED'].includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is already ${ind.status.toLowerCase()}`);
    const [[po]] = await conn.query('SELECT COUNT(*) AS n FROM purchase_order_master WHERE indent_id = ? AND status IN (?)', [id, [...P.PO_LIVE, 'CLOSED']]);
    if (Number(po.n)) throw new AppError('This indent has purchase orders. Cancel those POs first, or use Close instead');
    await conn.query("UPDATE quotation_master SET status = 'CANCELLED' WHERE indent_id = ? AND status IN ('SUBMITTED','APPROVED')", [id]);
    await conn.query("UPDATE indent_master SET status = 'CANCELLED', remarks = ? WHERE id = ?", [reason, id]);
    await audit({ userId, action: 'CANCEL', table: 'indent_master', recordId: id, oldValues: { status: ind.status }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

// No more ordering against this indent (the rest is not needed). Existing POs are not touched.
async function close(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'indent id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const ind = await lockIndent(conn, id);
    if (![...P.INDENT_OPEN, 'PO_CREATED'].includes(ind.status)) throw new AppError(`Indent ${ind.indent_no} is ${ind.status.toLowerCase().replace(/_/g, ' ')} and cannot be closed`);
    await conn.query("UPDATE quotation_master SET status = 'CANCELLED' WHERE indent_id = ? AND status = 'SUBMITTED'", [id]);
    await conn.query("UPDATE indent_master SET status = 'CLOSED', remarks = ? WHERE id = ?", [reason, id]);
    await audit({ userId, action: 'CLOSE', table: 'indent_master', recordId: id, oldValues: { status: ind.status }, newValues: { status: 'CLOSED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

/* ---------- quotation comparison: one row per indent item, one column per vendor quotation ---------- */
// Only SUBMITTED / APPROVED quotations can win an item; REJECTED ones are shown for reference.
const AWARDABLE = ['SUBMITTED', 'APPROVED'];

async function comparison(idRaw) {
  const id = v.toId(idRaw, 'indent id');
  const ind = await getById(id);
  const [qs] = await pool.query(
    `SELECT q.id, q.quotation_no, q.quotation_date, q.status, q.sub_total, q.gst_total, q.total_amount, q.additional_charges, q.charges_note, q.valid_until,
            q.delivery_period, q.delivery_days, q.payment_terms, q.is_best_vendor, q.revision, q.emailed_at, q.email_status, q.approval_remarks, q.created_by,
            vn.id AS vendor_id, vn.vendor_name, vn.email AS vendor_email,
            (SELECT COUNT(*) FROM purchase_order_master pm WHERE pm.quotation_id = q.id AND pm.status NOT IN ('REJECTED','CANCELLED')) AS po_count
       FROM quotation_master q JOIN vendors vn ON vn.id = q.vendor_id
      WHERE q.indent_id = ? AND q.status <> 'CANCELLED' ORDER BY q.total_amount`, [id]);
  const [qd] = qs.length ? await pool.query(
    `SELECT id, quotation_id, indent_detail_id, quantity, rate, disc_percent, gst_percent, line_amount, disc_amount, gst_amount, line_total, is_chosen
       FROM quotation_details WHERE quotation_id IN (?) ORDER BY id`, [qs.map((q) => q.id)]) : [[]];
  const qById = new Map(qs.map((q) => [q.id, q]));

  const rows = ind.lines.map((l) => {
    const offers = qd.filter((x) => x.indent_detail_id === l.id).map((x) => {
      const q = qById.get(x.quotation_id);
      const quantity = Number(x.quantity);
      return {
        quotation_detail_id: x.id, quotation_id: x.quotation_id, quotation_no: q.quotation_no, quotation_status: q.status,
        vendor_id: q.vendor_id, vendor_name: q.vendor_name, awardable: AWARDABLE.includes(q.status),
        quantity, rate: Number(x.rate), disc_percent: Number(x.disc_percent), gst_percent: Number(x.gst_percent),
        taxable: P.r2(Number(x.line_amount) - Number(x.disc_amount)), gst_amount: Number(x.gst_amount), line_total: Number(x.line_total),
        net_rate: quantity > 0 ? P.r2(Number(x.line_total) / quantity) : null, is_chosen: !!x.is_chosen,
      };
    });
    const live = offers.filter((o) => o.awardable && o.net_rate != null);
    const pool2 = live.length ? live : offers.filter((o) => o.net_rate != null);
    const best = pool2.reduce((m, o) => (m == null || o.net_rate < m ? o.net_rate : m), null);
    const high = pool2.reduce((m, o) => (m == null || o.net_rate > m ? o.net_rate : m), null);
    const bestOffer = live.filter((o) => o.net_rate === best).sort((a, b) => a.line_total - b.line_total)[0] || null;
    const chosen = offers.find((o) => o.is_chosen);
    return {
      indent_detail_id: l.id, item: l.material_description, unit: l.material_units, required_qty: l.required_qty, pending_qty: l.pending_qty,
      best_net_rate: best, highest_net_rate: high, best_quotation_id: bestOffer ? bestOffer.quotation_id : null,
      saving_vs_highest: best != null && high != null ? P.r2((high - best) * l.required_qty) : 0,
      chosen_quotation_id: chosen ? chosen.quotation_id : null,
      offers: offers.map((o) => ({ ...o, is_best: best != null && o.net_rate === best && pool2.includes(o) })),
    };
  });

  const lineCount = ind.lines.length;
  const quotations = qs.map((q) => {
    const mine = qd.filter((x) => x.quotation_id === q.id);
    return {
      ...q, total_amount: Number(q.total_amount), sub_total: Number(q.sub_total), gst_total: Number(q.gst_total), additional_charges: Number(q.additional_charges),
      is_best_vendor: !!q.is_best_vendor, revision: Number(q.revision || 1), po_count: Number(q.po_count), awardable: AWARDABLE.includes(q.status),
      quotation_date: String(q.quotation_date).slice(0, 10), valid_until: q.valid_until ? String(q.valid_until).slice(0, 10) : null,
      items_quoted: mine.length, complete: lineCount > 0 && mine.length >= lineCount,
      best_count: rows.filter((r) => r.offers.some((o) => o.quotation_id === q.id && o.is_best)).length,
      chosen_count: mine.filter((x) => x.is_chosen).length, net_total: Number(q.total_amount), recommended: false,
    };
  });
  // recommended = cheapest complete quotation; when nobody quoted every item: most best prices, then cheapest
  const cands = quotations.filter((q) => q.awardable);
  const complete = cands.filter((q) => q.complete).sort((a, b) => a.net_total - b.net_total);
  const rec = complete[0] || [...cands].sort((a, b) => (b.best_count - a.best_count) || (a.net_total - b.net_total))[0];
  if (rec) rec.recommended = true;

  // best split: every item from its cheapest vendor, each vendor's other charges counted once
  const used = new Set();
  let split = 0;
  rows.forEach((r) => {
    const o = r.offers.find((x) => x.quotation_id === r.best_quotation_id);
    if (o) { split += o.line_total; used.add(o.quotation_id); }
  });
  used.forEach((qid) => { split += Number(qById.get(qid).additional_charges) || 0; });
  const splitTotal = P.r2(split);
  return {
    indent: { id: ind.id, indent_no: ind.indent_no, status: ind.status, line_count: lineCount, can_award: P.INDENT_OPEN.includes(ind.status) },
    quotations, rows,
    split_total: splitTotal, split_vendors: used.size,
    split_saving: complete[0] ? P.r2(complete[0].net_total - splitTotal) : null,
    recommended_quotation_id: rec ? rec.id : null,
  };
}

module.exports = {
  list, getById, create, createIn, update, decide, cancel, close, comparison, refreshStatus, orderedByLine, lockIndent,
  reEditRequest, reEditDecision, AWARDABLE, RE_EDIT,
};
