// product_packing_rates = one row per product pack size (SKU, weight, MRP, bag cost ...). Stall, Sales, Packing, Bundling and Finished Goods all join it.
// Runs once at server start-up BEFORE the modules that point a foreign key at it. It only creates the table when it is missing and
// never touches an existing one (so it is safe on every start). Columns = exactly what productService / packingService / bundlingService
// / finishedGoodsService read and write (INSERT in productService.createPack, UPDATE in updatePack, ensureBundling.addColumn).
module.exports = async function ensurePackingRates(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const [[{ n }]] = await pool.query('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, 'product_packing_rates']);
  if (Number(n) > 0) return;
  await pool.query(`
    CREATE TABLE product_packing_rates (
      id                 INT UNSIGNED  NOT NULL AUTO_INCREMENT PRIMARY KEY,
      product_id         INT UNSIGNED  NOT NULL,
      sku_code           VARCHAR(40)   NOT NULL,
      packing_size_label VARCHAR(50)   NULL,
      weight_grams       DECIMAL(12,2) NOT NULL,
      pcs_per_bundle     INT           NULL,
      bag_kg             DECIMAL(10,3) NULL,
      hsn_code           VARCHAR(7)    NULL,
      mrp                DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      bag_rate           DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      production_rate    DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      bag_material_cost  DECIMAL(12,2) NOT NULL DEFAULT 0.00,
      is_active          TINYINT(1)    NOT NULL DEFAULT 1,
      created_at         TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_rate_sku (sku_code),
      KEY idx_rate_product (product_id, weight_grams),
      CONSTRAINT fk_rate_product FOREIGN KEY (product_id) REFERENCES product_master (id)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  log.log('WARNING: product_packing_rates was missing and has been created EMPTY - restore its rows (see sql/restore_product_packing_rates.sql)');
};
