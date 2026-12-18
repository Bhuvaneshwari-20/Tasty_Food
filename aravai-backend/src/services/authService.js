const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');

const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const { audit } = require('../utils/audit');
const { permissionRows } = require('../utils/access');

const crypto = require('crypto');

const isBcrypt = (h) => /^\$2[aby]\$/.test(String(h || ''));

// Check password. bcrypt hashes are compared with bcrypt. An old plain-text password still works ONCE more:
// it is compared in constant time and the caller replaces it with a bcrypt hash straight away (see login / changePassword).
async function verifyPassword(inputPassword, storedPassword) {
  if (!storedPassword || !inputPassword) return { ok: false, legacy: false };
  if (isBcrypt(storedPassword)) return { ok: await bcrypt.compare(String(inputPassword), storedPassword), legacy: false };
  const a = Buffer.from(String(inputPassword));
  const b = Buffer.from(String(storedPassword));
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { ok, legacy: ok };
}

// Login lock: LOGIN_MAX_FAILS wrong passwords (default 5) for one username from one address locks it for LOGIN_LOCK_MINUTES (default 15).
const MAX_FAILS = Number(process.env.LOGIN_MAX_FAILS) || 5;
const LOCK_MS = (Number(process.env.LOGIN_LOCK_MINUTES) || 15) * 60 * 1000;
const fails = new Map(); // key -> { n, until }
const failKey = (username, ip) => `${String(username).toLowerCase()}|${ip || ''}`;
function assertNotLocked(key) {
  const f = fails.get(key);
  if (!f) return;
  if (f.until && f.until > Date.now()) {
    const min = Math.ceil((f.until - Date.now()) / 60000);
    throw new AppError(`Too many wrong passwords. Try again after ${min} minute${min > 1 ? 's' : ''}`, 429);
  }
  if (f.until && f.until <= Date.now()) fails.delete(key);
}
function noteFail(key) {
  const f = fails.get(key) || { n: 0, until: 0 };
  f.n += 1;
  if (f.n >= MAX_FAILS) { f.until = Date.now() + LOCK_MS; f.n = 0; }
  fails.set(key, f);
  if (fails.size > 5000) for (const [k, v] of fails) if (!v.until || v.until < Date.now()) fails.delete(k); // keep the map small
}

// LOGIN
async function login(username, password, ip) {
  if (!username || !password) {
    throw new AppError('Username and password required', 400);
  }
  if (!process.env.JWT_SECRET) {
    throw new AppError('JWT_SECRET is not configured', 500);
  }
  const key = failKey(username, ip);
  assertNotLocked(key);

  const [rows] = await pool.query(
    `SELECT *
     FROM users
     WHERE username = ?
     LIMIT 1`,
    [username]
  );

  const u = rows[0];
  const check = u ? await verifyPassword(password, u.password_hash) : { ok: false };

  if (!u || !check.ok) {
    noteFail(key);
    throw new AppError('Invalid username or password', 401);
  }
  fails.delete(key);

  if (!u.is_active) {
    throw new AppError(
      'This account is deactivated. Contact your admin.',
      403
    );
  }

  // old plain-text password: replaced by a bcrypt hash now, so it is never kept in plain text again
  if (check.legacy) {
    await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [await bcrypt.hash(String(password), 10), u.id]);
  }

  await pool.query(
    'UPDATE users SET last_login_at = NOW() WHERE id = ?',
    [u.id]
  );

  await audit({
    userId: u.id,
    action: 'LOGIN',
    table: 'users',
    recordId: u.id,
    ip
  });

  const token = jwt.sign(
    { id: u.id },
    process.env.JWT_SECRET,
    {
      expiresIn: process.env.JWT_EXPIRES_IN || '12h'
    }
  );

  return {
    token,
    user: await profile(u.id),
    // the app asks the user to set a proper password when this is true
    weak_password: String(password).length < 6,
  };
}

// USER PROFILE AND PERMISSIONS
async function profile(userId) {
  const [[u]] = await pool.query(
    `SELECT
       u.id,
       u.full_name,
       u.username,
       u.role_id,
       u.custom_access,
       r.role_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     WHERE u.id = ?
     LIMIT 1`,
    [userId]
  );

  if (!u) {
    throw new AppError('User not found', 404);
  }

  // Super Admin / Admin -> 'ALL'
  // custom_access = 1   -> rows from user_permissions
  // everyone else       -> rows from role_permissions
  const permissions = await permissionRows(u);

  return {
    ...u,
    custom_access: Number(u.custom_access) === 1 ? 1 : 0,
    explicit: Number(u.custom_access) === 1,
    permissions
  };
}

// CREATE USER
async function createUser(data, actorId, ip) {
  const {
    full_name,
    username,
    password,
    role_id,
    mobile,
    email
  } = data;

  if (!full_name || !username || !password || !role_id) {
    throw new AppError(
      'full_name, username, password, role_id are required',
      400
    );
  }

  if (password.length < 6) {
    throw new AppError(
      'Password must be at least 6 characters',
      400
    );
  }

  // Check duplicate username.
  const [existing] = await pool.query(
    'SELECT id FROM users WHERE username = ? LIMIT 1',
    [username]
  );

  if (existing.length > 0) {
    throw new AppError('Username already exists', 409);
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const [result] = await pool.query(
    `INSERT INTO users
      (full_name, username, password_hash, role_id, mobile, email)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      full_name,
      username,
      hashedPassword,
      role_id,
      mobile || null,
      email || null
    ]
  );

  await audit({
    userId: actorId,
    action: 'CREATE',
    table: 'users',
    recordId: result.insertId,
    newValues: {
      username,
      role_id
    },
    ip
  });

  return {
    id: result.insertId
  };
}

// CHANGE PASSWORD
async function changePassword(userId, oldPw, newPw) {
  const [[u]] = await pool.query(
    `SELECT password_hash
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );

  if (!u) {
    throw new AppError('User not found', 404);
  }

  const validOldPassword = (await verifyPassword(
    oldPw,
    u.password_hash
  )).ok;

  if (!validOldPassword) {
    throw new AppError('Old password is incorrect', 401);
  }

  if (!newPw || String(newPw).length < 6) {
    throw new AppError(
      'New password must be at least 6 characters',
      400
    );
  }

  if (String(newPw) === String(oldPw)) {
    throw new AppError('The new password must be different from the old one', 400);
  }

  const hashedPassword = await bcrypt.hash(String(newPw), 10);

  await pool.query(
    'UPDATE users SET password_hash = ? WHERE id = ?',
    [hashedPassword, userId]
  );
}

// LIST USERS
async function listUsers() {
  const [rows] = await pool.query(
    `SELECT
       u.id,
       u.full_name,
       u.username,
       u.mobile,
       u.email,
       u.is_active,
       r.role_name
     FROM users u
     JOIN roles r ON r.id = u.role_id
     ORDER BY u.id`
  );

  return rows;
}

module.exports = {
  login,
  profile,
  createUser,
  changePassword,
  listUsers
};