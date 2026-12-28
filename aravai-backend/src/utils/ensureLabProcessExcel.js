// Upload history of the Pre Sensory / Post Sensory / Moisture Test Excel files. Runs at start-up, only creates the table when it is missing.
module.exports = async function ensureLabProcessExcel(pool) {
  await pool.query(`CREATE TABLE IF NOT EXISTS lab_process_excel_uploads (
      id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      process     VARCHAR(20)  NOT NULL,
      file_name   VARCHAR(150) NULL,
      status      VARCHAR(10)  NOT NULL,
      imported    INT UNSIGNED NOT NULL DEFAULT 0,
      failed      INT UNSIGNED NOT NULL DEFAULT 0,
      unchanged   INT UNSIGNED NOT NULL DEFAULT 0,
      details     MEDIUMTEXT   NULL,
      user_id     INT UNSIGNED NOT NULL,
      created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_lpeu_process (process, id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  // upload history + duplicate-file guard of the Raw Material Lab Test Excel (labExcelService): no other file creates this table
  await pool.query(`CREATE TABLE IF NOT EXISTS lab_excel_imports (
      id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      po_id        INT UNSIGNED NOT NULL,
      file_name    VARCHAR(150) NULL,
      file_hash    CHAR(64)     NOT NULL,
      active_hash  CHAR(64)     NULL,
      status       VARCHAR(10)  NOT NULL,
      details      MEDIUMTEXT   NULL,
      user_id      INT UNSIGNED NOT NULL,
      created_at   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_lei_active (active_hash),
      KEY idx_lei_po (po_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
};
