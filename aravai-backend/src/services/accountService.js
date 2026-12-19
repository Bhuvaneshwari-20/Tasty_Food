// Account management.
//   Super Admin -> creates and manages ADMIN accounts only (name, password, active / deactivated). Nothing else.
//   Admin       -> manages all staff: accounts, roles, per-person rights and approvals (Users & Access hub).
// What a person may do is decided in utils/access.js; this file manages accounts, roles and per-person rights.
const bcrypt = require('bcryptjs');
const { pool, withTransaction } = require('../config/db');
const AppError = require('../utils/AppError');
const { audit } = require('../utils/audit');
const { SUPER, ADMIN } = require('../utils/roles');
const { userMatrix, roleMatrix } = require('../utils/access');
const { GROUPS, APPROVALS, ACTIONS, ACTION_LABEL, MODULES, BY_MODULE, clean } = require('../utils/accessCatalog');

const BUILT_IN = ['Admin', 'User', 'Production Incharge', 'Store Incharge', 'Sales Department'];
const COLS = 'u.id, u.full_name, u.username, u.mobile, u.email, u.is_active, u.role_id, u.custom_access, u.last_login_at, r.role_name';

const summarize = (mx) => {
  const groups = GROUPS.map((g) => ({ key: g.key, title: g.title, of: g.modules.length,
    screens: g.modules.filter((m) => mx[m.module] && mx[m.module].view).length })).filter((g) => g.screens > 0);
  return { groups, screens: groups.reduce((a, g) => a + g.screens, 0),
    approvals: APPROVALS.filter((a) => mx[a.module] && mx[a.module].approve).map((a) => a.label),
    rejects: APPROVALS.filter((a) => mx[a.module] && mx[a.module].reject).map((a) => a.label) };
};

function scope(actor) {
  if (actor.role_name === SUPER) return { where: 'r.role_name = ?', args: [ADMIN] };
  if (actor.role_name === ADMIN) return { where: 'r.role_name NOT IN (?, ?)', args: [SUPER, ADMIN] };
  throw new AppError('You cannot manage accounts', 403);
}
const adminOnly = (actor) => { if (actor.role_name !== ADMIN) throw new AppError('Only Admin can do this', 403); };

async function list(actor) {
  const sc = scope(actor);
  const [rows] = await pool.query(`SELECT ${COLS} FROM users u JOIN roles r ON r.id = u.role_id WHERE ${sc.where} ORDER BY u.id`, sc.args);
  const out = [];
  for (const r of rows) {
    const o = { ...r, is_active: !!r.is_active, custom_access: Number(r.custom_access) === 1 ? 1 : 0 };
    if (actor.role_name === ADMIN) o.access = summarize(await userMatrix(r));
    out.push(o);
  }
  return out;
}

async function summary(actor) {
  const rows = await list(actor);
  const active = rows.filter((r) => r.is_active).length;
  return { total: rows.length, active, inactive: rows.length - active };
}

async function staffRoles() {
  const [rows] = await pool.query('SELECT id, role_name FROM roles WHERE role_name NOT IN (?, ?) ORDER BY role_name', [SUPER, ADMIN]);
  return rows;
}

// Admin: every staff role with user count and rights summary. Super Admin: only the Admin role (all it can give an account).
async function roles(actor) {
  if (actor.role_name === SUPER) {
    const [rows] = await pool.query('SELECT id, role_name FROM roles WHERE role_name = ?', [ADMIN]);
    return rows;
  }
  adminOnly(actor);
  const [rows] = await pool.query(
    `SELECT r.id, r.role_name, r.description, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users FROM roles r WHERE r.role_name NOT IN (?, ?) ORDER BY r.id`, [SUPER, ADMIN]);
  const out = [];
  for (const r of rows) {
    out.push({ ...r, users: Number(r.users), fixed: false, access: summarize(await roleMatrix(r)) });
  }
  return out;
}

// Super Admin: every account it creates is an Admin (whatever role_id is sent). Admin: any staff role, never Admin / Super Admin.
async function roleFor(actor, roleIdRaw) {
  if (actor.role_name === SUPER) {
    const [[r]] = await pool.query('SELECT id FROM roles WHERE role_name = ?', [ADMIN]);
    if (!r) throw new AppError('Admin role not found', 404);
    return r.id;
  }
  if (!Number(roleIdRaw)) throw new AppError('Select a valid staff role');
  const [[r]] = await pool.query('SELECT id, role_name FROM roles WHERE id = ?', [Number(roleIdRaw)]);
  if (!r || [SUPER, ADMIN].includes(r.role_name)) throw new AppError('Select a valid staff role');
  return r.id;
}

async function mine(actor, id) {
  const sc = scope(actor);
  const [[u]] = await pool.query(`SELECT ${COLS} FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND ${sc.where}`, [id, ...sc.args]);
  if (!u) throw new AppError('Account not found', 404);
  return { ...u, is_active: !!u.is_active, custom_access: Number(u.custom_access) === 1 ? 1 : 0 };
}


// GET /accounts/:id  ->  the account + the rights it works with now (its own rows when custom_access = 1, else its role's rights)
async function getOne(actor, idRaw) {
  const u = await mine(actor, Number(idRaw));
  const permissions = actor.role_name === ADMIN ? await userMatrix(u) : {};
  return { ...u, permissions };
}

async function create(actor, body, ip) {
  const { full_name, username, password, mobile, email } = body || {};
  if (!String(full_name || '').trim() || !String(username || '').trim() || !password) throw new AppError('Name, username and password are required');
  if (String(password).length < 6) throw new AppError('Password must be at least 6 characters');
  const roleId = await roleFor(actor, body.role_id);
  const [dup] = await pool.query('SELECT id FROM users WHERE username = ? LIMIT 1', [String(username).trim()]);
  if (dup.length) throw new AppError('Username already exists', 409);
  const [r] = await pool.query('INSERT INTO users (full_name, username, password_hash, role_id, mobile, email) VALUES (?,?,?,?,?,?)',
    [String(full_name).trim(), String(username).trim(), await bcrypt.hash(String(password), 10), roleId, mobile || null, email || null]);
  await audit({ userId: actor.id, action: 'CREATE', table: 'users', recordId: r.insertId, newValues: { username, role_id: roleId }, ip });
  return mine(actor, r.insertId);
}

async function update(actor, idRaw, body, ip) {
  const id = Number(idRaw);
  const u = await mine(actor, id);
  const b = body || {};
  const sets = []; const args = [];
  if (b.full_name !== undefined) { if (!String(b.full_name).trim()) throw new AppError('Name is required'); sets.push('full_name = ?'); args.push(String(b.full_name).trim()); }
  if (b.mobile !== undefined) { sets.push('mobile = ?'); args.push(b.mobile || null); }
  if (b.email !== undefined) { sets.push('email = ?'); args.push(b.email || null); }
  if (b.role_id !== undefined && actor.role_name === ADMIN) { sets.push('role_id = ?'); args.push(await roleFor(actor, b.role_id)); }   // an Admin account stays an Admin account
  if (b.password) {
    if (String(b.password).length < 6) throw new AppError('Password must be at least 6 characters');
    sets.push('password_hash = ?'); args.push(await bcrypt.hash(String(b.password), 10));
  }
  // only Admin changes what a person may do; for Super Admin (who only manages Admin accounts) access is simply ignored
  const acc = actor.role_name === ADMIN && b.access && typeof b.access === 'object' ? b.access : null;
  if (!sets.length && !acc) throw new AppError('Nothing to change');
  await withTransaction(async (conn) => {
    if (sets.length) await conn.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...args, id]);
    if (acc && acc.mode === 'CUSTOM') {
      await writeUserMatrix(conn, id, clean(acc.permissions), actor.id);      // own access (also sets custom_access = 1)
    } else if (acc && acc.mode === 'ROLE') {
      await conn.query('DELETE FROM user_permissions WHERE user_id = ?', [id]);
      await conn.query('UPDATE users SET custom_access = 0 WHERE id = ?', [id]); // follows the role again
    }
    await audit({ userId: actor.id, action: 'UPDATE', table: 'users', recordId: id, oldValues: { full_name: u.full_name },
      newValues: { changed: Object.keys(b).filter((k) => k !== 'password' && k !== 'access'), access_mode: acc ? acc.mode : undefined }, ip }, conn);
  });
  return mine(actor, id);
}

async function setActive(actor, idRaw, isActive, ip) {
  const id = Number(idRaw);
  const u = await mine(actor, id);
  const on = isActive === true || isActive === 1 || isActive === '1' || isActive === 'true';
  if (id === actor.id && !on) throw new AppError('You cannot deactivate your own account');
  await pool.query('UPDATE users SET is_active = ? WHERE id = ?', [on ? 1 : 0, id]);
  await audit({ userId: actor.id, action: 'STATUS_CHANGE', table: 'users', recordId: id, oldValues: { is_active: u.is_active }, newValues: { is_active: on }, ip });
  return mine(actor, id);
}


// DELETE /accounts/:id  (Super Admin: Admin accounts. Admin: staff accounts). A person who already has entries in the app cannot be deleted: deactivate instead.
async function remove(actor, idRaw, ip) {
  const id = Number(idRaw);
  const u = await mine(actor, id);
  if (id === actor.id) throw new AppError('You cannot delete your own account');
  try {
    await pool.query('DELETE FROM users WHERE id = ?', [id]);   // user_permissions rows go with it (ON DELETE CASCADE)
  } catch (e) {
    if (e && (e.errno === 1451 || e.errno === 1217 || e.code === 'ER_ROW_IS_REFERENCED_2' || e.code === 'ER_ROW_IS_REFERENCED')) {
      throw new AppError(`${u.full_name} already has entries in the app and cannot be deleted. Deactivate the account instead`, 409);
    }
    throw e;
  }
  await audit({ userId: actor.id, action: 'DELETE', table: 'users', recordId: id, oldValues: { username: u.username, full_name: u.full_name }, ip });
  return { id };
}

/* ---------- Own access: a person's rights in user_permissions ---------- */
async function writeUserMatrix(conn, userId, mx, actorId) {
  await conn.query('DELETE FROM user_permissions WHERE user_id = ?', [userId]);
  for (const [module, row] of Object.entries(mx)) {
    await conn.query(
      'INSERT INTO user_permissions (user_id, module, can_view, can_create, can_edit, can_delete, can_approve, can_reject, updated_by) VALUES (?,?,?,?,?,?,?,?,?)',
      [userId, module, row.view ? 1 : 0, row.create ? 1 : 0, row.edit ? 1 : 0, row.delete ? 1 : 0, row.approve ? 1 : 0, row.reject ? 1 : 0, actorId]);
  }
  await conn.query('UPDATE users SET custom_access = 1 WHERE id = ?', [userId]);
}

// PATCH /accounts/:id/permission { module, action, value }: one switch. A person who follows a role is moved to Own access first (same rights).
async function setPermission(actor, idRaw, body, ip) {
  adminOnly(actor);
  const id = Number(idRaw);
  const u = await mine(actor, id);
  const m = BY_MODULE[body && body.module];
  const action = body && body.action;
  if (!m) throw new AppError('Unknown module');
  if (!ACTIONS.includes(action) || !m.actions.includes(action)) throw new AppError('This right does not exist for that module');
  const on = body.value === true || body.value === 1 || body.value === '1' || body.value === 'true';
  return withTransaction(async (conn) => {
    const mx = JSON.parse(JSON.stringify(await userMatrix(u, conn)));
    mx[m.module] = { ...(mx[m.module] || {}), [action]: on };
    await writeUserMatrix(conn, id, clean(mx), actor.id);
    await audit({ userId: actor.id, action: 'UPDATE', table: 'user_permissions', recordId: id, newValues: { module: m.module, action, value: on }, ip }, conn);
    return { id, custom_access: 1 };
  });
}

// GET /accounts/approvals: every approval point with the people who hold it (Super Admin can always approve)
async function approvals(actor) {
  adminOnly(actor);
  const [users] = await pool.query(`SELECT ${COLS} FROM users u JOIN roles r ON r.id = u.role_id WHERE u.is_active = 1 AND r.role_name NOT IN (?, ?) ORDER BY u.full_name`, [SUPER, ADMIN]);
  const mxs = new Map();
  for (const u of users) mxs.set(u.id, await userMatrix(u));
  return {
    people: users.map((u) => ({ id: u.id, full_name: u.full_name, role_name: u.role_name })),
    points: APPROVALS.map((a) => ({ ...a, approvers: users.filter((u) => (mxs.get(u.id)[a.module] || {}).approve).map((u) => u.id),
      rejecters: users.filter((u) => (mxs.get(u.id)[a.module] || {}).reject).map((u) => u.id) })),
  };
}

/* ---------- Roles (Admin) ---------- */
// GET /accounts/catalog: the screens and rights that can be given + every role with its rights matrix (RoleEditScreen / AccessEditor)
async function catalog(actor) {
  adminOnly(actor);
  const [rows] = await pool.query(
    `SELECT r.id, r.role_name, r.description, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users FROM roles r WHERE r.role_name NOT IN (?, ?) ORDER BY r.id`, [SUPER, ADMIN]);
  const rolesOut = [];
  for (const r of rows) {
    rolesOut.push({ ...r, users: Number(r.users), fixed: [SUPER, ADMIN].includes(r.role_name), permissions: await roleMatrix(r) });
  }
  return { groups: GROUPS, modules: MODULES, actions: ACTIONS, action_labels: ACTION_LABEL, approvals: APPROVALS, roles: rolesOut };
}

async function writeRoleMatrix(conn, roleId, mx) {
  await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [roleId]);
  for (const [module, row] of Object.entries(mx)) {
    await conn.query('INSERT INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve, can_reject) VALUES (?,?,?,?,?,?,?,?)',
      [roleId, module, row.view ? 1 : 0, row.create ? 1 : 0, row.edit ? 1 : 0, row.delete ? 1 : 0, row.approve ? 1 : 0, row.reject ? 1 : 0]);
  }
}

async function createRole(actor, body, ip) {
  adminOnly(actor);
  const name = String((body && body.role_name) || '').trim();
  if (!name) throw new AppError('Role name is required');
  if ([SUPER, ADMIN].includes(name)) throw new AppError('This role name is reserved');
  return withTransaction(async (conn) => {
    const [dup] = await conn.query('SELECT id FROM roles WHERE role_name = ?', [name]);
    if (dup.length) throw new AppError('A role with this name already exists', 409);
    const [r] = await conn.query('INSERT INTO roles (role_name, description) VALUES (?, ?)', [name, String(body.description || '').trim() || null]);
    await writeRoleMatrix(conn, r.insertId, clean(body.permissions));
    await audit({ userId: actor.id, action: 'CREATE', table: 'roles', recordId: r.insertId, newValues: { role_name: name }, ip }, conn);
    return { id: r.insertId };
  });
}

async function updateRole(actor, idRaw, body, ip) {
  adminOnly(actor);
  const id = Number(idRaw);
  return withTransaction(async (conn) => {
    const [[r]] = await conn.query('SELECT id, role_name FROM roles WHERE id = ? FOR UPDATE', [id]);
    if (!r) throw new AppError('Role not found', 404);
    if ([SUPER, ADMIN].includes(r.role_name)) throw new AppError('The rights of this role are fixed in the app');
    const name = BUILT_IN.includes(r.role_name) ? r.role_name : String((body && body.role_name) || '').trim();
    if (!name) throw new AppError('Role name is required');
    if ([SUPER, ADMIN].includes(name)) throw new AppError('This role name is reserved');
    const [dup] = await conn.query('SELECT id FROM roles WHERE role_name = ? AND id <> ?', [name, id]);
    if (dup.length) throw new AppError('A role with this name already exists', 409);
    await conn.query('UPDATE roles SET role_name = ?, description = ? WHERE id = ?', [name, String(body.description || '').trim() || null, id]);
    await writeRoleMatrix(conn, id, clean(body.permissions)); // people with Own access are not touched
    await audit({ userId: actor.id, action: 'UPDATE', table: 'roles', recordId: id, newValues: { role_name: name }, ip }, conn);
    return { id };
  });
}

async function deleteRole(actor, idRaw, ip) {
  adminOnly(actor);
  const id = Number(idRaw);
  return withTransaction(async (conn) => {
    const [[r]] = await conn.query('SELECT id, role_name FROM roles WHERE id = ? FOR UPDATE', [id]);
    if (!r) throw new AppError('Role not found', 404);
    if ([SUPER, ADMIN].includes(r.role_name) || BUILT_IN.includes(r.role_name)) throw new AppError('This role is used by the app and cannot be deleted');
    const [[n]] = await conn.query('SELECT COUNT(*) AS n FROM users WHERE role_id = ?', [id]);
    if (Number(n.n)) throw new AppError('Accounts still have this role. Move them to another role first');
    await conn.query('DELETE FROM role_permissions WHERE role_id = ?', [id]);
    await conn.query('DELETE FROM roles WHERE id = ?', [id]);
    await audit({ userId: actor.id, action: 'DELETE', table: 'roles', recordId: id, oldValues: { role_name: r.role_name }, ip }, conn);
    return { id };
  });
}

module.exports = { list, summary, getOne, remove, staffRoles, roles, create, update, setActive, setPermission, approvals, catalog, createRole, updateRole, deleteRole };