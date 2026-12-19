// Lab approval workflow (per-test rights, Submit for Approval, approval history). Runs at start-up, only ADDS what is missing.
//   role_permissions / user_permissions.can_reject   the new Reject right (approve and reject are given separately)
//   lab_tests.submit_state   NULL = test created before this change (old behaviour: a PASS waits for approval)
//                            'DRAFT' = saved, not yet sent | 'SUBMITTED' = waiting in the approval queue
//   lab_tests.submitted_by / submitted_at
//   prebatch_plans.lab_mode  NULL = old plan (one combined pre-sensory test per lot) | 'SPLIT' = separate Cooking + Moisture tests
//   lab_test_events          who entered / edited / submitted / approved / rejected / retested, and when
//   app_migrations           one-time steps (so a later change by the admin is never overwritten at start-up)
module.exports = async function ensureLabApproval(pool, log = console) {
  const q = (sql, a) => pool.query(sql, a);
  const [[{ db }]] = await q('SELECT DATABASE() AS db');
  const hasCol = async (t, c) => {
    const [[r]] = await q('SELECT COUNT(*) AS n FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?', [db, t, c]);
    return Number(r.n) > 0;
  };
  const hasTable = async (t) => {
    const [[r]] = await q('SELECT COUNT(*) AS n FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?', [db, t]);
    return Number(r.n) > 0;
  };

  for (const t of ['role_permissions', 'user_permissions']) {
    if ((await hasTable(t)) && !(await hasCol(t, 'can_reject'))) {
      await q(`ALTER TABLE ${t} ADD COLUMN can_reject TINYINT(1) NOT NULL DEFAULT 0 AFTER can_approve`);
      log.log(`Lab approval: added ${t}.can_reject`);
    }
  }
  for (const [c, def] of [['submit_state', 'VARCHAR(10) NULL'], ['submitted_by', 'INT UNSIGNED NULL'], ['submitted_at', 'DATETIME NULL']]) {
    if (!(await hasCol('lab_tests', c))) { await q(`ALTER TABLE lab_tests ADD COLUMN ${c} ${def}`); log.log(`Lab approval: added lab_tests.${c}`); }
  }
  try { await q('ALTER TABLE lab_tests ADD INDEX idx_labtest_queue (submit_state, approved_at, is_current)'); } catch (e) { if (e.code !== 'ER_DUP_KEYNAME') throw e; }
  if ((await hasTable('prebatch_plans')) && !(await hasCol('prebatch_plans', 'lab_mode'))) {
    await q('ALTER TABLE prebatch_plans ADD COLUMN lab_mode VARCHAR(10) NULL');   // existing plans stay NULL = old combined test
    log.log('Lab approval: added prebatch_plans.lab_mode');
  }
  if (!(await hasTable('lab_test_events'))) {
    await q(`
      CREATE TABLE lab_test_events (
        id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        test_id      INT UNSIGNED NOT NULL,
        root_test_id INT UNSIGNED NULL,
        action       VARCHAR(20) NOT NULL,            -- ENTERED / EDITED / SUBMITTED / RESUBMITTED / APPROVED / REJECTED / RETEST
        result       VARCHAR(20) NULL,
        remarks      VARCHAR(255) NULL,
        user_id      INT UNSIGNED NOT NULL,
        created_at   DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
        KEY idx_lte_root (root_test_id, id),
        KEY idx_lte_test (test_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);
    log.log('Lab approval: created lab_test_events');
  }
  await q(`CREATE TABLE IF NOT EXISTS app_migrations (
      name VARCHAR(80) NOT NULL PRIMARY KEY, done_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`);

  // ONE TIME: people keep exactly what they could do yesterday. Lab Testing (lab_test) rights become Enter / Edit of every lab test,
  // and the old QC approver right (qc:approve) becomes Approve + Reject of every lab test. The admin then splits them per test in User & Access.
  const [done] = await q("SELECT name FROM app_migrations WHERE name = 'lab_modules_v1'");
  if (!done.length) {
    const LAB = ['lab_raw', 'lab_pre_cooking', 'lab_pre_moisture', 'lab_post_batch_moisture', 'lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'];
    for (const [t, key] of [['role_permissions', 'role_id'], ['user_permissions', 'user_id']]) {
      if (!(await hasTable(t))) continue;
      const [rows] = await q(`SELECT ${key} AS k, module, can_view, can_create, can_edit, can_approve FROM ${t} WHERE module IN ('lab_test', 'qc')`);
      const by = new Map();
      for (const r of rows) {
        const x = by.get(r.k) || { view: 0, create: 0, edit: 0, approve: 0 };
        if (Number(r.can_view)) x.view = 1;
        if (r.module === 'lab_test') { if (Number(r.can_create)) x.create = 1; if (Number(r.can_edit)) x.edit = 1; }
        if (r.module === 'qc' && Number(r.can_approve)) x.approve = 1;
        by.set(r.k, x);
      }
      for (const [k, x] of by) {
        if (!(x.view || x.create || x.edit || x.approve)) continue;
        for (const m of LAB) {
          await q(`INSERT IGNORE INTO ${t} (${key}, module, can_view, can_create, can_edit, can_delete, can_approve, can_reject) VALUES (?,?,?,?,?,0,?,?)`,
            [k, m, 1, x.create, x.edit, x.approve, x.approve]);
        }
      }
      // the Pre Sensory plan screen was never in User & Access: anyone with Lab Testing keeps using it
      for (const [k, x] of by) {
        if (!(x.view || x.create)) continue;
        await q(`INSERT IGNORE INTO ${t} (${key}, module, can_view, can_create, can_edit, can_delete, can_approve, can_reject) VALUES (?, 'prebatch', 1, ?, ?, 0, 0, 0)`, [k, x.create, x.edit]);
      }
    }
    await q("INSERT IGNORE INTO app_migrations (name) VALUES ('lab_modules_v1')");
    log.log('Lab approval: per-test lab rights copied from Lab Testing / QC rights (review them in User & Access)');
  }
};
