// Active users who may do `action` on `module`, with the SAME rules as utils/access.js:
//   Super Admin always; Admin (following the role) by ADMIN_ACCESS; other role-followers (custom_access = 0) by role_permissions;
//   people with their own access (custom_access = 1) by user_permissions.
// Used by every alert, so an alert never reaches someone who cannot open the record.
const { pool } = require('../config/db');
const { SUPER, ADMIN, adminAllows } = require('./roles');

const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'reject'];

async function usersWith(module, action = 'view', db = pool) {
  if (!ACTIONS.includes(action)) throw new Error(`Bad action ${action}`);
  const col = `can_${action}`;
  const [rows] = await db.query(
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

module.exports = { usersWith };
