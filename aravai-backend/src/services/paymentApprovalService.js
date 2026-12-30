// Approval 1 -> Approval 2 -> Approval 3 of a payment (money paid to a vendor, or money received from a stall).
//   Each level is its own right (Users & Access > Payment Approvals): vendor_pay_a1 / a2 / a3 and stall_pay_a1 / a2 / a3.
//   The levels go in order. One person can give only one of the three approvals (a Super Admin can give all).
//   The third approval makes the payment final (status POSTED); only final payments count as paid. A rejection at any level ends it.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const { allowed } = require('../utils/access');
const { SUPER } = require('../utils/roles');

const LEVELS = 3;
const KINDS = {
  VENDOR: { table: 'vendor_payments', prefix: 'vendor_pay_a', what: 'Vendor payment', screen: 'PaymentList' },
  STALL: { table: 'stall_payments', prefix: 'stall_pay_a', what: 'Stall payment', screen: 'StallList' },
};
const modulesOf = (kind) => Array.from({ length: LEVELS }, (_, i) => `${KINDS[kind].prefix}${i + 1}`);

// adds approvals: [{ level, action, by, user_id, at, remarks }] and next_level (null when nothing is waiting) to payment rows
async function attach(kind, rows, db = pool) {
  if (!rows.length) return rows;
  const [a] = await db.query(
    `SELECT x.payment_id, x.level, x.action, x.remarks, x.user_id, DATE_FORMAT(x.created_at, '%Y-%m-%d %H:%i') AS at, u.full_name AS \`by\`
       FROM payment_approvals x LEFT JOIN users u ON u.id = x.user_id WHERE x.kind = ? AND x.payment_id IN (?) ORDER BY x.level`, [kind, rows.map((r) => r.id)]);
  return rows.map((r) => {
    const approvals = a.filter((x) => x.payment_id === r.id).map(({ payment_id: _p, ...x }) => x);
    return { ...r, approvals, next_level: r.status === 'PENDING' ? approvals.length + 1 : null };
  });
}

// bell alert, after the transaction; a problem here never fails the save
async function tell(kind, p, { level, final, rejected, actor }) {
  try {
    const { usersWith } = require('../utils/permissionUsers');
    const K = KINDS[kind];
    const ids = final || rejected ? [p.created_by] : await usersWith(`${K.prefix}${level}`, 'approve');
    if (!ids.length) return;
    const amount = `Rs ${Number(p.amount).toFixed(2)}`;
    await require('./notificationService').notify({
      type: 'PAYMENT_APPROVAL', severity: rejected ? 'danger' : final ? 'success' : 'info', phone: false, userIds: ids,
      title: rejected ? `${K.what} rejected` : final ? `${K.what} approved (final)` : `${K.what}: approval ${level} needed`,
      message: `${p.label} · ${amount}${rejected ? ` · rejected by ${actor}: ${rejected}` : final ? ' · all 3 approvals are done.' : ' is waiting for you.'}`,
      screen: K.screen, params: kind === 'STALL' ? { tab: 'payments' } : {}, dedupeKey: `PAYAPPR:${kind}:${p.id}:${rejected ? 'R' : final ? 'F' : level}`,
    });
  } catch (e) { console.error('Payment approval alert:', e.message); }
}

// body { approve, level, remarks }.  level = the one the user saw on the screen: a press on an old screen is refused, not moved to the next level.
// checkFinal(conn, payment) = last check before the money counts (throws when it no longer fits).  afterFinal(conn, payment) = runs once the payment is final.  label(conn, payment) = text for the alert
async function decide(kind, idRaw, body, user, ip, { checkFinal, afterFinal, label, load }) {
  const K = KINDS[kind];
  const id = v.toId(idRaw, 'payment id');
  const approve = v.toBool(body.approve, 'Approve');
  const level = v.intRange(body.level, 'Approval level', 1, LEVELS);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!level) throw new AppError('Approval level is required');
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  if (!(await allowed(user, `${K.prefix}${level}`, 'approve'))) throw new AppError(`You do not have the right for approval ${level}`, 403);
  const out = await withTransaction(async (conn) => {
    const [[p]] = await conn.query(`SELECT * FROM ${K.table} WHERE id = ? FOR UPDATE`, [id]);
    if (!p) throw new AppError('Payment not found', 404);
    if (p.status !== 'PENDING') throw new AppError(`This payment is ${p.status === 'POSTED' ? 'already fully approved' : p.status.toLowerCase()}`, 409);
    const [done] = await conn.query('SELECT level, user_id FROM payment_approvals WHERE kind = ? AND payment_id = ? ORDER BY level', [kind, id]);
    const next = done.length + 1;
    if (level !== next) throw new AppError(level < next ? `Approval ${level} is already given. Refresh the list` : `Approval ${next} must be given first`, 409);
    if (approve && user.role_name !== SUPER && done.some((x) => x.user_id === user.id)) throw new AppError('You already gave one approval of this payment. Another person must give this one', 409);
    const final = approve && level === LEVELS;
    if (final && checkFinal) await checkFinal(conn, p);
    await conn.query('INSERT INTO payment_approvals (kind, payment_id, level, action, remarks, user_id) VALUES (?,?,?,?,?,?)', [kind, id, level, approve ? 'APPROVED' : 'REJECTED', remarks, user.id]);
    const status = !approve ? 'REJECTED' : final ? 'POSTED' : 'PENDING';
    if (status !== 'PENDING') await conn.query(`UPDATE ${K.table} SET status = ? WHERE id = ?`, [status, id]);
    if (final && afterFinal) await afterFinal(conn, p);
    await audit({ userId: user.id, action: approve ? 'APPROVE' : 'REJECT', table: K.table, recordId: id, oldValues: { status: 'PENDING', level: level - 1 }, newValues: { status, level, remarks }, ip }, conn);
    return { p: { ...p, label: await label(conn, p) }, final, status };
  });
  tell(kind, out.p, { level: level + 1, final: out.final, rejected: approve ? null : remarks, actor: user.full_name });
  return load(id);
}

module.exports = { LEVELS, modulesOf, attach, decide, tell };
