// Recipe-wise production lab tests + purchase Sieve / Bulk Density form. Safe to run on every start (only ADDS what is missing).
//  - lab_test_requirements.stage gets 'RECIPE' (ref_id = recipe_master.id)
//  - batch_master.lab_snapshot        : the recipe's lab tests copied when the batch is created
//  - lab_test_components.ref_code / test_date : Sieve Test reference code (unique) and test date of a purchase Sieve test
//  - one-time seed: a recipe that has no RECIPE rows yet gets the tests it had under the old rules
//    (product flags for after-blending tests, material flags for Pre-Sensory / Post-Batch Moisture), so nothing changes for it.
module.exports = async (pool) => {
  const col = async (table, name) => (await pool.query(
    'SELECT COLUMN_TYPE AS t FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? AND COLUMN_NAME = ?', [table, name]))[0][0];
  const addColumn = async (table, name, def) => { if (!(await col(table, name))) await pool.query(`ALTER TABLE ${table} ADD COLUMN ${name} ${def}`); };

  const st = await col('lab_test_requirements', 'stage');
  if (st && !/'RECIPE'/.test(st.t)) {
    await pool.query("ALTER TABLE lab_test_requirements MODIFY stage ENUM('RAW_MATERIAL','FINISHED_PRODUCT','RECIPE') NOT NULL");
  }
  await addColumn('batch_master', 'lab_snapshot', 'LONGTEXT NULL');
  await addColumn('lab_test_components', 'ref_code', 'VARCHAR(30) NULL');
  await addColumn('lab_test_components', 'test_date', 'DATE NULL');
  const [[ix]] = await pool.query(
    "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'lab_test_components' AND INDEX_NAME = 'uq_ltc_ref'");
  if (!Number(ix.n)) await pool.query('ALTER TABLE lab_test_components ADD UNIQUE KEY uq_ltc_ref (ref_code)');

  // ---- one-time seed of recipes that were made before recipe-wise tests ----
  const CODES = ['PRE_SENSORY', 'PRE_SENSORY_MOISTURE', 'POST_SENSORY', 'POST_SENSORY_MOISTURE', 'POST_BATCH_MOISTURE',
    'MOISTURE', 'SIEVE', 'BULK_DENSITY', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'];
  const FP = ['MOISTURE', 'POST_SENSORY', 'SIEVE', 'BULK_DENSITY', 'COLOUR', 'HEAT', 'CURCUMIN', 'PIPERINE'];
  const [recipes] = await pool.query(
    `SELECT r.id, r.product_id FROM recipe_master r
      WHERE NOT EXISTS (SELECT 1 FROM lab_test_requirements q WHERE q.stage = 'RECIPE' AND q.ref_id = r.id)`);
  for (const r of recipes) {
    const flags = Object.fromEntries(CODES.map((c) => [c, 0]));
    const [fp] = await pool.query("SELECT test_type FROM lab_test_requirements WHERE stage = 'FINISHED_PRODUCT' AND ref_id = ? AND is_required = 1", [r.product_id]);
    fp.forEach((x) => { if (FP.includes(x.test_type)) flags[x.test_type] = 1; });
    const [rm] = await pool.query(
      `SELECT DISTINCT q.test_type FROM recipe_details d JOIN lab_test_requirements q ON q.stage = 'RAW_MATERIAL' AND q.ref_id = d.material_id AND q.is_required = 1
        WHERE d.recipe_id = ? AND q.test_type IN ('PRE_SENSORY','POST_BATCH_MOISTURE')`, [r.id]);
    rm.forEach((x) => { flags[x.test_type] = 1; });
    if (flags.PRE_SENSORY) flags.PRE_SENSORY_MOISTURE = 1;   // the old pre-sensory PASS always needed the moisture weights
    for (const c of CODES) {
      await pool.query("INSERT IGNORE INTO lab_test_requirements (stage, ref_id, test_type, is_required) VALUES ('RECIPE', ?, ?, ?)", [r.id, c, flags[c]]);
    }
    console.log(`Recipe lab tests: recipe ${r.id} set from the old settings (${CODES.filter((c) => flags[c]).join(', ') || 'none'})`);
  }
};
