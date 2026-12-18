// Production (batch-wise) lab tests are configured per RECIPE (Recipe Management), not in Material Master.
//   Storage : lab_test_requirements, stage = 'RECIPE', ref_id = recipe_master.id, one row per test code.
//   Batch   : batchService.start copies the recipe's flags into batch_master.lab_snapshot (JSON). Every gate of that batch reads
//             the snapshot, so a later change of the recipe never changes an existing batch. A batch without a snapshot
//             (made before this change) keeps the old rules (product / material flags) - see legacy() below.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');

// code -> [label, group, hint]
const TESTS = {
  PRE_SENSORY: ['Pre-Sensory Test', 'SENSORY', 'Cooking / sensory check of the raw material sample before Batching'],
  POST_SENSORY: ['Post-Sensory Test', 'SENSORY', 'Cooking / sensory check of the after-blending sample'],
  PRE_SENSORY_MOISTURE: ['Pre-Sensory Moisture Test', 'MOISTURE', 'Moisture of the pre-sensory sample (needed before its PASS)'],
  POST_SENSORY_MOISTURE: ['Post-Sensory Moisture Test', 'MOISTURE', 'Moisture recorded with the post-sensory (cooking) test'],
  POST_BATCH_MOISTURE: ['Post-Batch Moisture Test', 'MOISTURE', 'Moisture of every material after Batching, before Filtering / Roasting'],
  MOISTURE: ['After-Blending Moisture Test', 'AFTER_BLENDING', 'Moisture of the blended product before Packing'],
  SIEVE: ['Sieve Test', 'AFTER_BLENDING', ''],
  BULK_DENSITY: ['Bulk Density', 'AFTER_BLENDING', ''],
  COLOUR: ['ASTA Colour Test', 'AFTER_BLENDING', ''],
  HEAT: ['Heat Test', 'AFTER_BLENDING', ''],
  CURCUMIN: ['Curcumin Test', 'AFTER_BLENDING', ''],
  PIPERINE: ['Piperine Test', 'AFTER_BLENDING', ''],
};
const CODES = Object.keys(TESTS);
const GROUPS = [['SENSORY', 'Sensory Tests'], ['MOISTURE', 'Moisture Tests'], ['AFTER_BLENDING', 'After-Blending Quality Tests']];
// after-blending sample tests (lab_samples POST_BLEND) <- recipe code
const BLEND_TESTS = { COOKING: 'POST_SENSORY', MOISTURE: 'MOISTURE', SIEVE: 'SIEVE', BULK_DENSITY: 'BULK_DENSITY', COLOUR: 'COLOUR', HEAT: 'HEAT', CURCUMIN: 'CURCUMIN', PIPERINE: 'PIPERINE' };

const empty = () => Object.fromEntries(CODES.map((c) => [c, false]));
const flagOf = (x, label) => {
  if ([true, 1, '1', 'true'].includes(x)) return true;
  if ([false, 0, '0', 'false'].includes(x)) return false;
  throw new AppError(`${label} must be true or false`);
};

async function flagsOf(db, recipeId) {
  const out = empty();
  if (!recipeId) return out;
  const [rows] = await db.query("SELECT test_type, is_required FROM lab_test_requirements WHERE stage = 'RECIPE' AND ref_id = ?", [recipeId]);
  rows.forEach((r) => { if (r.test_type in out) out[r.test_type] = Number(r.is_required) === 1; });
  return out;
}

const describe = (flags) => ({
  tests: flags,
  groups: GROUPS.map(([key, label]) => ({ key, label,
    tests: CODES.filter((c) => TESTS[c][1] === key).map((c) => ({ code: c, label: TESTS[c][0], hint: TESTS[c][2], required: !!flags[c] })) })),
});

async function get(recipeIdRaw, db = pool) {
  const id = v.toId(recipeIdRaw, 'recipe');
  const [[r]] = await db.query('SELECT r.id, r.recipe_no, r.version_no, r.product_id, p.product_name FROM recipe_master r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?', [id]);
  if (!r) throw new AppError('Recipe not found', 404);
  return { recipe_id: r.id, recipe_no: r.recipe_no, version_no: r.version_no, product_id: r.product_id, product_name: r.product_name, ...describe(await flagsOf(db, id)) };
}

async function writeFlags(conn, recipeId, flags, userId) {
  for (const c of CODES) {
    if (flags[c] === undefined) continue;
    await conn.query(
      `INSERT INTO lab_test_requirements (stage, ref_id, test_type, is_required, updated_by) VALUES ('RECIPE', ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE is_required = VALUES(is_required), updated_by = VALUES(updated_by)`, [recipeId, c, flags[c] ? 1 : 0, userId || null]);
  }
}

// PUT /recipes/:id/lab-tests  { tests: { PRE_SENSORY: true, ... } }  -> applies to batches created from now on
async function set(recipeIdRaw, body, userId, ip) {
  const id = v.toId(recipeIdRaw, 'recipe');
  const input = body && body.tests;
  if (!input || typeof input !== 'object' || Array.isArray(input) || !Object.keys(input).length) throw new AppError('Send the lab tests to change');
  const next = {};
  for (const [k, val] of Object.entries(input)) {
    const code = String(k).toUpperCase();
    if (!TESTS[code]) throw new AppError(`${k} is not a recipe lab test`);
    next[code] = flagOf(val, TESTS[code][0]);
  }
  if (next.PRE_SENSORY_MOISTURE && next.PRE_SENSORY === false) throw new AppError('Pre-Sensory Moisture needs the Pre-Sensory Test');
  return withTransaction(async (conn) => {
    const [[r]] = await conn.query('SELECT id, product_id FROM recipe_master WHERE id = ? FOR UPDATE', [id]);
    if (!r) throw new AppError('Recipe not found', 404);
    const before = await flagsOf(conn, id);
    const merged = { ...before, ...next };
    if (merged.PRE_SENSORY_MOISTURE && !merged.PRE_SENSORY) throw new AppError('Pre-Sensory Moisture needs the Pre-Sensory Test');
    if (merged.POST_SENSORY_MOISTURE && !merged.POST_SENSORY) throw new AppError('Post-Sensory Moisture needs the Post-Sensory Test');
    await writeFlags(conn, id, next, userId);
    const after = await flagsOf(conn, id);
    await audit({ userId, action: 'UPDATE', table: 'lab_test_requirements', recordId: id, oldValues: { stage: 'RECIPE', ...before }, newValues: { stage: 'RECIPE', ...after }, ip }, conn);
    return get(id, conn);
  });
}

// a new recipe version keeps the lab tests of the version it was made from
async function copy(conn, fromId, toId, userId) {
  if (!fromId || !toId) return;
  await writeFlags(conn, toId, await flagsOf(conn, fromId), userId);
}

// what a batch is created with (stored in batch_master.lab_snapshot)
async function snapshotFor(conn, recipeId) {
  const f = await flagsOf(conn, recipeId);
  return { recipe_id: recipeId, taken_at: new Date().toISOString(), ...Object.fromEntries(CODES.map((c) => [c, f[c] ? 1 : 0])) };
}

const parse = (x) => { if (!x) return null; if (typeof x === 'object') return x; try { return JSON.parse(x); } catch (e) { return null; } };

// flags of a batch: its snapshot, or null for a batch made before recipe-wise tests (callers then use the old rules)
async function batchFlags(db, batchId) {
  if (!batchId) return null;
  const [[b]] = await db.query('SELECT lab_snapshot FROM batch_master WHERE id = ?', [batchId]);
  const s = b && parse(b.lab_snapshot);
  return s ? Object.fromEntries(CODES.map((c) => [c, Number(s[c]) === 1])) : null;
}

// after-blending sample tests a batch needs (COOKING, MOISTURE, SIEVE ...). null = old batch (no snapshot).
async function blendTestsOfBatch(db, batchId) {
  const f = await batchFlags(db, batchId);
  if (!f) return null;
  return Object.keys(BLEND_TESTS).filter((t) => f[BLEND_TESTS[t]]);
}

// readable list for screens: [{ code, label, group }]
const listOf = (flags) => (flags ? CODES.filter((c) => flags[c]).map((c) => ({ code: c, label: TESTS[c][0], group: TESTS[c][1] })) : null);

module.exports = { TESTS, CODES, GROUPS, BLEND_TESTS, flagsOf, get, set, copy, snapshotFor, batchFlags, blendTestsOfBatch, listOf, parse, describe };
