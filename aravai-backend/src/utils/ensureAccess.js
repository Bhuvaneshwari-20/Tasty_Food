// Per-person access (Super Admin > Users). Runs at start-up and only adds what is missing.
//   users.custom_access  0 = the person follows their role's rights, 1 = their own rights in user_permissions
//   user_permissions     one row per (user, module), same switches as role_permissions
module.exports = async function ensureAccess(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const [[c]] = await pool.query('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, 'users', 'custom_access']);
  if (!Number(c.n)) {
    await pool.query('ALTER TABLE users ADD COLUMN custom_access TINYINT(1) NOT NULL DEFAULT 0');
    log.log('Access: added users.custom_access');
  }
  const [[t]] = await pool.query('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, 'user_permissions']);
  if (!Number(t.n)) {
    await pool.query(`CREATE TABLE user_permissions (
      user_id INT UNSIGNED NOT NULL,
      module VARCHAR(50) NOT NULL,
      can_view TINYINT(1) NOT NULL DEFAULT 0,
      can_create TINYINT(1) NOT NULL DEFAULT 0,
      can_edit TINYINT(1) NOT NULL DEFAULT 0,
      can_delete TINYINT(1) NOT NULL DEFAULT 0,
      can_approve TINYINT(1) NOT NULL DEFAULT 0,
      updated_by INT UNSIGNED NULL,
      updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, module),
      CONSTRAINT fk_up_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Access: created user_permissions');
  }
     const [[d]] = await pool.query('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, 'roles', 'description']);
  if (!Number(d.n)) {
    await pool.query('ALTER TABLE roles ADD COLUMN description VARCHAR(255) NULL');
    log.log('Access: added roles.description');
  }

};
