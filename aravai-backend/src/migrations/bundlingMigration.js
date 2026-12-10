// Adds what Bundling needs if it is missing. Safe to run on every start.
//  - product_packing_rates.pcs_per_bundle : fixed packets per bag for each pack size (SKU)
//  - product_packing_rates.bag_kg         : fixed bag in kg for each pack size
//  - bundling_details                     : one row per bundling entry
// No foreign keys on purpose, so it works whatever the id column types of your other tables are.
module.exports = async (pool) => {
  const addColumn = async (name, definition) => {
    const [col] = await pool.query(
      `SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'product_packing_rates' AND COLUMN_NAME = ?`, [name]);
    if (!col.length) await pool.query(`ALTER TABLE product_packing_rates ADD COLUMN ${name} ${definition}`);
  };
  await addColumn('pcs_per_bundle', 'INT NULL AFTER weight_grams');
  await addColumn('bag_kg', 'DECIMAL(10,3) NULL AFTER pcs_per_bundle');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS bundling_details (
      id                 INT AUTO_INCREMENT PRIMARY KEY,
      bundle_date        DATE          NOT NULL,
      batch_id           INT           NOT NULL,
      product_id         INT           NOT NULL,
      packing_rate_id    INT           NOT NULL,
      pack_size_grams    DECIMAL(10,3) NOT NULL,
      pcs_per_bundle     INT           NOT NULL,
      bundle_count       INT           NOT NULL,
      total_pcs          INT           NOT NULL,
      sack_weight_kg     DECIMAL(10,3) NOT NULL,
      expected_weight_kg DECIMAL(10,3) NOT NULL,
      overall_weight_kg  DECIMAL(10,3) NOT NULL,
      difference_kg      DECIMAL(10,3) NOT NULL,
      fill_status        ENUM('EXACT','OVER','UNDER') NOT NULL,
      operator_id        INT           NOT NULL,
      status             ENUM('COMPLETED','CANCELLED') NOT NULL DEFAULT 'COMPLETED',
      remarks            VARCHAR(255)  NULL,
      created_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_bundling_lot (batch_id, packing_rate_id)
    )`);
};