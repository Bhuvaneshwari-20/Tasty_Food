// Packing & Job Work (seal printing, send covers to a vendor, receive the finished goods). Safe to run on every start.
//   jw_seal    : covers sealed by us (damaged covers leave the material stock)
//   jw_issue   : covers / material sent to a vendor for job work (they leave the material stock)
//   jw_receipt : what the vendor gave back: finished packets (-> Finished Goods stock), unused covers (-> material stock), damaged covers
module.exports = async function ensureJobWork(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_seal (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      material_id INT UNSIGNED NOT NULL,
      seal_date   DATE         NOT NULL,
      sealed_qty  INT          NOT NULL DEFAULT 0,
      damaged_qty INT          NOT NULL DEFAULT 0,
      remarks     VARCHAR(255) NULL,
      user_id     INT          NOT NULL,
      created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jws_material (material_id)
    )`);
  // Seal entry with many covers and many grams: one jw_seal row per cover + gram, rows of one entry share entry_no
  const [sealCols] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jw_seal'");
  const hasCol = (c) => sealCols.some((x) => x.COLUMN_NAME === c);
  if (!hasCol('weight_grams')) await pool.query('ALTER TABLE jw_seal ADD COLUMN weight_grams DECIMAL(10,2) NULL AFTER material_id');
  if (!hasCol('entry_no')) await pool.query('ALTER TABLE jw_seal ADD COLUMN entry_no VARCHAR(30) NULL AFTER id, ADD KEY idx_jws_entry (entry_no)');
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_issue (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      issue_no        VARCHAR(30)  NULL,
      issue_date      DATE         NOT NULL,
      vendor_id       INT UNSIGNED NOT NULL,
      material_id     INT UNSIGNED NOT NULL,
      qty             DECIMAL(14,3) NOT NULL,
      packing_rate_id INT UNSIGNED NULL,
      reference_no    VARCHAR(60)  NULL,
      remarks         VARCHAR(255) NULL,
      status          ENUM('OPEN','CLOSED') NOT NULL DEFAULT 'OPEN',
      user_id         INT          NOT NULL,
      created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwi_vendor (vendor_id, status),
      KEY idx_jwi_material (material_id)
    )`);
  // Send to Vendor as a delivery challan: many lines (cover + gram) under one challan_no, with dispatch details
  const [issueCols] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jw_issue'");
  const issueAdd = [
    ['challan_no', 'VARCHAR(30) NULL AFTER issue_no'],
    ['weight_grams', 'DECIMAL(10,2) NULL AFTER material_id'],
    ['vendor_mobile', 'VARCHAR(15) NULL'],
    ['transport_mode', 'VARCHAR(20) NULL'],
    ['vehicle_no', 'VARCHAR(20) NULL'],
    ['driver_name', 'VARCHAR(80) NULL'],
    ['driver_mobile', 'VARCHAR(15) NULL'],
  ];
  for (const [col, def] of issueAdd) {
    if (!issueCols.some((x) => x.COLUMN_NAME === col)) await pool.query(`ALTER TABLE jw_issue ADD COLUMN ${col} ${def}`);
  }
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_receipt (
      id              INT AUTO_INCREMENT PRIMARY KEY,
      issue_id        INT          NOT NULL,
      receipt_date    DATE         NOT NULL,
      goods_qty       INT          NOT NULL DEFAULT 0,
      packing_rate_id INT UNSIGNED NULL,
      unit_cost       DECIMAL(14,4) NULL,
      covers_returned DECIMAL(14,3) NOT NULL DEFAULT 0,
      covers_damaged  DECIMAL(14,3) NOT NULL DEFAULT 0,
      reference_no    VARCHAR(60)  NULL,
      remarks         VARCHAR(255) NULL,
      fg_stock_id     INT          NULL,
      user_id         INT          NOT NULL,
      created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwr_issue (issue_id)
    )`);
  // Receive Goods: packets found damaged on checking (not added to Finished Goods) + job work amount of the good packets
  const [recCols] = await pool.query(
    "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'jw_receipt'");
  if (!recCols.some((x) => x.COLUMN_NAME === 'damaged_packets')) await pool.query('ALTER TABLE jw_receipt ADD COLUMN damaged_packets INT NOT NULL DEFAULT 0 AFTER goods_qty');
  if (!recCols.some((x) => x.COLUMN_NAME === 'amount')) await pool.query('ALTER TABLE jw_receipt ADD COLUMN amount DECIMAL(14,2) NULL AFTER unit_cost');
  // Job work payments to the vendor, against a challan (DC-xxxx) or an old single job work no (JW-xxxx)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS jw_payment (
      id           INT AUTO_INCREMENT PRIMARY KEY,
      payment_no   VARCHAR(30)   NULL,
      job_ref      VARCHAR(30)   NOT NULL,
      vendor_id    INT UNSIGNED  NOT NULL,
      payment_date DATE          NOT NULL,
      amount       DECIMAL(14,2) NOT NULL,
      pay_mode     VARCHAR(20)   NOT NULL DEFAULT 'CASH',
      reference_no VARCHAR(60)   NULL,
      remarks      VARCHAR(255)  NULL,
      user_id      INT           NOT NULL,
      created_at   TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_jwp_ref (job_ref),
      KEY idx_jwp_vendor (vendor_id)
    )`);
};