// Remaining (loose) masala: powder left in a batch after packing (less than one packet), and its canteen sales.
//   loose_masala        one row per batch completion / packing run that left loose kg  (packingService)
//   loose_masala_sales  kg given / sold to the canteen from a loose_masala row         (finishedGoodsService)
// Packing queue, Finished Goods, Sales dashboard and Business Report all read these tables, so when they are missing
// every one of those screens fails with 500. Runs at start-up and only adds what is missing (safe to run any number of times).
module.exports = async function ensureLooseMasala(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args))[0][0];
  const hasTable = async (t) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t])).n) > 0;
  const hasCol = async (t, c) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c])).n) > 0;
  const addCol = async (t, c, def) => {
    if (await hasCol(t, c)) return;
    await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
    log.log(`Loose masala: added ${t}.${c}`);
  };
  const TAIL = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

  // no foreign keys to the older tables on purpose: a type difference there (errno 150) must never stop these tables being made
  if (!(await hasTable('loose_masala'))) {
    await q(`
      CREATE TABLE loose_masala (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        batch_id     INT UNSIGNED NOT NULL,
        product_id   INT UNSIGNED NOT NULL,
        packing_id   INT UNSIGNED NULL,
        quantity_kg  DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        given_to     VARCHAR(100) NULL,
        given_at     DATETIME NULL,
        remarks      VARCHAR(255) NULL,
        created_by   INT UNSIGNED NOT NULL,
        created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_lm_batch (batch_id, given_to),
        KEY idx_lm_product (product_id)
      ) ${TAIL}`);
    log.log('Loose masala: created loose_masala');
  } else {
    // an older copy of the table may lack the newer columns
    await addCol('loose_masala', 'packing_id', 'INT UNSIGNED NULL');
    await addCol('loose_masala', 'given_to', 'VARCHAR(100) NULL');
    await addCol('loose_masala', 'given_at', 'DATETIME NULL');
    await addCol('loose_masala', 'remarks', 'VARCHAR(255) NULL');
    await addCol('loose_masala', 'created_at', 'TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP');
  }

  if (!(await hasTable('loose_masala_sales'))) {
    await q(`
      CREATE TABLE loose_masala_sales (
        id               INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        loose_masala_id  INT UNSIGNED NOT NULL,
        sale_date        DATE NOT NULL,
        quantity_kg      DECIMAL(14,3) NOT NULL,
        rate_per_kg      DECIMAL(14,2) NOT NULL,
        amount           DECIMAL(14,2) NOT NULL,
        payment_status   ENUM('PENDING','PAID') NOT NULL DEFAULT 'PENDING',
        paid_on          DATE NULL,
        remarks          VARCHAR(255) NULL,
        created_by       INT UNSIGNED NOT NULL,
        created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_lms_loose (loose_masala_id),
        KEY idx_lms_date (sale_date)
      ) ${TAIL}`);
    log.log('Loose masala: created loose_masala_sales');
  } else {
    await addCol('loose_masala_sales', 'payment_status', "ENUM('PENDING','PAID') NOT NULL DEFAULT 'PENDING'");
    await addCol('loose_masala_sales', 'paid_on', 'DATE NULL');
    await addCol('loose_masala_sales', 'remarks', 'VARCHAR(255) NULL');
  }
  // 'SET_ASIDE' = kept as loose masala by hand before / during packing; NULL = what was left after packing
  await addCol('loose_masala', 'source', 'VARCHAR(20) NULL');
  // who the remaining masala was given to (name) and a phone / other detail
  await addCol('loose_masala_sales', 'given_to', 'VARCHAR(100) NULL');
  await addCol('loose_masala_sales', 'given_contact', 'VARCHAR(100) NULL');
};
