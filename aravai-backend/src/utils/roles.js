// Role names. Super Admin always passes. Admin has every module and every action by default.
const SUPER = 'Super Admin';
const ADMIN = 'Admin';
const FULL_ACCESS = [SUPER, ADMIN]; // used by login/profile ('ALL') and account management

// Modules an Admin does NOT get automatically. Everything else (every catalogue module and every other module a route checks,
// with every action) is allowed. 'users' stays closed until account management enforces "only Super Admin creates / manages Admin accounts".
const ADMIN_DENIED = new Set(['users']);

const adminAllows = (module /* , action */) => !ADMIN_DENIED.has(module);

// Super Admin: always true. Admin: everything except ADMIN_DENIED. Other roles: null -> role_permissions / user_permissions.
const roleDecision = (roleName, module, action) => {
  if (roleName === SUPER) return true;
  if (roleName === ADMIN) return adminAllows(module, action);
  return null;
};

module.exports = { SUPER, ADMIN, FULL_ACCESS, ADMIN_DENIED, adminAllows, roleDecision };