// Which lab checks a batch needs, taken from the recipe lab tests copied into the batch (lab_snapshot).
// Batches without a snapshot keep their old behaviour.

// after-blending / finished-product tests selected?
async function finalLabNeeded(db, batch) {
  if (!batch.lab_snapshot) return true;
  const need = await require('../services/labSampleService').requiredBlendTests(db, batch.product_id, batch.id);
  const flags = await require('../services/recipeLabService').batchFlags(db, batch.id);
  return need.length > 0 || !!(flags && flags.POST_SENSORY_MOISTURE);
}

async function packTicked(db, batch) {
  const [[r]] = await db.query(
    'SELECT COUNT(*) AS n, SUM(needs_packing = 1 OR needs_packing IS NULL) AS p FROM recipe_details WHERE recipe_id = ?', [batch.recipe_id]);
  return !Number(r.n) || Number(r.p) > 0;
}

// Post-Batch Moisture for materials that did not pass through any process (Filtering / Roasting check their own)
async function assertPostBatchUnprocessed(conn, batchId) {
  const [[b]] = await conn.query('SELECT lab_snapshot FROM batch_master WHERE id = ?', [batchId]);
  if (!b || !b.lab_snapshot) return;
  const [rows] = await conn.query(
    `SELECT DISTINCT bd.material_id FROM batching_details bd WHERE bd.batch_id = ?
        AND NOT EXISTS (SELECT 1 FROM process_sessions s WHERE s.batch_id = bd.batch_id AND s.material_id = bd.material_id AND s.status <> 'CANCELLED')`, [batchId]);
  for (const r of rows) await require('../services/labSampleService').assertPostBatchForMaterial(conn, batchId, r.material_id);
}

module.exports = { finalLabNeeded, packTicked, assertPostBatchUnprocessed };
