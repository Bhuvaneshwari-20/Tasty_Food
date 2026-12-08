// Usage: node scripts/resetPassword.js <username> <newPassword>
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { pool } = require('../src/config/db');

(async () => {
  const [username, newPassword] = process.argv.slice(2);
  if (!username || !newPassword) {
    console.error('Usage: node scripts/resetPassword.js <username> <newPassword>');
    process.exit(1);
  }

  const hash = await bcrypt.hash(newPassword, 10);
  const [result] = await pool.query(
    'UPDATE users SET password_hash = ?, is_active = 1 WHERE username = ?',
    [hash, username]
  );

  console.log(
    result.affectedRows
      ? `Password reset for "${username}"`
      : `No user named "${username}" found`
  );
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});