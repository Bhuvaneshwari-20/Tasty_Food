// Recipe versions + MATERIAL number series (folded from migrations/2026-11-18_recipe_versions.sql).
// Runs once at server start-up, safe to run any number of times. It only ADDS.
//   recipe_master UNIQUE (product_id, version_no)  one product can never have two rows with the same version number.
//        Added only when the existing data has no duplicates; otherwise a warning is logged and nothing is changed.
//   document_sequences 'MATERIAL'                  material codes MAT-0001 ...; inserted only when missing,
//        continuing after the highest existing MAT- code.
module.exports = async function ensureRecipeVersions(pool, log = console) {
  const [[{ db }]] = await pool.query('SELECT DATABASE() AS db');
  const [[{ n }]] = await pool.query(
    "SELECT COUNT(*) AS n FROM information_schema.STATISTICS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = 'recipe_master' AND INDEX_NAME = 'uq_recipe_product_version'", [db]);
  if (!Number(n)) {
    const [dups] = await pool.query(
      'SELECT product_id, version_no, COUNT(*) AS c FROM recipe_master GROUP BY product_id, version_no HAVING COUNT(*) > 1 LIMIT 10');
    if (dups.length) {
      log.warn(`WARNING: recipe_master has duplicate (product_id, version_no) rows, unique key uq_recipe_product_version NOT added: ${
        dups.map((d) => `product ${d.product_id} v${d.version_no} x${d.c}`).join(', ')}`);
    } else {
      await pool.query('ALTER TABLE recipe_master ADD UNIQUE KEY uq_recipe_product_version (product_id, version_no)');
      log.log('Recipe versions: added recipe_master unique key (product_id, version_no)');
    }
  }
  const [r] = await pool.query(
    `INSERT INTO document_sequences (series_code, prefix, year_scope, last_number, pad_length)
     SELECT 'MATERIAL', 'MAT-', NULL,
            COALESCE((SELECT MAX(CAST(SUBSTRING(material_code, 5) AS UNSIGNED)) FROM materials WHERE material_code REGEXP '^MAT-[0-9]+$'), 0), 4
      WHERE NOT EXISTS (SELECT 1 FROM document_sequences WHERE series_code = 'MATERIAL')`);
  if (r.affectedRows) log.log('Recipe versions: added the MATERIAL number series');
};
