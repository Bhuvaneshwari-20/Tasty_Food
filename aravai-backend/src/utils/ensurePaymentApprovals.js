// Three approvals for vendor payments and stall payments. Runs at start-up, only adds what is missing.
//   vendor_payments.status / stall_payments.status
//       PENDING   = entered, waiting for approval 1 -> 2 -> 3 (not counted as paid)
//       POSTED    = all three approvals given = the final payment (payments saved before this change stay POSTED)
//       REJECTED  = one approver said no;  CANCELLED = as before (vendor payments)
//   payment_approvals   who approved / rejected which payment at which level, and when
module.exports = async function ensurePaymentApprovals(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const col = async (t, c) => (await pool.query('SELECT COLUMN_TYPE AS ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c]))[0][0];
  const ENUM = "ENUM('PENDING','POSTED','REJECTED','CANCELLED') NOT NULL DEFAULT 'POSTED'";
  for (const t of ['vendor_payments', 'stall_payments']) {
    const c = await col(t, 'status');
    if (!c) {
      await pool.query(`ALTER TABLE ${t} ADD COLUMN status ${ENUM}`);
      log.log(`Payment approvals: added ${t}.status`);
    } else if (!String(c.ct).includes("'PENDING'") || !String(c.ct).includes("'REJECTED'")) {
      await pool.query(`ALTER TABLE ${t} MODIFY COLUMN status ${ENUM}`);
      log.log(`Payment approvals: ${t}.status now allows PENDING and REJECTED`);
    }
  }
  const [[has]] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'payment_approvals'", [db]);
  if (!Number(has.n)) {
    await pool.query(`
      CREATE TABLE payment_approvals (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        kind        ENUM('VENDOR','STALL') NOT NULL,
        payment_id  INT UNSIGNED NOT NULL,
        level       TINYINT UNSIGNED NOT NULL,
        action      ENUM('APPROVED','REJECTED') NOT NULL,
        remarks     VARCHAR(255) NULL,
        user_id     INT UNSIGNED NOT NULL,
        created_at  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_payappr_level (kind, payment_id, level)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Payment approvals: created payment_approvals');
  }
};
