// The one place that decides what a logged-in person may do.
//   Super Admin              -> everything
//   custom_access = 1        -> their own rows in user_permissions (set by Super Admin > Users > Access)
//   Admin (follows role)     -> ADMIN_ACCESS in utils/roles.js
//   anyone else (follows role) -> role_permissions of their role
const { pool } = require('../config/db');
const { SUPER, ADMIN, adminAllows, roleDecision } = require('./roles');
const { ACTIONS, MODULES } = require('./accessCatalog');

const check = (action) => { if (!ACTIONS.includes(action)) throw new Error(`Bad action ${action}`); };

// true when the user has `action` on at least one of `modules`
async function allowedAny(user, modules, action = 'view') {
  check(action);
  if (!user) return false;
  if (user.role_name === SUPER) return true;
    if (user.role_name === ADMIN) return modules.some((m) => adminAllows(m, action));   // before custom_access: an Admin is never limited by per-person rows
  if (Number(user.custom_access) === 1) {
    const [r] = await pool.query(`SELECT 1 FROM user_permissions WHERE user_id = ? AND module IN (?) AND can_${action} = 1 LIMIT 1`, [user.id, modules]);
    return r.length > 0;
  }
  const ds = modules.map((m) => roleDecision(user.role_name, m, action));
  if (ds.includes(true)) return true;
  const open = modules.filter((m, i) => ds[i] === null);
  if (!open.length) return false;
  const [r] = await pool.query(`SELECT 1 FROM role_permissions WHERE role_id = ? AND module IN (?) AND can_${action} = 1 LIMIT 1`, [user.role_id, open]);
  return r.length > 0;
}
const allowed = (user, module, action = 'view') => allowedAny(user, [module], action);

const ROW_COLS = 'module, can_view, can_create, can_edit, can_delete, can_approve, can_reject';

// What the app gets at login (/auth/me): 'ALL' or permission rows
async function permissionRows(user) {
  if (user.role_name === SUPER || user.role_name === ADMIN) return 'ALL';
  if (Number(user.custom_access) === 1) return (await pool.query(`SELECT ${ROW_COLS} FROM user_permissions WHERE user_id = ?`, [user.id]))[0];
 
  return (await pool.query(`SELECT ${ROW_COLS} FROM role_permissions WHERE role_id = ?`, [user.role_id]))[0];
}

/* ---------- matrices for the Users / Roles screens: {module: {view, create, edit, delete, approve}} ---------- */
const fromRows = (rows) => {
  const out = {};
  for (const r of rows) {
    const row = {};
    for (const a of ACTIONS) if (Number(r[`can_${a}`])) row[a] = true;
    if (Object.keys(row).length) out[r.module] = row;
  }
  return out;
};
const adminMatrix = () => {
  const out = {};
  for (const m of MODULES) {
    if (!adminAllows(m.module, 'view')) continue;
    out[m.module] = Object.fromEntries(m.actions.map((a) => [a, true]));
  }
  return out;
};
const allMatrix = () => Object.fromEntries(MODULES.map((m) => [m.module, Object.fromEntries(m.actions.map((a) => [a, true]))]));
// keep only modules / actions of the catalogue
const trim = (mx) => {
  const out = {};
  for (const m of MODULES) {
    const p = mx[m.module];
    if (!p) continue;
    const row = {};
    for (const a of m.actions) if (p[a]) row[a] = true;
    if (Object.keys(row).length) out[m.module] = row;
  }
  return out;
};

async function roleMatrix(role) {
  if (role.role_name === SUPER) return allMatrix();
  if (role.role_name === ADMIN) return adminMatrix();
  return trim(fromRows((await pool.query(`SELECT ${ROW_COLS} FROM role_permissions WHERE role_id = ?`, [role.id]))[0]));
}

// user needs id, role_id, role_name, custom_access
async function userMatrix(user, db = pool) {
  if (user.role_name === SUPER) return allMatrix();
  if (user.role_name === ADMIN) return adminMatrix();
  if (Number(user.custom_access) === 1) return trim(fromRows((await db.query(`SELECT ${ROW_COLS} FROM user_permissions WHERE user_id = ?`, [user.id]))[0]));
  return roleMatrix({ id: user.role_id, role_name: user.role_name });
}

module.exports = { allowed, allowedAny, permissionRows, roleMatrix, userMatrix, fromRows, adminMatrix, trim, ROW_COLS };
