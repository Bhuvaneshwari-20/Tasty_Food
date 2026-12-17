// Bell / push / phone alerts of the Purchase module (Indent -> Quotation -> PO -> GRN).
// Always called AFTER the transaction has committed, and never throws: an alert problem must not fail the save.
const { pool } = require('../config/db');
const { SUPER, ADMIN, adminAllows } = require('../utils/roles');
const notifications = require('./notificationService');

const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve'];

/**
 * Active users who may do `action` on `module` (same rules as utils/access.js and notificationService.recipients):
 *   Super Admin always; Admin (following the role) by ADMIN_ACCESS; other role-followers (custom_access = 0) by role_permissions;
 *   people with their own access (custom_access = 1) by user_permissions.
 */
async function usersWith(module, action = 'view') {
  if (!ACTIONS.includes(action)) throw new Error(`Bad action ${action}`);
  const col = `can_${action}`;
  const [rows] = await pool.query(
    `SELECT u.id FROM users u JOIN roles r ON r.id = u.role_id
       LEFT JOIN role_permissions rp ON rp.role_id = u.role_id AND rp.module = ?
       LEFT JOIN user_permissions up ON up.user_id = u.id AND up.module = ?
      WHERE u.is_active = 1 AND (
            r.role_name = ?
         OR (u.custom_access = 0 AND r.role_name = ? AND ?)
         OR (u.custom_access = 0 AND r.role_name NOT IN (?, ?) AND rp.${col} = 1)
         OR (u.custom_access = 1 AND up.${col} = 1))`,
    [module, module, SUPER, ADMIN, adminAllows(module, action) ? 1 : 0, SUPER, ADMIN]);
  return rows.map((r) => r.id);
}
const approverIds = (module) => usersWith(module, 'approve');

const uniq = (ids, except) => [...new Set(ids.map(Number).filter((n) => Number.isInteger(n) && n > 0 && n !== Number(except)))];

// send one alert to the given users (minus the person who did the action)
async function send(userIds, o, actorId) {
  try {
   const ids = uniq([...(await userIds), actorId]);   // the person who did the action also gets the alert
    if (!ids.length) return { created: 0 };
    return await notifications.notify({ phone: false, ...o, userIds: ids });
  } catch (e) {
    console.error(`Purchase alert ${o && o.type}:`, e.message);
    return { created: 0, error: e.message };
  }
}

const stamp = () => Date.now(); // repeatable events (resubmit, request again) get a new key each time

/* ---------------------------------------------------------------- Indent */
const indentPending = (ind, actorId, again = false) => send(approverIds('indent'), {
  type: 'INDENT_PENDING', severity: 'info',
  title: again ? 'Indent sent again for approval' : 'Indent waiting for approval',
  message: `${ind.indent_no} (${ind.department}) ${again ? 'was edited and ' : ''}needs approval: ${String(ind.items_text || '').slice(0, 160)}`,
  screen: 'IndentDetail', params: { id: ind.id }, dedupeKey: `INDENT_PENDING:${ind.id}:${stamp()}`,
}, actorId);

const indentDecided = (ind, approve, remarks, actorId) => send([ind.requested_by], {
  type: approve ? 'INDENT_APPROVED' : 'INDENT_REJECTED', severity: approve ? 'success' : 'danger',
  title: approve ? 'Indent approved' : 'Indent rejected',
  message: `${ind.indent_no} was ${approve ? 'approved' : 'rejected'}${ind.approved_by_name ? ` by ${ind.approved_by_name}` : ''}${remarks ? `: ${remarks}` : '.'}`,
  screen: 'IndentDetail', params: { id: ind.id }, dedupeKey: `INDENT_${approve ? 'APPROVED' : 'REJECTED'}:${ind.id}:${stamp()}`,
}, actorId);

const reEditRequested = (ind, remarks, actorId) => send(approverIds('indent'), {
  type: 'INDENT_REEDIT_REQUEST', severity: 'warning', title: 'Indent re-edit requested',
  message: `${ind.indent_no} (${ind.department}): ${remarks}`,
  screen: 'IndentDetail', params: { id: ind.id }, dedupeKey: `INDENT_REEDIT:${ind.id}:${stamp()}`,
}, actorId);

const reEditDecided = (ind, allow, remarks, actorId) => send([ind.re_edit_requested_by || ind.requested_by], {
  type: allow ? 'INDENT_REEDIT_ALLOWED' : 'INDENT_REEDIT_DENIED', severity: allow ? 'success' : 'warning',
  title: allow ? 'Indent re-edit allowed' : 'Indent re-edit denied',
  message: `${ind.indent_no}: ${allow ? 'you can edit the indent now. Saving sends it for approval again' : 'the indent cannot be edited'}${remarks ? ` (${remarks})` : ''}.`,
  screen: 'IndentDetail', params: { id: ind.id }, dedupeKey: `INDENT_REEDIT_${allow ? 'ALLOWED' : 'DENIED'}:${ind.id}:${stamp()}`,
}, actorId);

/* ------------------------------------------------------------- Quotation */
const quotationPending = (q, actorId, again = false) => send(approverIds('quotation'), {
  type: 'QUOTATION_PENDING', severity: 'info',
  title: again ? 'Quotation sent again' : 'Quotation waiting for approval',
  message: `${q.quotation_no} from ${q.vendor_name} for indent ${q.indent_no}${again ? ` (revision ${q.revision})` : ''}: total ${Number(q.total_amount).toFixed(2)}`,
  screen: 'IndentDetail', params: { id: q.indent_id }, dedupeKey: `QUOTATION_PENDING:${q.id}:r${q.revision || 1}`,
}, actorId);

const quotationApproved = async (q, actorId, email) => send(
  Promise.all([usersWith('purchase_order', 'create'), [q.created_by]]).then((x) => x.flat()), {
    type: 'QUOTATION_APPROVED', severity: 'success', title: 'Quotation approved',
    message: `${q.quotation_no} (${q.vendor_name}, indent ${q.indent_no}) is approved. A PO can be made now.${email ? ` Vendor e-mail: ${email.message}` : ''}`,
    screen: 'IndentDetail', params: { id: q.indent_id }, dedupeKey: `QUOTATION_APPROVED:${q.id}:${stamp()}`,
  }, actorId);

const quotationRejected = (q, remarks, actorId) => send([q.created_by], {
  type: 'QUOTATION_REJECTED', severity: 'danger', title: 'Quotation rejected',
  message: `${q.quotation_no} (${q.vendor_name}, indent ${q.indent_no}) was rejected${remarks ? `: ${remarks}` : '.'} It can be edited and sent again.`,
  screen: 'QuotationList', params: {}, dedupeKey: `QUOTATION_REJECTED:${q.id}:r${q.revision || 1}`,
}, actorId);

/* -------------------------------------------------------- Purchase order */
const poPending = (p, actorId) => send(approverIds('purchase_order'), {
  type: 'PO_PENDING', severity: 'info', title: 'PO waiting for approval',
  message: `${p.po_number} to ${p.vendor_name} (indent ${p.indent_no}): ${Number(p.total_amount).toFixed(2)}`,
  screen: 'PurchaseOrderDetail', params: { id: p.id }, dedupeKey: `PO_PENDING:${p.id}:${stamp()}`, phone: true,
}, actorId);

const poDecided = (p, approve, remarks, actorId) => send(
  approve ? Promise.all([usersWith('grn', 'create'), [p.created_by]]).then((x) => x.flat()) : [p.created_by], {
    type: approve ? 'PO_APPROVED' : 'PO_REJECTED', severity: approve ? 'success' : 'danger',
    title: approve ? 'PO approved' : 'PO rejected',
    message: `${p.po_number} to ${p.vendor_name} was ${approve ? 'approved. Goods can be received against it' : 'rejected'}${remarks ? ` (${remarks})` : ''}.`,
    screen: 'PurchaseOrderDetail', params: { id: p.id }, dedupeKey: `PO_${approve ? 'APPROVED' : 'REJECTED'}:${p.id}:${stamp()}`,
  }, actorId);

/* ------------------------------------------------------------------- GRN */
const grnPosted = (g, poCreatedBy, actorId) => send(
  Promise.all([usersWith('vendor_payment', 'create'), [poCreatedBy]]).then((x) => x.flat()), {
    type: 'GRN_POSTED', severity: 'success', title: 'Goods received',
    message: `${g.grn_no} against ${g.po_number} (${g.vendor_name}): value ${Number(g.grn_value).toFixed(2)}${g.po_status ? `, PO now ${String(g.po_status).toLowerCase().replace(/_/g, ' ')}` : ''}.`,
    screen: 'PurchaseOrderDetail', params: { id: g.po_id }, dedupeKey: `GRN_POSTED:${g.id}`,
  }, actorId);

const poEmailed = (p, r, actorId) => send([p.created_by], {
  type: r.sent ? 'PO_EMAILED' : 'PO_EMAIL_FAILED',
  severity: r.sent ? 'success' : 'danger',
  title: r.sent ? 'PO e-mail sent' : 'PO e-mail not sent',
  message: `${p.po_number} to ${p.vendor_name}: ${r.message}`,
  screen: 'PurchaseOrderDetail', params: { id: p.id }, dedupeKey: `PO_EMAIL:${p.id}:${stamp()}`,
}, actorId);

module.exports = {
  usersWith, approverIds,
  indentPending, indentDecided, reEditRequested, reEditDecided,
  quotationPending, quotationApproved, quotationRejected,
  poPending, poDecided, poEmailed, grnPosted,
};
