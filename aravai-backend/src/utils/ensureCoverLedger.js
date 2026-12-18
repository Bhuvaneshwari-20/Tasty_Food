// Pack covers: adds what the GRN (cover pieces) and Packing (covers used) need if it is missing. Safe to run on every start.
//  - cover_pcs_ledger                      : every piece IN (GRN) / OUT (packing, GRN cancel)
//  - grn_details.cover_pcs                 : pieces received on a GRN line
//  - packing_details.cover_material_id / cover_pcs_used / cover_kg_used : cover used by a packing entry
//  - materials.cover_pcs                   : piece balance, never NULL (NULL + n stays NULL in SQL)
module.exports = async (pool) => {
  const hasColumn = async (table, name) => {
    const [c] = await pool.query(
      'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, name]);
    return c.length > 0;
  };
  const addColumn = async (table, name, definition) => {
    if (!(await hasColumn(table, name))) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cover_pcs_ledger (
      id            BIGINT AUTO_INCREMENT PRIMARY KEY,
      material_id   INT UNSIGNED  NOT NULL,
      txn_date      DATE          NOT NULL,
      direction     ENUM('IN','OUT') NOT NULL,
      pcs           INT           NOT NULL,
      kg            DECIMAL(14,3) NOT NULL DEFAULT 0,
      reference_no  VARCHAR(60)   NULL,
      grn_detail_id INT UNSIGNED  NULL,
      packing_id    INT UNSIGNED  NULL,
      batch_id      INT UNSIGNED  NULL,
      stock_txn_id  BIGINT UNSIGNED NULL,
      remarks       VARCHAR(255)  NULL,
      created_by    INT UNSIGNED  NOT NULL,
      created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_cpl_material (material_id, txn_date),
      KEY idx_cpl_grn (grn_detail_id),
      KEY idx_cpl_packing (packing_id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

  await addColumn('grn_details', 'cover_pcs', 'INT NULL');
  await addColumn('packing_details', 'cover_material_id', 'INT UNSIGNED NULL');
  await addColumn('packing_details', 'cover_pcs_used', 'INT NULL');
  await addColumn('packing_details', 'cover_kg_used', 'DECIMAL(14,3) NULL');

  if (!(await hasColumn('materials', 'cover_pcs'))) {
    await pool.query('ALTER TABLE materials ADD COLUMN cover_pcs INT NOT NULL DEFAULT 0');
  } else {
    await pool.query('UPDATE materials SET cover_pcs = 0 WHERE cover_pcs IS NULL');
    await pool.query('ALTER TABLE materials MODIFY cover_pcs INT NOT NULL DEFAULT 0');
  }
};
