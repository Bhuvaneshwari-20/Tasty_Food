// Adds what Bundling and Packing covers need if it is missing. Safe to run on every start.
//  - product_packing_rates.pcs_per_bundle / bag_kg / hsn_code : fixed packets, bag in kg and HNS code for each pack size (SKU)
//  - product_packing_rates.cover_material_id / cover_weight_g : packing cover (Material Stock) and weight of one cover for each pack size
//  - bundling_details                                         : one row per bundling entry
//  - bundling_bag_weights                                     : one row per bag (weight + scale photo + photo check result)
//      photo_match : 1 = the photo read the same weight that was typed, 0 = it did not, NULL = not checked
//      photo_read  : the number(s) the photo reader saw
// No foreign keys on purpose, so it works whatever the id column types of your other tables are.
module.exports = async (pool) => {
  const addColumn = async (table, name, definition) => {
    const [col] = await pool.query(
      `SELECT 1 FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?`, [table, name]);
    if (!col.length) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
  };
  await addColumn('product_packing_rates', 'pcs_per_bundle', 'INT NULL AFTER weight_grams');
  await addColumn('product_packing_rates', 'bag_kg', 'DECIMAL(10,3) NULL AFTER pcs_per_bundle');
  await addColumn('product_packing_rates', 'hsn_code', 'VARCHAR(7) NULL AFTER bag_kg');
  await addColumn('product_packing_rates', 'cover_material_id', 'INT NULL AFTER hsn_code');
  await addColumn('product_packing_rates', 'cover_weight_g', 'DECIMAL(10,3) NULL AFTER cover_material_id');
  await addColumn('product_packing_rates', 'sack_weight_g', 'INT NULL');   // weight of one EMPTY bag, in grams
  // Material Master: Raw material / Cover. Existing materials with "cover" in the name become Cover once, when the column is first added.
  const [mt] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'materials' AND COLUMN_NAME = 'material_type'`);
  if (!mt.length) {
    await pool.query("ALTER TABLE materials ADD COLUMN material_type VARCHAR(10) NOT NULL DEFAULT 'RAW'");
    await pool.query("UPDATE materials SET material_type = 'COVER' WHERE material_name LIKE '%cover%'");
  }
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

  await pool.query(`
    CREATE TABLE IF NOT EXISTS bundling_bag_weights (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      bundling_id INT           NOT NULL,
      bag_no      INT           NOT NULL,
      weight_kg   DECIMAL(10,3) NOT NULL,
      photo       MEDIUMTEXT    NOT NULL,
      KEY idx_bag_bundling (bundling_id)
    )`);
  await addColumn('bundling_bag_weights', 'photo_match', 'TINYINT NULL');
  await addColumn('bundling_bag_weights', 'photo_read', 'VARCHAR(40) NULL');
};