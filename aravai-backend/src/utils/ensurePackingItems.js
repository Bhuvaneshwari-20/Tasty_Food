// Packing items (printed covers, bought-out boxes) and their stock ledger. Safe to run on every start.
// Stock = SUM(qty) per location. Later steps add more txn types (SEAL_DAMAGE, ISSUE_VENDOR, RETURN_VENDOR ...).
module.exports = async (pool) => {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS packing_items (
      id          INT AUTO_INCREMENT PRIMARY KEY,
      item_code   VARCHAR(30)  NOT NULL UNIQUE,
      item_name   VARCHAR(120) NOT NULL,
      item_type   ENUM('COVER','BOUGHT_OUT') NOT NULL DEFAULT 'COVER',
      unit        VARCHAR(10)  NOT NULL DEFAULT 'PCS',
      low_stock   INT          NOT NULL DEFAULT 0,
      is_active   TINYINT(1)   NOT NULL DEFAULT 1,
      created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP
    )`);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS packing_stock_txn (
      id        INT AUTO_INCREMENT PRIMARY KEY,
      item_id   INT          NOT NULL,
      txn_date  DATE         NOT NULL,
      txn_type  VARCHAR(20)  NOT NULL,
      location  ENUM('STORE','VENDOR') NOT NULL DEFAULT 'STORE',
      qty       INT          NOT NULL,
      party     VARCHAR(120) NULL,
      ref_no    VARCHAR(60)  NULL,
      remarks   VARCHAR(255) NULL,
      user_id   INT          NOT NULL,
      created_at TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_pst_item (item_id, location)
    )`);
};