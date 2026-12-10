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
};
