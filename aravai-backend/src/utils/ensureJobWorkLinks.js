// src/utils/ensureJobWorkLinks.js
//
// Start-up check (safe to run on every start, only ADDS what is missing):
//   - product_master.product_type        (e.g. 'OWN' / 'JOB_WORK')
//   - packing_items.product_id           (link to product_master)
//   - packing_items.packing_rate_id      (link to product_packing_rates)
//
// Must run AFTER ensurePackingItems, ensurePackingRates and ensureJobWork.
// Foreign keys are intentionally not added, so this can never fail on old data.

async function tableExists(pool, table) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? LIMIT 1`,
    [table]
  );
  return rows.length > 0;
}

async function columnExists(pool, table, column) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1`,
    [table, column]
  );
  return rows.length > 0;
}

async function indexExists(pool, table, indexName) {
  const [rows] = await pool.query(
    `SELECT 1 FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1`,
    [table, indexName]
  );
  return rows.length > 0;
}

async function addColumn(pool, table, column, definition) {
  if (await columnExists(pool, table, column)) return false;
  await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`);
  console.log(`Job work links: added ${table}.${column}`);
  return true;
}

async function addIndex(pool, table, indexName, column) {
  if (!(await columnExists(pool, table, column))) return;
  if (await indexExists(pool, table, indexName)) return;
  await pool.query(`ALTER TABLE \`${table}\` ADD INDEX \`${indexName}\` (\`${column}\`)`);
}

module.exports = async function ensureJobWorkLinks(pool) {
  // 1) product_master.product_type
  if (await tableExists(pool, 'product_master')) {
    await addColumn(pool, 'product_master', 'product_type', "VARCHAR(30) NOT NULL DEFAULT 'OWN'");
    await addIndex(pool, 'product_master', 'idx_product_master_product_type', 'product_type');
  } else {
    console.warn('Job work links: product_master not found, skipping product_type');
  }

  // 2) packing_items.product_id / packing_rate_id
  if (await tableExists(pool, 'packing_items')) {
    await addColumn(pool, 'packing_items', 'product_id', 'INT NULL');
    await addColumn(pool, 'packing_items', 'packing_rate_id', 'INT NULL');
    await addIndex(pool, 'packing_items', 'idx_packing_items_product_id', 'product_id');
    await addIndex(pool, 'packing_items', 'idx_packing_items_packing_rate_id', 'packing_rate_id');
  } else {
    console.warn('Job work links: packing_items not found, skipping product_id / packing_rate_id');
  }
};