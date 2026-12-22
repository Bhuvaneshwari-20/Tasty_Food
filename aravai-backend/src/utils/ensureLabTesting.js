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
  
    /* ---------- Pre-batching lab test: stock lots, plans, usage ---------- */
  let lotsNew = false;
  if (!(await hasTable('stock_lots'))) {
    await q(`
      CREATE TABLE stock_lots (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        material_id   INT UNSIGNED NOT NULL,
        source        ENUM('GRN','OPENING','MANUAL') NOT NULL,
        grn_detail_id INT UNSIGNED NULL,
        lot_no        VARCHAR(40) NOT NULL,
        initial_qty   DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        remaining_qty DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        status        ENUM('ACTIVE','CLOSED') NOT NULL DEFAULT 'ACTIVE',
        po_approved   TINYINT(1) NOT NULL DEFAULT 0,
        lab_test_id   INT UNSIGNED NULL,
        invalid_reason VARCHAR(255) NULL,
        created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_lot_no (lot_no),
        UNIQUE KEY uq_lot_grn (grn_detail_id),
        KEY idx_lot_mat (material_id, status, id),
        CONSTRAINT fk_lot_material FOREIGN KEY (material_id) REFERENCES materials (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    lotsNew = true;
    log.log('Lab: created stock_lots');
  }
  if (!(await hasTable('prebatch_plans'))) {
    await q(`
      CREATE TABLE prebatch_plans (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        plan_no     VARCHAR(25) NOT NULL,
        product_id  INT UNSIGNED NOT NULL,
        recipe_id   INT UNSIGNED NULL,
        status      ENUM('OPEN','USED','CANCELLED') NOT NULL DEFAULT 'OPEN',
        batch_id    INT UNSIGNED NULL,
        notes       VARCHAR(255) NULL,
        created_by  INT UNSIGNED NOT NULL,
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pbp_no (plan_no),
        UNIQUE KEY uq_pbp_batch (batch_id),
        KEY idx_pbp_status (status, id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await q(`
      CREATE TABLE prebatch_plan_items (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        plan_id     INT UNSIGNED NOT NULL,
        material_id INT UNSIGNED NOT NULL,
        required_kg DECIMAL(14,3) NOT NULL,
        UNIQUE KEY uq_pbi (plan_id, material_id),
        CONSTRAINT fk_pbi_plan FOREIGN KEY (plan_id) REFERENCES prebatch_plans (id) ON DELETE CASCADE,
        CONSTRAINT fk_pbi_material FOREIGN KEY (material_id) REFERENCES materials (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    await q(`
      CREATE TABLE prebatch_allocations (
        id      INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        item_id INT UNSIGNED NOT NULL,
        lot_id  INT UNSIGNED NOT NULL,
        qty     DECIMAL(14,3) NOT NULL,
        UNIQUE KEY uq_pba (item_id, lot_id),
        CONSTRAINT fk_pba_item FOREIGN KEY (item_id) REFERENCES prebatch_plan_items (id) ON DELETE CASCADE,
        CONSTRAINT fk_pba_lot  FOREIGN KEY (lot_id)  REFERENCES stock_lots (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created prebatch_plans / items / allocations');
  }
  if (!(await hasTable('batch_lot_usage'))) {
    await q(`
      CREATE TABLE batch_lot_usage (
        id                INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        batch_id          INT UNSIGNED NOT NULL,
        batching_detail_id INT UNSIGNED NULL,
        material_id       INT UNSIGNED NOT NULL,
        stock_lot_id      INT UNSIGNED NOT NULL,
        qty               DECIMAL(14,3) NOT NULL,
        returned_qty      DECIMAL(14,3) NOT NULL DEFAULT 0.000,
        lab_test_id       INT UNSIGNED NULL,
        approval_basis    ENUM('PO_TEST','PRE_BATCH') NOT NULL,
        stock_txn_id      BIGINT UNSIGNED NULL,
        created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_blu_batch (batch_id, material_id),
        KEY idx_blu_lot (stock_lot_id),
        CONSTRAINT fk_blu_lot FOREIGN KEY (stock_lot_id) REFERENCES stock_lots (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created batch_lot_usage');
  }
  // lab_tests: PRE_BATCH stage + lot / plan link
  const stg = await one("SELECT COLUMN_TYPE AS ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'lab_tests' AND COLUMN_NAME = 'stage'", [db]);
  if (stg && !String(stg.ct).includes("'PRE_BATCH'")) {
    await q("ALTER TABLE lab_tests MODIFY COLUMN stage ENUM('RAW_MATERIAL','FINISHED_PRODUCT','PRE_BATCH') NOT NULL");
    log.log('Lab: lab_tests.stage now allows PRE_BATCH');
  }
  if (!(await hasCol('lab_tests', 'lot_id'))) {
    await q('ALTER TABLE lab_tests ADD COLUMN lot_id INT UNSIGNED NULL, ADD COLUMN plan_id INT UNSIGNED NULL, ADD KEY idx_labtest_lot (lot_id)');
    await q('ALTER TABLE lab_tests ADD CONSTRAINT fk_labtest_lot FOREIGN KEY (lot_id) REFERENCES stock_lots (id)');
    log.log('Lab: added lab_tests.lot_id / plan_id');
  }
  if (!(await hasCol('batch_master', 'prebatch_plan_id'))) {
    await q('ALTER TABLE batch_master ADD COLUMN prebatch_plan_id INT UNSIGNED NULL');
    log.log('Lab: added batch_master.prebatch_plan_id');
  }
  // Existing stock -> lots (only once). Newest GRN lines hold the stock still in hand (oldest was used first), the rest is OPENING.
  if (lotsNew) {
    const [mats] = await q('SELECT id, current_stock FROM materials WHERE current_stock > 0');
    for (const m of mats) {
      let left = Number(m.current_stock);
      const [lines] = await q(
        `SELECT d.id, d.accepted_qty, d.lab_test_id, d.raw_qc_status, g.grn_no FROM grn_details d JOIN grn_master g ON g.id = d.grn_id
          WHERE d.material_id = ? AND g.status = 'POSTED' AND d.stock_txn_id IS NOT NULL ORDER BY d.id DESC`, [m.id]);
      for (const l of lines) {
        if (left <= 0.0005) break;
        const take = Math.min(left, Number(l.accepted_qty));
        const ok = l.lab_test_id && ['APPROVED', 'PARTIAL'].includes(l.raw_qc_status) ? 1 : 0;
        await q("INSERT INTO stock_lots (material_id, source, grn_detail_id, lot_no, initial_qty, remaining_qty, po_approved, lab_test_id) VALUES (?, 'GRN', ?, ?, ?, ?, ?, ?)",
          [m.id, l.id, `${l.grn_no}-${l.id}`, l.accepted_qty, take, ok, ok ? l.lab_test_id : null]);
        left = Math.round((left - take) * 1000) / 1000;
      }
      if (left > 0.0005) {
        await q("INSERT INTO stock_lots (material_id, source, lot_no, initial_qty, remaining_qty) VALUES (?, 'OPENING', ?, ?, ?)", [m.id, `OPEN-${m.id}`, left, left]);
      }
    }
    log.log(`Lab: stock lots created for ${mats.length} materials`);
  }
  {
    const [r2] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', ['PREBATCH', 'PBP-', new Date().getFullYear()]);
    if (r2.affectedRows) log.log('Lab: number series PREBATCH');
  }
    /* ---------- Pre-batch lab sample consumption ---------- */
  const addEnumValue = async (t, c, val) => {
    const r = await one('SELECT COLUMN_TYPE AS ct, IS_NULLABLE AS nl, COLUMN_DEFAULT AS df FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c]);
    if (!r || !/^enum\(/i.test(r.ct) || r.ct.includes(`'${val}'`)) return;   // VARCHAR / already there: nothing to do
    const vals = r.ct.slice(5, -1).split(',').map((x) => x.trim().replace(/^'|'$/g, ''));
    vals.push(val);
    const df = r.df == null ? null : String(r.df).replace(/^'|'$/g, '');
    await q(`ALTER TABLE ${t} MODIFY COLUMN ${c} ENUM(${vals.map((x) => `'${x}'`).join(',')}) ${r.nl === 'NO' ? 'NOT NULL' : 'NULL'}${df != null && df !== 'NULL' ? ` DEFAULT '${df}'` : ''}`);
    log.log(`Lab: ${t}.${c} now allows ${val}`);
  };
  await addEnumValue('material_stock_transactions', 'txn_type', 'LAB_SAMPLE_CONSUMPTION');
  await addEnumValue('material_stock_transactions', 'reference_type', 'LAB_SAMPLE');
  await addEnumValue('material_stock_transactions', 'issue_type', 'SAMPLE');

  if (!(await hasCol('prebatch_plan_items', 'sample_qty'))) {
    await q("ALTER TABLE prebatch_plan_items ADD COLUMN sample_qty DECIMAL(14,3) NULL, ADD COLUMN sample_unit ENUM('GRAM','KG') NULL");
    log.log('Lab: added prebatch_plan_items.sample_qty / sample_unit');
  }
  if (!(await hasCol('prebatch_allocations', 'sample_qty'))) {
    await q('ALTER TABLE prebatch_allocations ADD COLUMN sample_qty DECIMAL(14,3) NOT NULL DEFAULT 0.000'); // stock unit, already taken out of the lot as lab sample
    log.log('Lab: added prebatch_allocations.sample_qty');
  }
  if (!(await hasTable('prebatch_samples'))) {
    await q(`
      CREATE TABLE prebatch_samples (
        id            INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        plan_id       INT UNSIGNED NOT NULL,
        item_id       INT UNSIGNED NOT NULL,
        alloc_id      INT UNSIGNED NULL,
        lot_id        INT UNSIGNED NOT NULL,
        material_id   INT UNSIGNED NOT NULL,
        root_test_id  INT UNSIGNED NOT NULL,            -- one sample per test chain: retests reuse it
        lab_test_id   INT UNSIGNED NOT NULL,            -- test that was current when the sample was confirmed
        sample_qty    DECIMAL(14,3) NOT NULL,           -- as entered
        sample_unit   ENUM('GRAM','KG') NOT NULL,
        stock_qty     DECIMAL(14,3) NOT NULL,           -- in the material stock unit
        stock_txn_id  BIGINT UNSIGNED NULL,
        status        ENUM('COLLECTED') NOT NULL DEFAULT 'COLLECTED',
        collected_by  INT UNSIGNED NOT NULL,
        collected_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_pbs_root (root_test_id),
        KEY idx_pbs_plan (plan_id),
        KEY idx_pbs_lot (lot_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created prebatch_samples');
  }
    // one sample per test ATTEMPT (lab_test_id), not per chain: a retest takes a new sample. Index changes only, no rows touched.
  const hasIdx = async (t, n) => Number((await one('SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME = ?', [db, t, n])).n) > 0;
  if (!(await hasIdx('prebatch_samples', 'uq_pbs_test'))) {
    await q('ALTER TABLE prebatch_samples ADD UNIQUE KEY uq_pbs_test (lab_test_id)');
    log.log('Lab: prebatch_samples unique per test attempt');
  }
  if (await hasIdx('prebatch_samples', 'uq_pbs_root')) {
    await q('ALTER TABLE prebatch_samples DROP INDEX uq_pbs_root, ADD KEY idx_pbs_root (root_test_id)');
    log.log('Lab: prebatch_samples uq_pbs_root replaced by a plain index');
  }
    /* ---------- Post-batching lab sample (after Batching, before Filtering / Roasting) ---------- */
  const stg2 = await one("SELECT COLUMN_TYPE AS ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'lab_tests' AND COLUMN_NAME = 'stage'", [db]);
  if (stg2 && !String(stg2.ct).includes("'POST_BATCH'")) {
    await q("ALTER TABLE lab_tests MODIFY COLUMN stage ENUM('RAW_MATERIAL','FINISHED_PRODUCT','PRE_BATCH','POST_BATCH') NOT NULL");
    log.log('Lab: lab_tests.stage now allows POST_BATCH');
  }
  if (!(await hasCol('lab_tests', 'batching_detail_id'))) {
    await q('ALTER TABLE lab_tests ADD COLUMN batching_detail_id INT UNSIGNED NULL, ADD KEY idx_labtest_bd (batching_detail_id)');
    log.log('Lab: added lab_tests.batching_detail_id');
  }
  if (!(await hasCol('batch_master', 'lab_gate'))) {
    await q('ALTER TABLE batch_master ADD COLUMN lab_gate TINYINT(1) NOT NULL DEFAULT 0'); // existing batches = 0 (not blocked)
    log.log('Lab: added batch_master.lab_gate');
  }
  if (!(await hasTable('batch_sample_ledger'))) {
    await q(`
      CREATE TABLE batch_sample_ledger (
        id                 INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        batch_id           INT UNSIGNED NOT NULL,
        batching_detail_id INT UNSIGNED NOT NULL,
        material_id        INT UNSIGNED NOT NULL,
        batched_qty_kg     DECIMAL(14,3) NOT NULL,
        sample_qty         DECIMAL(14,3) NOT NULL,
        sample_unit        ENUM('GRAM','KG') NOT NULL,
        sample_kg          DECIMAL(14,3) NOT NULL,
        remaining_kg       DECIMAL(14,3) NOT NULL,
        source_lots        VARCHAR(255) NULL,
        lab_test_id        INT UNSIGNED NULL,
        collected_by       INT UNSIGNED NOT NULL,
        collected_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_bsl_detail (batching_detail_id),
        KEY idx_bsl_batch (batch_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created batch_sample_ledger');
  }

  /* ---------- Stage-wise sample testing ---------- */
  const stg3 = await one("SELECT COLUMN_TYPE AS ct FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'lab_tests' AND COLUMN_NAME = 'stage'", [db]);
  if (stg3 && !String(stg3.ct).includes("'SAMPLE'")) {
    await q("ALTER TABLE lab_tests MODIFY COLUMN stage ENUM('RAW_MATERIAL','FINISHED_PRODUCT','PRE_BATCH','POST_BATCH','SAMPLE') NOT NULL");
    log.log('Lab: lab_tests.stage now allows SAMPLE');
  }
  for (const [c, def] of [['sample_id', 'INT UNSIGNED NULL'], ['test_type', "VARCHAR(20) NULL"], ['inputs_json', 'JSON NULL'], ['results_json', 'JSON NULL'],
    // pre-batch moisture check: empty container weight + sample weight, total = tare + sample
    ['tare_weight_g', 'DECIMAL(10,3) NULL'], ['total_weight_g', 'DECIMAL(10,3) NULL'],
    // weight of dish + sample after the oven, and moisture % = (total - final) / sample x 100
    ['final_weight_g', 'DECIMAL(10,3) NULL'], ['moisture_pct', 'DECIMAL(8,2) NULL']]) {
    if (!(await hasCol('lab_tests', c))) { await q(`ALTER TABLE lab_tests ADD COLUMN ${c} ${def}`); log.log(`Lab: added lab_tests.${c}`); }
  }
  if (!(await hasTable('lab_samples'))) {
    await q(`
      CREATE TABLE lab_samples (
        id                 INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        sample_no          VARCHAR(25) NOT NULL,
        stage              ENUM('PURCHASE','POST_BATCH','POST_BLEND') NOT NULL,
        grn_detail_id      INT UNSIGNED NULL,
        batching_detail_id INT UNSIGNED NULL,
        blending_id        INT UNSIGNED NULL,
        batch_id           INT UNSIGNED NULL,
        material_id        INT UNSIGNED NULL,
        product_id         INT UNSIGNED NULL,
        sample_qty_g       DECIMAL(12,3) NOT NULL,
        collected_by       INT UNSIGNED NOT NULL,
        collected_at       DATETIME NOT NULL,
        remarks            VARCHAR(255) NULL,
        created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ls_no (sample_no),
        KEY idx_ls_stage (stage, id),
        KEY idx_ls_grn (grn_detail_id), KEY idx_ls_bd (batching_detail_id), KEY idx_ls_blend (blending_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_samples');
  }
  if (!(await hasTable('lab_sample_consumption'))) {
    await q(`
      CREATE TABLE lab_sample_consumption (
        id                 INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        sample_id          INT UNSIGNED NOT NULL,
        lab_test_id        INT UNSIGNED NOT NULL,            -- one consumption per test attempt: the duplicate guard
        stage              ENUM('PURCHASE','POST_BATCH','POST_BLEND') NOT NULL,
        material_id        INT UNSIGNED NULL,
        batch_id           INT UNSIGNED NULL,
        batching_detail_id INT UNSIGNED NULL,
        blending_id        INT UNSIGNED NULL,
        grn_detail_id      INT UNSIGNED NULL,
        sample_g           DECIMAL(12,3) NOT NULL,
        qty_kg             DECIMAL(14,6) NOT NULL,
        stock_txn_id       BIGINT UNSIGNED NULL,
        status             ENUM('POSTED','NETTED') NOT NULL DEFAULT 'POSTED',  -- NETTED = taken off at Final QC stock posting
        created_by         INT UNSIGNED NOT NULL,
        created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uq_lsc_test (lab_test_id),
        KEY idx_lsc_sample (sample_id), KEY idx_lsc_bd (batching_detail_id), KEY idx_lsc_grn (grn_detail_id), KEY idx_lsc_batch (batch_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_sample_consumption');
  }
  {
    const [r3s] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', ['LABSAMPLE', 'SMP-', new Date().getFullYear()]);
    if (r3s.affectedRows) log.log('Lab: number series LABSAMPLE');
  }
    const widen = async (t, c) => {
    const col = await one("SELECT NUMERIC_SCALE AS s, IS_NULLABLE AS nl, COLUMN_DEFAULT AS df, EXTRA AS ex FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ? AND DATA_TYPE = 'decimal'", [db, t, c]);
    if (!col || Number(col.s) >= 6 || /(VIRTUAL|STORED) GENERATED/i.test(col.ex)) return;
    const df = col.df == null || col.df === 'NULL' ? '' : ` DEFAULT ${Number(String(col.df).replace(/'/g, ''))}`;
    await q(`ALTER TABLE ${t} MODIFY COLUMN ${c} DECIMAL(18,6) ${col.nl === 'NO' ? 'NOT NULL' : 'NULL'}${df}`);
    log.log(`Lab: ${t}.${c} -> DECIMAL(18,6)`);
  };
  for (const [t, cols] of [
    ['materials', ['current_stock']],
    ['material_stock_transactions', ['opening_stock', 'inward_qty', 'total_qty', 'despatch_qty', 'closing_stock']],
    ['stock_lots', ['initial_qty', 'remaining_qty']],
    ['batch_master', ['current_output_kg']],
    ['lab_tests', ['output_weight', 'tested_qty']],
  ]) for (const c of cols) await widen(t, c);
    /* ---------- Test requirements per material / product (admin toggles; single source of truth) ---------- */
  // stage RAW_MATERIAL    : PURCHASE_MOISTURE, POST_BATCH_MOISTURE, PRE_SENSORY
  // stage FINISHED_PRODUCT: MOISTURE, POST_SENSORY, SIEVE, BULK_DENSITY, COLOUR, HEAT, CURCUMIN, PIPERINE
  // No row = NOT required. is_required = 0 is an explicit "off" set by an admin.
  let reqNew = false;
  if (!(await hasTable('lab_test_requirements'))) {
    await q(`
      CREATE TABLE lab_test_requirements (
        id          INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        stage       ENUM('RAW_MATERIAL','FINISHED_PRODUCT') NOT NULL,
        ref_id      INT UNSIGNED NOT NULL,             -- materials.id or product_master.id
        test_type   VARCHAR(30) NOT NULL,
        is_required TINYINT(1) NOT NULL DEFAULT 0,
        updated_by  INT UNSIGNED NULL,
        created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_labreq (stage, ref_id, test_type),
        KEY idx_labreq_ref (stage, ref_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    reqNew = true;
    log.log('Lab: created lab_test_requirements');
  }
  // Seed ONLY when the table is created now, so an admin's later changes are never overwritten at start-up.
  // The seed copies today's behaviour, so nothing starts passing or failing differently on day one.
  if (reqNew) {
    // Materials: PURCHASE_MOISTURE from the existing config flag
    await q(`INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required)
             SELECT 'RAW_MATERIAL', ref_id, 'PURCHASE_MOISTURE', 1 FROM lab_test_configs
              WHERE stage = 'RAW_MATERIAL' AND is_required = 1 AND is_active = 1`);
    // Materials: PRE_SENSORY on for every active material except Salt
    await q(`INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required)
             SELECT 'RAW_MATERIAL', id, 'PRE_SENSORY', 1 FROM materials
              WHERE is_active = 1 AND material_name NOT REGEXP '^salt|uppu'`);
    // Materials: POST_BATCH_MOISTURE only if the old .env switch was on (otherwise that gate was off, keep it off)
    if (String(process.env.LAB_POSTBATCH_REQUIRED || '').toLowerCase() === 'true') {
      await q(`INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required)
               SELECT 'RAW_MATERIAL', id, 'POST_BATCH_MOISTURE', 1 FROM materials
                WHERE is_active = 1 AND material_name NOT REGEXP '^salt|uppu'`);
    }
    // Products: today every blended batch needs Moisture, Cooking (= POST_SENSORY), Sieve and ASTA colour
    for (const code of ['MOISTURE', 'POST_SENSORY', 'SIEVE', 'COLOUR']) {
      await q(`INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required)
               SELECT 'FINISHED_PRODUCT', id, ?, 1 FROM product_master`, [code]);
    }
    // Products: product-specific tests, seeded once from today's name rules. An admin must review these.
    for (const [code, re] of [['HEAT', 'chilli|chili|milagai'], ['CURCUMIN', 'turmeric|manjal'], ['PIPERINE', 'pepper|milagu']]) {
      await q(`INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required)
               SELECT 'FINISHED_PRODUCT', id, ?, 1 FROM product_master WHERE product_name REGEXP ?`, [code, re]);
    }
    log.log('Lab: lab_test_requirements seeded from current behaviour (review HEAT / CURCUMIN / PIPERINE rows)');
  }
    /* ---------- Purchase lab test selection (material-wise available / default tests, one result per selected test) ---------- */
  if (!(await hasCol('lab_tests', 'test_mode'))) {
    await q('ALTER TABLE lab_tests ADD COLUMN test_mode VARCHAR(10) NULL, ADD COLUMN selected_tests JSON NULL');   // NULL test_mode = old single-form test
    log.log('Lab: added lab_tests.test_mode / selected_tests');
  }
  let lmtNew = false;
  if (!(await hasTable('lab_material_tests'))) {
    await q(`
      CREATE TABLE lab_material_tests (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        material_id  INT UNSIGNED NOT NULL,
        test_code    VARCHAR(20) NOT NULL,
        is_available TINYINT(1) NOT NULL DEFAULT 1,
        is_default   TINYINT(1) NOT NULL DEFAULT 0,
        updated_by   INT UNSIGNED NULL,
        created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_lmt (material_id, test_code),
        CONSTRAINT fk_lmt_material FOREIGN KEY (material_id) REFERENCES materials (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    lmtNew = true;
    log.log('Lab: created lab_material_tests');
  }
  if (lmtNew) {   // seeded once from today's names. Admin reviews it in Lab Test Configuration.
    for (const [re, codes] of [
      ['turmeric|tumeric|manjal', ['MOISTURE', 'CURCUMIN', 'COLOUR', 'SIEVE']],
      ['pepper|milagu', ['MOISTURE', 'PIPERINE', 'HEAT']],
      ['chilli|chili|milagai', ['HEAT']],
    ]) {
      for (const code of codes) {
        await q(`INSERT IGNORE INTO lab_material_tests (material_id, test_code, is_available, is_default)
                 SELECT id, ?, 1, 1 FROM materials WHERE is_active = 1 AND material_name REGEXP ?`, [code, re]);
      }
    }
    log.log('Lab: lab_material_tests seeded (Turmeric / Pepper / Chilli defaults). Review them in Lab Test Configuration');
  }
  if (!(await hasTable('lab_test_components'))) {
    await q(`
      CREATE TABLE lab_test_components (
        id           INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_id      INT UNSIGNED NOT NULL,
        test_code    VARCHAR(20) NOT NULL,
        result       ENUM('PENDING','PASS','FAIL') NOT NULL DEFAULT 'PENDING',
        inputs_json  JSON NULL,
        results_json JSON NULL,
        observations VARCHAR(500) NULL,
        tested_by    INT UNSIGNED NULL,
        created_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at   TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uq_ltc (test_id, test_code),
        CONSTRAINT fk_ltc_test FOREIGN KEY (test_id) REFERENCES lab_tests (id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab: created lab_test_components');
  }

    if (!(await hasCol('lab_tests', 'actual_material_code'))) {
    await q('ALTER TABLE lab_tests ADD COLUMN actual_material_code VARCHAR(30) NULL');   // manual code of this PO line's test (the Material Master code is only a suggestion)
    log.log('Lab: added lab_tests.actual_material_code');
  }
  /* ---------- Number series ---------- */
  const year = new Date().getFullYear();
  const [r] = await q('INSERT IGNORE INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length) VALUES (?,?,?,0,4)', ['LABTEST', 'LAB-', year]);
  if (r.affectedRows) log.log(`Lab: number series LABTEST (LAB-${year}-0001)`);
};