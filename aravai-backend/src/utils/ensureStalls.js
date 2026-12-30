// Stall Management (finished goods taken to an exhibition / stall, sold there, the rest brought back).
// Runs once at server start-up and only adds what is missing, so it is safe to run any number of times.
//   stalls                       one row per stall (OPEN -> PARTIALLY_RETURNED -> CLOSED, or CANCELLED)
//   stall_items                  packets issued to a stall per pack size (+ batch when one batch was chosen), with sold / returned totals
//   stall_issues                 one row per issue of stock (history; request_key stops a double click from issuing twice)
//   stall_stock_picks            the exact finished_goods_stock lots every issue was taken from (and how much of it came back)
//   stall_sales_entries          sales made at the stall (several entries per stall). NOT customer invoices: no GST, no customer credit
//   stall_returns / _items       packets brought back, per product and per stock lot
//   finished_goods_transactions  stall_id, stall_txn_type (STALL_ISSUE / STALL_RETURN), stall_return_id
//   document_sequences           STALL (STL-2026-0001) / STALL_RETURN (SRT-2026-0001)
//   roles + role_permissions     default rights for "Sales Department" (only rows that are missing)
// Stock itself stays in finished_goods_stock / finished_goods_transactions (finishedGoodsService). Nothing is duplicated here.
module.exports = async function ensureStalls(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args))[0][0];
  const hasTable = async (t) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t])).n) > 0;
  const hasCol = async (t, c) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c])).n) > 0;
  const hasIdx = async (t, i) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?', [db, t, i])).n) > 0;
  const addCol = async (t, c, def) => {
    if (await hasCol(t, c)) return;
    await q(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
    log.log(`Stalls: added ${t}.${c}`);
  };
  // Creates the table when missing. If MySQL refuses a foreign key to one of the OLDER tables (type / engine mismatch, errno 150),
  // the table is created without those foreign keys (the stall_* tables keep their own keys) and the reason is logged, so a
  // schema difference can never leave the Stall module without its tables.
  const create = async (t, sql) => {
    if (await hasTable(t)) return;
    try { await q(sql); }
    catch (e) {
      if (!['ER_CANT_CREATE_TABLE', 'ER_FK_INCOMPATIBLE_COLUMNS', 'ER_FK_NO_INDEX_PARENT', 'ER_CANNOT_ADD_FOREIGN'].includes(e.code)) throw e;
      log.error(`Stalls: ${t} - foreign key refused (${e.code}: ${e.sqlMessage || e.message}); creating it without the keys to older tables`);
      const lite = sql.replace(/^\s*CONSTRAINT\s+fk_\w+\s+FOREIGN KEY\s*\([^)]*\)\s*REFERENCES\s+(?!stalls\b|stall_)\w+\s*\([^)]*\),?[ \t]*\r?\n/gm, '').replace(/,(\s*\)\s*ENGINE)/, '$1');
      await q(lite);
    }
    log.log(`Stalls: created ${t}`);
  };
  const TAIL = 'ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci';

  /* ---------- audit trail: the stall actions (only added when audit_logs.action is an ENUM that lacks them) ---------- */
  const [[act]] = await q('SELECT COLUMN_TYPE AS ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, 'audit_logs', 'action']).then((r) => [r[0]]);
  if (act && String(act.ct).startsWith('enum(')) {
    const have = act.ct.slice(5, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    const need = ['ISSUE', 'SALE', 'RETURN', 'CANCEL', 'CLOSE'].filter((x) => !have.includes(x));
    if (need.length) {
      await q(`ALTER TABLE audit_logs MODIFY COLUMN action ENUM(${[...have, ...need].map((x) => `'${x}'`).join(',')}) NOT NULL`);
      log.log(`Stalls: audit_logs.action now allows ${need.join(', ')}`);
    }
  }

  /* ---------- stalls ---------- */
  // company_id: this system has a single company today, so it stays NULL; the API already filters on it (null-safe) for when companies are added
  await create('stalls', `
    CREATE TABLE stalls (
      id                 INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_no           VARCHAR(25)  NOT NULL,
      stall_name         VARCHAR(150) NOT NULL,
      location           VARCHAR(200) NULL,
      stall_date         DATE         NOT NULL,
      responsible_person VARCHAR(100) NULL,
      contact_number     VARCHAR(15)  NULL,
      remarks            VARCHAR(255) NULL,
      status             ENUM('OPEN','PARTIALLY_RETURNED','CLOSED','CANCELLED') NOT NULL DEFAULT 'OPEN',
      company_id         INT UNSIGNED NULL,
      created_by         INT UNSIGNED NOT NULL,
      updated_by         INT UNSIGNED NULL,
      closed_by          INT UNSIGNED NULL,
      closed_at          DATETIME NULL,
      cancelled_by       INT UNSIGNED NULL,
      cancelled_at       DATETIME NULL,
      cancel_reason      VARCHAR(255) NULL,
      created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      UNIQUE KEY uq_stall_no (stall_no),
      KEY idx_stall_status (status, stall_date),
      KEY idx_stall_date (stall_date),
      KEY idx_stall_company (company_id),
      CONSTRAINT fk_stall_user FOREIGN KEY (created_by) REFERENCES users (id)
    ) ${TAIL}`);

  // the company that takes the goods and runs the stall (e.g. RAMC). Added to older databases too.
  await addCol('stalls', 'company_name', 'VARCHAR(150) NULL AFTER stall_no');

  /* ---------- items (what went to the stall) ---------- */
  await create('stall_items', `
    CREATE TABLE stall_items (
      id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_id       INT UNSIGNED NOT NULL,
      product_id     INT UNSIGNED NOT NULL,
      rate_id        INT UNSIGNED NOT NULL,
      batch_id       INT UNSIGNED NULL,
      issued_qty     INT UNSIGNED NOT NULL DEFAULT 0,
      sold_qty       INT UNSIGNED NOT NULL DEFAULT 0,
      returned_qty   INT UNSIGNED NOT NULL DEFAULT 0,
      selling_price  DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      status         ENUM('OPEN','CLOSED','CANCELLED') NOT NULL DEFAULT 'OPEN',
      created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
      KEY idx_sitem_stall (stall_id, status),
      KEY idx_sitem_rate (rate_id),
      KEY idx_sitem_product (product_id),
      KEY idx_sitem_batch (batch_id),
      CONSTRAINT fk_sitem_stall   FOREIGN KEY (stall_id)   REFERENCES stalls (id),
      CONSTRAINT fk_sitem_product FOREIGN KEY (product_id) REFERENCES product_master (id),
      CONSTRAINT fk_sitem_rate    FOREIGN KEY (rate_id)    REFERENCES product_packing_rates (id),
      CONSTRAINT fk_sitem_batch   FOREIGN KEY (batch_id)   REFERENCES batch_master (id),
      CONSTRAINT chk_sitem_qty CHECK (sold_qty + returned_qty <= issued_qty)
    ) ${TAIL}`);

  /* ---------- issue history ---------- */
  await create('stall_issues', `
    CREATE TABLE stall_issues (
      id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_id     INT UNSIGNED NOT NULL,
      issue_date   DATE NOT NULL,
      total_qty    INT UNSIGNED NOT NULL,
      request_key  VARCHAR(64) NULL,
      remarks      VARCHAR(255) NULL,
      created_by   INT UNSIGNED NOT NULL,
      created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_sissue_key (stall_id, request_key),
      KEY idx_sissue_stall (stall_id, issue_date),
      CONSTRAINT fk_sissue_stall FOREIGN KEY (stall_id)   REFERENCES stalls (id),
      CONSTRAINT fk_sissue_user  FOREIGN KEY (created_by) REFERENCES users (id)
    ) ${TAIL}`);

  /* ---------- exact stock lots of every issue (returns go back to these lots) ---------- */
  await create('stall_stock_picks', `
    CREATE TABLE stall_stock_picks (
      id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_item_id  INT UNSIGNED NOT NULL,
      issue_id       INT UNSIGNED NULL,
      stock_lot_id   INT UNSIGNED NOT NULL,
      batch_id       INT UNSIGNED NULL,
      issued_qty     INT UNSIGNED NOT NULL,
      returned_qty   INT UNSIGNED NOT NULL DEFAULT 0,
      unit_cost      DECIMAL(14,4) NOT NULL DEFAULT 0.0000,
      created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      KEY idx_spick_item (stall_item_id),
      KEY idx_spick_issue (issue_id),
      KEY idx_spick_lot (stock_lot_id),
      KEY idx_spick_batch (batch_id),
      CONSTRAINT fk_spick_item  FOREIGN KEY (stall_item_id) REFERENCES stall_items (id),
      CONSTRAINT fk_spick_issue FOREIGN KEY (issue_id)      REFERENCES stall_issues (id),
      CONSTRAINT fk_spick_lot   FOREIGN KEY (stock_lot_id)  REFERENCES finished_goods_stock (id),
      CONSTRAINT chk_spick_qty CHECK (returned_qty <= issued_qty)
    ) ${TAIL}`);

  /* ---------- stall sales (history; many per stall) ---------- */
  await create('stall_sales_entries', `
    CREATE TABLE stall_sales_entries (
      id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_id       INT UNSIGNED NOT NULL,
      stall_item_id  INT UNSIGNED NOT NULL,
      sales_date     DATE NOT NULL,
      sold_qty       INT UNSIGNED NOT NULL,
      selling_price  DECIMAL(14,2) NOT NULL,
      total_amount   DECIMAL(14,2) NOT NULL,
      request_key    VARCHAR(64) NULL,
      remarks        VARCHAR(255) NULL,
      created_by     INT UNSIGNED NOT NULL,
      created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_ssale_key (stall_id, request_key),
      KEY idx_ssale_stall (stall_id, sales_date),
      KEY idx_ssale_item (stall_item_id),
      KEY idx_ssale_date (sales_date),
      CONSTRAINT fk_ssale_stall FOREIGN KEY (stall_id)      REFERENCES stalls (id),
      CONSTRAINT fk_ssale_item  FOREIGN KEY (stall_item_id) REFERENCES stall_items (id),
      CONSTRAINT fk_ssale_user  FOREIGN KEY (created_by)    REFERENCES users (id)
    ) ${TAIL}`);

  // rupees taken off a sales entry: total_amount = sold_qty x selling_price - discount_amount
  await addCol('stall_sales_entries', 'discount_amount', 'DECIMAL(14,2) NOT NULL DEFAULT 0.00 AFTER selling_price');

  /* ---------- stall returns (packets brought back) ---------- */
  await create('stall_returns', `
    CREATE TABLE stall_returns (
      id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_id          INT UNSIGNED NOT NULL,
      return_no         VARCHAR(25) NOT NULL,
      return_date       DATE NOT NULL,
      total_return_qty  INT UNSIGNED NOT NULL,
      request_key       VARCHAR(64) NULL,
      remarks           VARCHAR(255) NULL,
      status            ENUM('POSTED','CANCELLED') NOT NULL DEFAULT 'POSTED',
      created_by        INT UNSIGNED NOT NULL,
      created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_sret_no (return_no),
      UNIQUE KEY uq_sret_key (stall_id, request_key),
      KEY idx_sret_stall (stall_id, return_date),
      CONSTRAINT fk_sret_stall FOREIGN KEY (stall_id)   REFERENCES stalls (id),
      CONSTRAINT fk_sret_user  FOREIGN KEY (created_by) REFERENCES users (id)
    ) ${TAIL}`);
  // one row per product and stock lot the packets went back to
  await create('stall_return_items', `
    CREATE TABLE stall_return_items (
      id             INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      return_id      INT UNSIGNED NOT NULL,
      stall_item_id  INT UNSIGNED NOT NULL,
      pick_id        INT UNSIGNED NOT NULL,
      product_id     INT UNSIGNED NOT NULL,
      rate_id        INT UNSIGNED NOT NULL,
      batch_id       INT UNSIGNED NULL,
      stock_lot_id   INT UNSIGNED NOT NULL,
      return_qty     INT UNSIGNED NOT NULL,
      KEY idx_sretitem_return (return_id),
      KEY idx_sretitem_item (stall_item_id),
      KEY idx_sretitem_lot (stock_lot_id),
      CONSTRAINT fk_sretitem_return FOREIGN KEY (return_id)     REFERENCES stall_returns (id),
      CONSTRAINT fk_sretitem_item   FOREIGN KEY (stall_item_id) REFERENCES stall_items (id),
      CONSTRAINT fk_sretitem_pick   FOREIGN KEY (pick_id)       REFERENCES stall_stock_picks (id),
      CONSTRAINT fk_sretitem_lot    FOREIGN KEY (stock_lot_id)  REFERENCES finished_goods_stock (id)
    ) ${TAIL}`);

  /* ---------- stall payments (money received for the stall's sales; many rows per stall) ---------- */
  // balance = SUM(stall_sales_entries.total_amount) - SUM(stall_payments.amount). Needs no extra permission: it uses stall_sales (create).
  await create('stall_payments', `
    CREATE TABLE stall_payments (
      id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
      stall_id      INT UNSIGNED NOT NULL,
      payment_date  DATE NOT NULL,
      payment_mode  ENUM('CASH','UPI','BANK_TRANSFER','CHEQUE','OTHER') NOT NULL DEFAULT 'CASH',
      amount        DECIMAL(14,2) NOT NULL,
      reference_no  VARCHAR(60) NULL,
      received_by   VARCHAR(100) NULL,
      request_key   VARCHAR(64) NULL,
      remarks       VARCHAR(255) NULL,
      created_by    INT UNSIGNED NOT NULL,
      created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY uq_spay_key (stall_id, request_key),
      KEY idx_spay_stall (stall_id, payment_date),
      CONSTRAINT fk_spay_stall FOREIGN KEY (stall_id)   REFERENCES stalls (id),
      CONSTRAINT fk_spay_user  FOREIGN KEY (created_by) REFERENCES users (id),
      CONSTRAINT chk_spay_amt CHECK (amount > 0)
    ) ${TAIL}`);

  /* ---------- finished goods ledger: which stall a movement belongs to ---------- */
  // txn_type stays INWARD / OUTWARD (the stock card and the sales reports sign their quantities by it);
  // stall_txn_type says why: STALL_ISSUE or STALL_RETURN (a cancelled stall's stock coming back is a STALL_RETURN too).
  await addCol('finished_goods_transactions', 'stall_id', 'INT UNSIGNED NULL');
  await addCol('finished_goods_transactions', 'stall_txn_type', 'VARCHAR(20) NULL');
  await addCol('finished_goods_transactions', 'stall_return_id', 'INT UNSIGNED NULL');
  if (!(await hasIdx('finished_goods_transactions', 'idx_fgt_stall'))) {
    await q('ALTER TABLE finished_goods_transactions ADD INDEX idx_fgt_stall (stall_id, stall_txn_type)');
    log.log('Stalls: added index idx_fgt_stall');
  }

  /* ---------- number series ---------- */
  const year = new Date().getFullYear();
  for (const [code, prefix] of [['STALL', 'STL-'], ['STALL_RETURN', 'SRT-']]) {
    const [r] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', [code, prefix, year]);
    if (r.affectedRows) log.log(`Stalls: number series ${code} (${prefix}${year}-0001)`);
  }

  /* ---------- default rights for Sales Department (existing rows are never changed; Super Admin can change them in Roles) ---------- */
  //                  view create edit delete approve
  const DEFAULTS = {
    stall: [1, 1, 1, 0, 0], stall_issue: [1, 1, 0, 0, 0], stall_sales: [1, 1, 0, 0, 0],
    stall_return: [1, 1, 0, 0, 0], stall_close: [1, 1, 0, 0, 0], stall_report: [1, 0, 0, 0, 0],
  };
  const role = await one("SELECT id FROM roles WHERE role_name = 'Sales Department'");
  if (role) {
    for (const [module, f] of Object.entries(DEFAULTS)) {
      await q('INSERT IGNORE INTO role_permissions (role_id, module, can_view, can_create, can_edit, can_delete, can_approve) VALUES (?,?,?,?,?,?,?)', [role.id, module, ...f]);
    }
  }
};