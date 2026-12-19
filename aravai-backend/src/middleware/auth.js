const jwt = require('jsonwebtoken');
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const { allowedAny } = require('../utils/access');

// 1) Verify JWT and load the user (custom_access is needed to decide per-person rights)
async function authenticate(req, res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new AppError('Authentication required', 401);
    let payload;
    try { payload = jwt.verify(token, process.env.JWT_SECRET); }
    catch { throw new AppError('Invalid or expired token', 401); }
    const [rows] = await pool.query(
      'SELECT u.id, u.full_name, u.username, u.role_id, u.custom_access, r.role_name FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ? AND u.is_active = TRUE', [payload.id]);
    if (!rows.length) throw new AppError('User inactive or not found', 401);
    req.user = rows[0];
    next();
  } catch (e) { next(e); }
}

// 2) Module permission check: authorize('indent', 'create')
//    Decision order (utils/access.js): Super Admin > own access (user_permissions) > Admin (ADMIN_ACCESS) > role_permissions
const ACTIONS = ['view', 'create', 'edit', 'delete', 'approve', 'reject'];
const DENIED = 'You do not have permission for this action';

function authorize(module, action = 'view') {
  return authorizeAny([module], action);
}
// authorizeAny(['indent','quotation'], 'view') -> passes if ANY of the modules allows the action
function authorizeAny(modules, action = 'view') {
  if (!ACTIONS.includes(action)) throw new Error(`Bad action ${action}`);
  const list = Array.isArray(modules) ? modules : [modules];
  return async (req, res, next) => {
    try {
      if (!(await allowedAny(req.user, list, action))) throw new AppError(DENIED, 403);
      next();
    } catch (e) { next(e); }
  };
}

module.exports = { authenticate, authorize, authorizeAny };