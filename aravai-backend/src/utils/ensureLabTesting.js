// Lab Testing: configuration, test attempts, results, finished-product QC status.
// Runs at start-up, only adds what is missing (safe to run many times).
module.exports = async function ensureLabTesting(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const q = (sql, args) => pool.query(sql, args);
  const one = async (sql, args) => (await q(sql, args))[0][0];
  const hasTable = async (t) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t])).n) > 0;
  const hasCol = async (t, c) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c])).n) > 0;

  // FIRST: Packing, Finished Goods, Sales dashboard / report all read these batch_master columns.
  // They are added before the lab_* tables, so a problem creating a lab table can never leave them missing.
  /* ---------- Finished-product QC status on the batch (separate from raw QC) ---------- */
  if (!(await hasCol('batch_master', 'fp_qc_status'))) {
    // Added as LEGACY_APPROVED so every batch that exists today stays sellable,
    // then the default is switched so new batches start as NOT_STARTED.
    await q(`ALTER TABLE batch_master ADD COLUMN fp_qc_status
      ENUM('NOT_STARTED','PENDING','APPROVED','PARTIAL','REJECTED','HOLD','LEGACY_APPROVED') NOT NULL DEFAULT 'LEGACY_APPROVED'`);
    await q(`ALTER TABLE batch_master ALTER COLUMN fp_qc_status SET DEFAULT 'NOT_STARTED'`);
    log.log('Lab: added batch_master.fp_qc_status (existing batches = LEGACY_APPROVED)');
  }
  const bcols = [
    ['fp_qc_approved_kg', 'DECIMAL(14,3) NULL'],
    ['fp_qc_by', 'INT UNSIGNED NULL'],
    ['fp_qc_at', 'DATETIME NULL'],
    ['fp_qc_remarks', 'VARCHAR(255) NULL'],
  ];
  for (const [c, def] of bcols) {
    if (!(await hasCol('batch_master', c))) { await q(`ALTER TABLE batch_master ADD COLUMN ${c} ${def}`); log.log(`Lab: added batch_master.${c}`); }
  }
  /* ---------- Configuration (nothing hardcoded) ---------- */
  if (!(await hasTable('lab_test_configs'))) {
    await q(`
      CREATE TABLE lab_test_configs (
        id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        stage           ENUM('RAW_MATERIAL','FINISHED_PRODUCT') NOT NULL,
        ref_id          INT UNSIGNED NOT NULL,            -- materials.id (RAW_MATERIAL) or product id (FINISHED_PRODUCT)
        is_required     TINYINT(1) NOT NULL DEFAULT 1,
        sample_weight_g DECIMAL(10,3) NULL,
        temperature_c   DECIMAL(6,2)  NULL,
        duration_min    DECIMAL(8,2)  NULL,
        notes           VARCHAR(255) NULL,
        is_active       TINYINT(1) NOT NULL DEFAULT 1,
        created_by      INT UNSIGNED NULL,
        created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_labcfg (stage, ref_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_test_configs');
  }
  if (!(await hasTable('lab_test_parameters'))) {
    await q(`
      CREATE TABLE lab_test_parameters (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        config_id   INT UNSIGNED NOT NULL,
        name        VARCHAR(100) NOT NULL,
        unit        VARCHAR(20)  NULL,
        target_value DECIMAL(14,4) NULL,
        min_value   DECIMAL(14,4) NULL,
        max_value   DECIMAL(14,4) NULL,
        sort_order  SMALLINT NOT NULL DEFAULT 0,
        is_active   TINYINT(1) NOT NULL DEFAULT 1,
        KEY idx_labparam_cfg (config_id),
        CONSTRAINT fk_labparam_cfg FOREIGN KEY (config_id) REFERENCES lab_test_configs (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_test_parameters');
  }

  /* ---------- Test attempts (one row per attempt, never edited after retest) ---------- */
  if (!(await hasTable('lab_tests'))) {
    await q(`
      CREATE TABLE lab_tests (
        id              INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_no         VARCHAR(25) NOT NULL,
        stage           ENUM('RAW_MATERIAL','FINISHED_PRODUCT') NOT NULL,
        root_test_id    INT UNSIGNED NULL,                 -- first attempt of this chain
        attempt_no      SMALLINT UNSIGNED NOT NULL DEFAULT 1,
        is_current      TINYINT(1) NOT NULL DEFAULT 1,     -- 0 once a retest replaces it
        -- raw material links
        material_id     INT UNSIGNED NULL,
        po_id           INT UNSIGNED NULL,
        po_detail_id    INT UNSIGNED NULL,
        -- finished product links
        product_id      INT UNSIGNED NULL,
        batch_id        INT UNSIGNED NULL,
        blending_id     INT UNSIGNED NULL,
        recipe_name     VARCHAR(150) NULL,
        output_weight   DECIMAL(14,3) NULL,
        -- test data (copied from config at request time, editable per test)
        tested_qty      DECIMAL(14,3) NULL,                -- qty covered by this test
        sample_weight_g DECIMAL(10,3) NULL,
        temperature_c   DECIMAL(6,2)  NULL,
        started_at      DATETIME NULL,
        ended_at        DATETIME NULL,
        duration_min    DECIMAL(8,2) NULL,
        observations    VARCHAR(500) NULL,
        result          ENUM('PENDING','PASS','FAIL','HOLD','RETEST_REQUIRED') NOT NULL DEFAULT 'PENDING',
        tested_by       INT UNSIGNED NULL,
        approved_by     INT UNSIGNED NULL,
        approved_at     DATETIME NULL,
        qc_approved_qty DECIMAL(14,3) NULL,
        qc_remarks      VARCHAR(255) NULL,
        -- duplicate guard: 'FP-<batch_id>' while current; NULL when superseded
        active_key      VARCHAR(60) NULL,
        created_by      INT UNSIGNED NULL,
        created_at      TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_labtest_no (test_no),
        UNIQUE KEY uq_labtest_active (active_key),
        KEY idx_labtest_po (po_id, po_detail_id),
        KEY idx_labtest_batch (batch_id),
        KEY idx_labtest_root (root_test_id),
        CONSTRAINT fk_labtest_material FOREIGN KEY (material_id) REFERENCES materials (id),
        CONSTRAINT fk_labtest_po       FOREIGN KEY (po_id)       REFERENCES purchase_order_master (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_tests');
  }
  if (!(await hasTable('lab_test_results'))) {
    await q(`
      CREATE TABLE lab_test_results (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_id      INT UNSIGNED NOT NULL,
        parameter_id INT UNSIGNED NULL,
        name         VARCHAR(100) NOT NULL,
        unit         VARCHAR(20)  NULL,
        target_value DECIMAL(14,4) NULL,
        min_value    DECIMAL(14,4) NULL,
        max_value    DECIMAL(14,4) NULL,
        actual_value DECIMAL(14,4) NULL,
        is_ok        TINYINT(1) NULL,
        KEY idx_labres_test (test_id),
        CONSTRAINT fk_labres_test FOREIGN KEY (test_id) REFERENCES lab_tests (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_test_results');
  }

  /* ---------- Added with the engine ---------- */
  if (!(await hasCol('lab_tests', 'consumed_qty'))) {
    await q('ALTER TABLE lab_tests ADD COLUMN consumed_qty DECIMAL(14,3) NOT NULL DEFAULT 0.000 AFTER tested_qty');
    log.log('Lab: added lab_tests.consumed_qty');
  }
  // batch_master.current_stage must accept LAB_TESTING (only when it is an ENUM; VARCHAR needs nothing)
  const st = await one(
    `SELECT COLUMN_TYPE AS ct, IS_NULLABLE AS nl, COLUMN_DEFAULT AS df FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'batch_master' AND COLUMN_NAME = 'current_stage'`, [db]);
  if (st && String(st.ct).toLowerCase().startsWith('enum(') && !String(st.ct).includes("'LAB_TESTING'")) {
    const vals = String(st.ct).slice(5, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    const at = vals.indexOf('PACKING');
    vals.splice(at >= 0 ? at : vals.length, 0, 'LAB_TESTING');
    await q(`ALTER TABLE batch_master MODIFY COLUMN current_stage ENUM(${vals.map((x) => `'${x}'`).join(',')}) ${st.nl === 'NO' ? 'NOT NULL' : 'NULL'}${st.df != null ? ` DEFAULT '${st.df}'` : ''}`);
    log.log('Lab: batch_master.current_stage now allows LAB_TESTING');
  }
    /* ---------- Raw material QC on GRN lines (Phase 2) ---------- */
  if (!(await hasCol('grn_details', 'lab_test_id'))) {
    await q('ALTER TABLE grn_details ADD COLUMN lab_test_id INT UNSIGNED NULL');
    await q('ALTER TABLE grn_details ADD KEY idx_grnd_labtest (lab_test_id)');
    await q('ALTER TABLE grn_details ADD CONSTRAINT fk_grnd_labtest FOREIGN KEY (lab_test_id) REFERENCES lab_tests (id)');
    log.log('Lab: added grn_details.lab_test_id');
  }
  if (!(await hasCol('grn_details', 'raw_qc_status'))) {
    // existing GRN lines were stocked at receipt: NOT_REQUIRED means "no pre-GRN QC step", stock already posted
    await q("ALTER TABLE grn_details ADD COLUMN raw_qc_status ENUM('NOT_REQUIRED','PENDING','APPROVED','PARTIAL','REJECTED') NOT NULL DEFAULT 'NOT_REQUIRED'");
    log.log('Lab: added grn_details.raw_qc_status (existing lines = NOT_REQUIRED)');
  }
  for (const [c, def] of [['qc_approved_qty', 'DECIMAL(14,3) NULL'], ['qc_by', 'INT UNSIGNED NULL'], ['qc_at', 'DATETIME NULL'], ['qc_remarks', 'VARCHAR(255) NULL']]) {
    if (!(await hasCol('grn_details', c))) { await q(`ALTER TABLE grn_details ADD COLUMN ${c} ${def}`); log.log(`Lab: added grn_details.${c}`); }
  }
  /* ---------- Number series ---------- */
  const year = new Date().getFullYear();
  const [r] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', ['LABTEST', 'LAB-', year]);
  if (r.affectedRows) log.log(`Lab: number series LABTEST (LAB-${year}-0001)`);
};