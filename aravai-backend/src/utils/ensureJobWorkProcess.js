// Semiya & Asafoetida workflows inside Packing & Job Work. Safe to run on every start, only ADDS what is missing.
//   jw_issue.process / jw_issue.client_ref, jw_receipt.client_ref : Semiya rows are tagged process = 'SEMIYA' (older rows stay 'GENERAL')
//   jw_cover_inward : empty covers received without a purchase order (stock goes into the material stock)
//   jw_asa_receipt  : READY-FILLED Asafoetida received from a vendor (no covers, no filling, NOT in Finished Goods yet)
//   jw_asa_label    : labelling done on a receipt: completed (-> Finished Goods) and rejected (never in stock)
// client_ref is a one-time key sent by the app with every save, so a double tap can never post the same entry (or the same FG stock) twice.
async function columnExists(pool, table, column) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ? LIMIT 1', [table, column]);
  return rows.length > 0;
}
async function indexExists(pool, table, name) {
  const [rows] = await pool.query(
    'SELECT 1 FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND INDEX_NAME = ? LIMIT 1', [table, name]);
  return rows.length > 0;
}
async function addColumn(pool, table, column, def) {
  if (await columnExists(pool, table, column)) return;
  await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${def}`);
  console.log(`Job work process: added ${table}.${column}`);
}
async function addUnique(pool, table, name, column) {
  if (await indexExists(pool, table, name)) return;
  await pool.query(`ALTER TABLE \`${table}\` ADD UNIQUE KEY \`${name}\` (\`${column}\`)`);
}

module.exports = async function ensureJobWorkProcess(pool) {
  await addColumn(pool, 'jw_issue', 'process', "VARCHAR(20) NOT NULL DEFAULT 'GENERAL'");
  await addColumn(pool, 'jw_issue', 'client_ref', 'VARCHAR(60) NULL');
  await addColumn(pool, 'jw_issue', 'cover_cost', 'DECIMAL(14,4) NULL');   // Semiya: cost of one cover when sent (goes into the packet cost)
  await addColumn(pool, 'jw_receipt', 'client_ref', 'VARCHAR(60) NULL');
  await addUnique(pool, 'jw_issue', 'uq_jwi_client_ref', 'client_ref');
  await addUnique(pool, 'jw_receipt', 'uq_jwr_client_ref', 'client_ref');

  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_cover_inward (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      inward_date  DATE          NOT NULL,
      material_id  INT UNSIGNED  NOT NULL,
      vendor_id    INT UNSIGNED  NULL,
      qty          DECIMAL(14,3) NOT NULL,
      rate         DECIMAL(14,4) NULL,
      reference_no VARCHAR(60)   NULL,
      remarks      VARCHAR(255)  NULL,
      client_ref   VARCHAR(60)   NULL,
      user_id      INT           NOT NULL,
      created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwci_material (material_id),
      UNIQUE KEY uq_jwci_client_ref (client_ref)
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_asa_receipt (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      receipt_no      VARCHAR(30)   NULL,
      receipt_date    DATE          NOT NULL,
      vendor_id       INT UNSIGNED  NOT NULL,
      product_id      INT UNSIGNED  NOT NULL,
      packing_rate_id INT UNSIGNED  NOT NULL,
      received_qty    INT           NOT NULL,
      label_name      VARCHAR(120)  NOT NULL,
      label_details   VARCHAR(255)  NULL,
      reference_no    VARCHAR(60)   NULL,
      remarks         VARCHAR(255)  NULL,
      client_ref      VARCHAR(60)   NULL,
      user_id         INT           NOT NULL,
      created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwar_vendor (vendor_id),
      KEY idx_jwar_rate (packing_rate_id),
      UNIQUE KEY uq_jwar_client_ref (client_ref)
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_asa_label (
      id            INT AUTO_INCREMENT PRIMARY KEY,
      receipt_id    INT           NOT NULL,
      entry_date    DATE          NOT NULL,
      completed_qty INT           NOT NULL DEFAULT 0,
      rejected_qty  INT           NOT NULL DEFAULT 0,
      remarks       VARCHAR(255)  NULL,
      fg_stock_id   INT           NULL,
      client_ref    VARCHAR(60)   NULL,
      user_id       INT           NOT NULL,
      created_at    TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwal_receipt (receipt_id),
      UNIQUE KEY uq_jwal_client_ref (client_ref)
    )`);
  // weight (kg) of the filled goods the vendor gave back (Semiya) and number of boxes received (Asafoetida)
  await addColumn(pool, 'jw_receipt', 'goods_weight', 'DECIMAL(12,3) NULL');
  await addColumn(pool, 'jw_asa_receipt', 'received_boxes', 'INT NULL');

  // Asafoetida step 1: our REQUEST to the vendor (how many boxes / packs, which gram, what quality). Receipts are booked against a request.
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_asa_request (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      request_no      VARCHAR(30)   NULL,
      request_date    DATE          NOT NULL,
      vendor_id       INT UNSIGNED  NOT NULL,
      product_id      INT UNSIGNED  NOT NULL,
      packing_rate_id INT UNSIGNED  NOT NULL,
      gram_label      VARCHAR(30)   NOT NULL,
      requested_boxes INT           NOT NULL,
      requested_qty   INT           NOT NULL,
      quality         VARCHAR(120)  NULL,
      expected_date   DATE          NULL,
      remarks         VARCHAR(255)  NULL,
      is_cancelled    TINYINT(1)    NOT NULL DEFAULT 0,
      client_ref      VARCHAR(60)   NULL,
      user_id         INT           NOT NULL,
      created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwq_vendor (vendor_id),
      UNIQUE KEY uq_jwq_client_ref (client_ref)
    )`);
  await addColumn(pool, 'jw_asa_receipt', 'request_id', 'INT NULL');
  // the company label is decided when we label the packs, not when the vendor delivers
  await pool.query('ALTER TABLE jw_asa_receipt MODIFY label_name VARCHAR(120) NULL');

  // Asafoetida now comes through Purchase: which material is which pack, and labelling against the GRN item
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_asa_material (
      material_id     INT UNSIGNED  NOT NULL PRIMARY KEY,
      packing_rate_id INT UNSIGNED  NOT NULL,
      packs_per_unit  DECIMAL(14,3) NOT NULL DEFAULT 1
    )`);
  await addColumn(pool, 'jw_asa_label', 'grn_detail_id', 'INT NULL');
  await addColumn(pool, 'jw_asa_label', 'material_qty', 'DECIMAL(14,3) NULL');
  await addColumn(pool, 'jw_asa_label', 'label_name', 'VARCHAR(120) NULL');
  await pool.query('ALTER TABLE jw_asa_label MODIFY receipt_id INT NULL');
};