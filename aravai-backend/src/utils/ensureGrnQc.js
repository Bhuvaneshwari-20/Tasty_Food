// Start-up: only ADDS what is missing. physical_status NULL = old GRN line (old rules).
module.exports = async function ensureGrnQc(pool) {
  const has = async (t, c) => (await pool.query(`SHOW COLUMNS FROM ${t} LIKE ?`, [c]))[0].length > 0;
  const cols = {
    lab_required: 'TINYINT(1) NULL', physical_status: 'VARCHAR(10) NULL', physical_condition: 'VARCHAR(100) NULL', appearance: 'VARCHAR(100) NULL',
    packaging_condition: 'VARCHAR(100) NULL', quantity_condition: 'VARCHAR(100) NULL', physical_remarks: 'VARCHAR(255) NULL',
    checked_by: 'INT UNSIGNED NULL', checked_at: 'DATETIME NULL', approval_status: 'VARCHAR(10) NULL', approval_by: 'INT UNSIGNED NULL',
    approval_at: 'DATETIME NULL', approval_remarks: 'VARCHAR(255) NULL',
  };
  for (const [c, type] of Object.entries(cols)) if (!(await has('grn_details', c))) await pool.query(`ALTER TABLE grn_details ADD COLUMN ${c} ${type}`);
  if (!(await has('lab_tests', 'grn_detail_id'))) await pool.query('ALTER TABLE lab_tests ADD COLUMN grn_detail_id INT UNSIGNED NULL, ADD KEY idx_lt_grn (grn_detail_id)');
  await pool.query(`CREATE TABLE IF NOT EXISTS grn_qc_events (
      id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY, grn_detail_id INT UNSIGNED NOT NULL, action VARCHAR(30) NOT NULL,
      remarks VARCHAR(255) NULL, user_id INT UNSIGNED NOT NULL, created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_gqe (grn_detail_id)) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
};