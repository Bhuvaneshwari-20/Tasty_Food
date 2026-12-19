// Direct Packing (purchased, lab-approved material packed straight into Finished Goods: PO -> GRN -> Raw Material Lab Test -> Approval -> Direct Packing).
// Start-up, only ADDS what is missing. Nothing existing is changed.
//   direct_pack_materials  which material may be packed directly, and as which product (nothing is eligible until an admin adds it)
//   direct_packings        every direct packing: pack size, packs, quantity used, lot / GRN / PO / lab test traceability, stock + FG links
//   document_sequences     DPK- numbers
//   material_stock_transactions.reference_type  + DIRECT_PACK (when it is an ENUM)
module.exports = async function ensureDirectPacking(pool, log = console) {
  const q = (sql, a) => pool.query(sql, a);
  const [[{ db }]] = await q('SELECT DATABASE() AS db');
  const hasTable = async (t) => { const [[r]] = await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t]); return Number(r.n) > 0; };

  if (!(await hasTable('direct_pack_materials'))) {
    await q(`
      CREATE TABLE direct_pack_materials (
        material_id INT UNSIGNED NOT NULL PRIMARY KEY,
        product_id  INT UNSIGNED NOT NULL,
        is_active   TINYINT(1) NOT NULL DEFAULT 1,
        updated_by  INT UNSIGNED NULL,
        updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        KEY idx_dpm_product (product_id),
        CONSTRAINT fk_dpm_material FOREIGN KEY (material_id) REFERENCES materials (id),
        CONSTRAINT fk_dpm_product FOREIGN KEY (product_id) REFERENCES product_master (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Direct packing: created direct_pack_materials');
  }
  if (!(await hasTable('direct_packings'))) {
    await q(`
      CREATE TABLE direct_packings (
        id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        pack_no         VARCHAR(40) NOT NULL,
        pack_date       DATE NOT NULL,
        material_id     INT UNSIGNED NOT NULL,
        product_id      INT UNSIGNED NOT NULL,
        packing_rate_id INT UNSIGNED NOT NULL,
        stock_lot_id    INT UNSIGNED NOT NULL,
        grn_detail_id   INT UNSIGNED NULL,
        grn_no          VARCHAR(40) NULL,
        po_id           INT UNSIGNED NULL,
        po_number       VARCHAR(60) NULL,
        lab_test_id     INT UNSIGNED NULL,
        lab_test_no     VARCHAR(40) NULL,
        lab_ref_codes   VARCHAR(255) NULL,
        pack_weight_g   DECIMAL(12,3) NOT NULL,
        total_packs     INT UNSIGNED NOT NULL,
        rejected_packs  INT UNSIGNED NOT NULL DEFAULT 0,
        accepted_packs  INT UNSIGNED NOT NULL,
        qty_used        DECIMAL(14,3) NOT NULL,
        stock_unit      VARCHAR(20) NOT NULL,
        stock_txn_id    INT UNSIGNED NULL,
        fg_stock_id     INT UNSIGNED NULL,
        unit_cost       DECIMAL(14,4) NULL,
        cover_material_id INT UNSIGNED NULL,
        cover_pcs_used  INT UNSIGNED NULL,
        status          ENUM('COMPLETED','CANCELLED') NOT NULL DEFAULT 'COMPLETED',
        request_key     VARCHAR(64) NULL,
        remarks         VARCHAR(255) NULL,
        created_by      INT UNSIGNED NOT NULL,
        created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_dp_no (pack_no),
        UNIQUE KEY uq_dp_request (request_key),
        KEY idx_dp_lot (stock_lot_id),
        KEY idx_dp_material (material_id, pack_date),
        CONSTRAINT fk_dp_material FOREIGN KEY (material_id) REFERENCES materials (id),
        CONSTRAINT fk_dp_product FOREIGN KEY (product_id) REFERENCES product_master (id),
        CONSTRAINT fk_dp_rate FOREIGN KEY (packing_rate_id) REFERENCES product_packing_rates (id),
        CONSTRAINT fk_dp_lot FOREIGN KEY (stock_lot_id) REFERENCES stock_lots (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Direct packing: created direct_packings');
  }
  await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', ['DPACK', 'DPK-', new Date().getFullYear()]);

  const [[col]] = await q("SELECT COLUMN_TYPE AS ct, IS_NULLABLE AS nl, COLUMN_DEFAULT AS df FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'material_stock_transactions' AND COLUMN_NAME = 'reference_type'", [db]);
  if (col && /^enum\(/i.test(col.ct) && !col.ct.includes("'DIRECT_PACK'")) {
    const vals = col.ct.slice(5, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    vals.push('DIRECT_PACK');
    const df = col.df == null ? null : String(col.df).replace(/^'|'$/g, '');
    await q(`ALTER TABLE material_stock_transactions MODIFY COLUMN reference_type ENUM(${vals.map((x) => `'${x}'`).join(',')}) ${col.nl === 'NO' ? 'NOT NULL' : 'NULL'}${df != null && df !== 'NULL' ? ` DEFAULT '${df}'` : ''}`);
    log.log('Direct packing: material_stock_transactions.reference_type now allows DIRECT_PACK');
  }

  // ONE TIME: whoever can use Packing may use Direct Packing (same people pack). Configuring materials needs Edit. Admin can change it later.
  await q(`CREATE TABLE IF NOT EXISTS app_migrations (name VARCHAR(80) NOT NULL PRIMARY KEY, done_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
  const [done] = await q("SELECT name FROM app_migrations WHERE name = 'direct_packing_v1'");
  if (!done.length) {
    for (const [t, key] of [['role_permissions', 'role_id'], ['user_permissions', 'user_id']]) {
      if (!(await hasTable(t))) continue;
      const [rows] = await q(`SELECT ${key} AS k, can_view, can_create, can_edit FROM ${t} WHERE module = 'packing'`);
      for (const r of rows) {
        if (!(Number(r.can_view) || Number(r.can_create))) continue;
        await q(`INSERT IGNORE INTO ${t} (${key}, module, can_view, can_create, can_edit, can_delete, can_approve${await hasCol(t, 'can_reject') ? ', can_reject' : ''}) VALUES (?, 'direct_packing', 1, ?, ?, 0, 0${await hasCol(t, 'can_reject') ? ', 0' : ''})`,
          [r.k, Number(r.can_create) ? 1 : 0, Number(r.can_edit) ? 1 : 0]);
      }
    }
    await q("INSERT IGNORE INTO app_migrations (name) VALUES ('direct_packing_v1')");
  }
  async function hasCol(t, c) { const [[r]] = await q('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c]); return Number(r.n) > 0; }
};
