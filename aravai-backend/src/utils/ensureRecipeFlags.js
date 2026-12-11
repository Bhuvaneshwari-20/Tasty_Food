const { pool: db } = require('../config/db');

/* Adds the explicit process-path flags to recipe_details. NULL = recipe saved before this change (path is derived from the old fields). */
module.exports = async function ensureRecipeFlags() {
  for (const col of ['needs_roasting', 'needs_grinding', 'needs_packing']) {
    const [r] = await db.query(
      `SELECT COUNT(*) AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'recipe_details' AND COLUMN_NAME = ?`, [col]);
    if (!r[0].c) await db.query(`ALTER TABLE recipe_details ADD COLUMN ${col} TINYINT(1) NULL DEFAULT NULL`);
  }
};