const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');

const shape = (r) => ({ ...r, is_active: !!r.is_active });

/*
 * Processing configuration of a recipe material (set in Recipe Management, read by batches):
 *   FILTER_ONLY  = Filtering Only
 *   FILTER_ROAST = Filtering + Roasting
 *   ROAST_ONLY   = Roasting Only
 * needs_filtering is kept in sync (true for FILTER_ONLY and FILTER_ROAST) so existing Filtering / New Batch code keeps working.
 * Old rows without process_type fall back to the old flag.
 */
const PROC = ['FILTER_ONLY', 'FILTER_ROAST', 'ROAST_ONLY'];
const PROC_LABEL = { FILTER_ONLY: 'Filtering Only', FILTER_ROAST: 'Filtering + Roasting', ROAST_ONLY: 'Roasting Only' };
const asFlag = (x) => [true, 'true', 1, '1'].includes(x);
const procFrom = (row) => (PROC.includes(row.process_type) ? row.process_type : (Number(row.needs_filtering) === 1 ? 'FILTER_ROAST' : 'ROAST_ONLY'));
// needs_blending: 1 = Blending ticked (default, old behaviour: Blending follows Grinding), 0 = not ticked
const blendFlag = (i) => Number(i.needs_blending) !== 0;
const withFlag = (i) => { const p = procFrom(i); return { ...i, process_type: p, needs_filtering: p !== 'ROAST_ONLY', needs_blending: blendFlag(i), flow: flowFrom(i) }; };

/*
 * Process path of a material = exactly the steps that are ticked in Recipe Management, nothing else:
 *   F Filtering, R Roasting, G Grinding, B Blending, P Packing. Any combination is allowed and nothing is added automatically.
 * Stored in recipe_details: needs_filtering (F), needs_roasting (R), needs_grinding (G), needs_blending (B), needs_packing (P).
 * Rows saved before this change have needs_roasting / needs_grinding / needs_packing = NULL: their path is worked out from the old fields
 * (old rule: Grinding follows unless "Only Filtering", and Packing is always last).
 * process_type / roast_type are still written (derived from the path) so older code that reads them keeps working.
 */
const flagOf = (x) => (x === null || x === undefined ? null : (x === true || Number(x) === 1));
function flowFrom(row) {
  const p = procFrom(row);
  const roastOld = row.roast_type || (p === 'FILTER_ONLY' ? null : 'ROAST_ONLY');   // old rule
  if (row.needs_packing !== null && row.needs_packing !== undefined) {              // saved with an explicit path
    return { F: p !== 'ROAST_ONLY', R: !!flagOf(row.needs_roasting), G: !!flagOf(row.needs_grinding), B: blendFlag(row), P: !!flagOf(row.needs_packing) };
  }
  return { F: p !== 'ROAST_ONLY', R: !!roastOld && roastOld !== 'FILTER_ONLY', G: roastOld !== 'FILTER_ONLY', B: blendFlag(row), P: true };
}
const FLOW_LABEL = { F: 'Filtering', R: 'Roasting', G: 'Grinding', B: 'Blending', P: 'Packing' };
const flowText = (f) => ['F', 'R', 'G', 'B', 'P'].filter((k) => f[k]).map((k) => FLOW_LABEL[k]).join(' > ') || 'None';
const flowOf = (i) => i.flow || flowFrom(i);

// One incoming ingredient -> everything that is stored for it. `old` = the same material in the version it is changed from.
function normItem(x, old) {
  const obj = x && typeof x === 'object';
  const sent = (k) => obj && x[k] !== undefined;
  const hasFlags = ['needs_roasting', 'needs_grinding', 'needs_packing'].some(sent);
  const hasOld = ['process_type', 'needs_filtering', 'roast_type', 'needs_blending'].some(sent);
  if (hasFlags) {
    const o = old ? flowOf(old) : { F: false, R: false, G: false, B: false, P: false };
    const pick = (k, key, dflt) => (sent(key) ? asFlag(x[key]) : dflt);
    const f = { F: pick('F', 'needs_filtering', o.F), R: pick('R', 'needs_roasting', o.R), G: pick('G', 'needs_grinding', o.G),
      B: pick('B', 'needs_blending', o.B), P: pick('P', 'needs_packing', o.P) };
   
    return {
      process_type: f.F ? (f.R ? 'FILTER_ROAST' : 'FILTER_ONLY') : 'ROAST_ONLY',
      roast_type: f.R ? 'ROAST_ONLY' : (f.F && !f.G && !f.B && f.P ? 'FILTER_ONLY' : null),   // FILTER_ONLY only for the old "Filtering -> Packing" path
      needs_blending: f.B ? 1 : 0, flow: f,
    };
  }
  if (old && !hasOld) {   // nothing about the path sent: keep what the material had
    return { process_type: procFrom(old), roast_type: old.roast_type || null, needs_blending: blendFlag(old) ? 1 : 0, flow: flowOf(old) };
  }
  const proc = readProc(x, old);   // old client: the old fields decide
  const roast = readRoast(x, old);
  checkRoast(proc, roast);
  const blend = fixBlend(roast, readBlend(x, old));
  return { process_type: proc, roast_type: roast, needs_blending: blend,
    flow: flowFrom({ process_type: proc, roast_type: roast, needs_blending: blend, needs_filtering: proc !== 'ROAST_ONLY' ? 1 : 0 }) };
}

/*
 * Roasting option of a filtered material (roast_type), chosen in Recipe Management. It decides where the batch goes after Filtering:
 *   ROAST_ONLY / ROAST_PARTNER = roast it            -> Roasting -> Grinding -> (Blending) -> Packing
 *   NULL (None)                = no roasting         -> Grinding -> (Blending) -> Packing
 *   FILTER_ONLY (Only Filtering)                     -> straight to Packing
 * Blending is optional (needs_blending) and only possible when the material is ground.
 */
const ROAST_TYPES = ['ROAST_ONLY', 'ROAST_PARTNER', 'FILTER_ONLY'];
const ROAST_LABEL = { ROAST_ONLY: 'Only Roasting', ROAST_PARTNER: 'Roasting with Partner', FILTER_ONLY: 'Only Filtering' };
const roastName = (r) => ROAST_LABEL[r] || 'None';
// roast_type of one incoming ingredient: the sent value (null = None), else the old value, else None
function readRoast(x, old) {
  if (x && typeof x === 'object' && x.roast_type !== undefined) {
    if (x.roast_type === null || x.roast_type === '') return null;
    if (!ROAST_TYPES.includes(x.roast_type)) throw new AppError('Invalid roasting option. Use ROAST_ONLY, ROAST_PARTNER or FILTER_ONLY');
    return x.roast_type;
  }
  return old ? (old.roast_type || null) : null;
}
// Only Filtering needs Filtering to be ticked
const checkRoast = (proc, roast) => {
  if (roast === 'FILTER_ONLY' && proc !== 'FILTER_ONLY') throw new AppError('Only Filtering needs Filtering to be ticked and no roasting');
};


// Blending checkbox of one incoming ingredient: the sent value, else the old value, else ticked (1)
function readBlend(x, old) {
  if (x && typeof x === 'object' && x.needs_blending !== undefined) return asFlag(x.needs_blending) ? 1 : 0;
  return old ? (blendFlag(old) ? 1 : 0) : 1;
}
// Only Filtering goes straight to Packing, so it has no Blending. Its flag is simply stored as 0.
const fixBlend = (roast, blend) => (roast === 'FILTER_ONLY' ? 0 : blend);

// process of one incoming ingredient: process_type, else the old needs_filtering flag, else the old value, else Roasting Only
function readProc(x, old) {
  if (x && typeof x === 'object') {
    if (x.process_type !== undefined && x.process_type !== null && x.process_type !== '') {
      if (!PROC.includes(x.process_type)) throw new AppError('Invalid processing option. Use FILTER_ONLY, FILTER_ROAST or ROAST_ONLY');
      return x.process_type;
    }
    if (x.needs_filtering !== undefined) return asFlag(x.needs_filtering) ? 'FILTER_ROAST' : 'ROAST_ONLY';
  }
  return old ? old.process_type : 'ROAST_ONLY';
}

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'recipe id');
  const [rows] = await db.query(
    `SELECT r.*, p.product_code, p.product_name, u.full_name AS created_by_name
     FROM recipe_master r JOIN product_master p ON p.id = r.product_id LEFT JOIN users u ON u.id = r.created_by WHERE r.id = ?`, [id]);
  if (!rows.length) throw new AppError('Recipe not found', 404);
  const [ing] = await db.query(
    `SELECT d.id, d.material_id, m.material_code, m.material_name, m.unit, d.quantity_kg, d.percentage, d.needs_filtering, d.process_type, d.roast_type, d.needs_blending,
            d.needs_roasting, d.needs_grinding, d.needs_packing, m.current_stock, m.default_filter_stages
     FROM recipe_details d JOIN materials m ON m.id = d.material_id WHERE d.recipe_id = ? ORDER BY d.id`, [id]);
  return { ...shape(rows[0]), ingredients: ing.map(withFlag) };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  if (q.product_id) { where.push('r.product_id = ?'); args.push(v.toId(q.product_id, 'product')); }
  if (q.active === 'true') where.push('r.is_active = 1');
  else if (q.active === 'false') where.push('r.is_active = 0');
  const search = v.clean(q.search);
  if (search) { where.push('(r.recipe_no LIKE ? OR p.product_name LIKE ?)'); args.push(`%${search}%`, `%${search}%`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total FROM recipe_master r JOIN product_master p ON p.id = r.product_id ${w}`, args);
  const [rows] = await pool.query(
    `SELECT r.*, p.product_code, p.product_name, u.full_name AS created_by_name,
            (SELECT COUNT(*) FROM recipe_details d WHERE d.recipe_id = r.id) AS ingredient_count
     FROM recipe_master r JOIN product_master p ON p.id = r.product_id LEFT JOIN users u ON u.id = r.created_by ${w}
     ORDER BY p.product_name, r.version_no DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  return { items: rows.map(shape), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1) };
}

/*
 * Recipe versions
 * A recipe is the product + the list of materials used (+ how each one is processed). A recipe row is NEVER edited after it is saved.
 * Every change (material added / removed / quantity changed / processing changed) saves a NEW row in recipe_master with
 * version_no + 1 and a full copy of the materials; the older rows stay exactly as they were, switched off.
 * Batches keep the recipe_id they were created with, so an old batch always shows its own recipe version.
 * Who changed it and when = created_by / created_at of that version row. What changed is also written to `remarks`.
 */
const SCHEMA_QTY = { max: 999999999, decimals: 3 };

// RCP-2026-0001 -> RCP-2026-0001-V2, -V3 ... (recipe_no is unique, the first version keeps the plain number)
const rootNo = (no) => String(no).replace(/-V\d+$/, '');

function diffIngredients(before, after) {
  const b = new Map(before.map((i) => [i.material_id, i]));
  const a = new Map(after.map((i) => [i.material_id, i]));
  const added = []; const removed = []; const qty = []; const process = []; const roast = []; const blend = []; const flow = [];
  a.forEach((i, id) => {
    const o = b.get(id);
    if (!o) added.push(i.material_name);
    else {
      if (Number(o.quantity_kg || 0) !== Number(i.quantity_kg || 0)) qty.push(`${i.material_name} ${Number(o.quantity_kg || 0)} -> ${Number(i.quantity_kg || 0)} kg`);
      const ofl = flowText(flowOf(o)); const nfl = flowText(flowOf(i));
      if (ofl !== nfl) flow.push(`${i.material_name} ${ofl} -> ${nfl}`);
      else {
        const op = procFrom(o); const np = procFrom(i);
        if (op !== np) process.push(`${i.material_name} ${PROC_LABEL[op]} -> ${PROC_LABEL[np]}`);
        if ((o.roast_type || null) !== (i.roast_type || null)) roast.push(`${i.material_name} ${roastName(o.roast_type)} -> ${roastName(i.roast_type)}`);
        if (blendFlag(o) !== blendFlag(i)) blend.push(`${i.material_name} ${blendFlag(o) ? 'Yes' : 'No'} -> ${blendFlag(i) ? 'Yes' : 'No'}`);
      }
    }
  });
  b.forEach((i, id) => { if (!a.has(id)) removed.push(i.material_name); });
  return { added, removed, qty, process, roast, blend, flow };
}

const summary = (d) => {
  const parts = [];
  if (d.added.length) parts.push(`Added: ${d.added.join(', ')}`);
  if (d.removed.length) parts.push(`Removed: ${d.removed.join(', ')}`);
  if (d.qty.length) parts.push(`Qty: ${d.qty.join(', ')}`);
  if (d.flow.length) parts.push(`Path: ${d.flow.join(', ')}`);
  if (d.process.length) parts.push(`Processing: ${d.process.join(', ')}`);
  if (d.roast.length) parts.push(`Roasting: ${d.roast.join(', ')}`);
  if (d.blend.length) parts.push(`Blending: ${d.blend.join(', ')}`);
  const t = parts.join(' | ');
  return t.length > 255 ? `${t.slice(0, 252)}...` : t;
};

// Saves `ingredients` ([{ material_id, quantity_kg, percentage, process_type, roast_type, needs_blending }]) as the next version of the product.
// `base` = the version it is made from (full recipe from getById). Runs inside the caller's transaction.
async function saveNewVersion(conn, base, ingredients, userId, ip, extraRemark) {
  const productId = base.product_id;
  const [[{ maxV }]] = await conn.query('SELECT COALESCE(MAX(version_no), 0) AS maxV FROM recipe_master WHERE product_id = ?', [productId]);
  const [[first]] = await conn.query('SELECT recipe_no FROM recipe_master WHERE product_id = ? ORDER BY version_no ASC, id ASC LIMIT 1', [productId]);
  const versionNo = maxV + 1;
  const recipeNo = `${rootNo(first.recipe_no)}-V${versionNo}`;

  const [mats] = await conn.query('SELECT id, material_name FROM materials WHERE id IN (?)', [ingredients.map((i) => i.material_id)]);
  const nameOf = new Map(mats.map((m) => [m.id, m.material_name]));
  const after = ingredients.map((i) => ({ ...i, material_name: nameOf.get(i.material_id) }));
  const d = diffIngredients(base.ingredients, after);
  const remarks = [summary(d), extraRemark].filter(Boolean).join(' | ').slice(0, 255) || null;

  await conn.query('UPDATE recipe_master SET is_active = 0 WHERE product_id = ?', [productId]);
  const [r] = await conn.query(
    `INSERT INTO recipe_master (recipe_no, product_id, version_no, base_quantity_kg, default_filter_stages, is_active, remarks, created_by)
     VALUES (?,?,?,?,?,1,?,?)`, [recipeNo, productId, versionNo, base.base_quantity_kg || 0, base.default_filter_stages || 0, remarks, userId]);
  await conn.query('INSERT INTO recipe_details (recipe_id, material_id, quantity_kg, percentage, needs_filtering, process_type, roast_type, needs_blending, needs_roasting, needs_grinding, needs_packing) VALUES ?',
    [ingredients.map((i) => { const p = procFrom(i); const fl = flowOf(i); return [r.insertId, i.material_id, i.quantity_kg || 0, i.percentage || 0, p !== 'ROAST_ONLY' ? 1 : 0, p, i.roast_type || null, blendFlag(i) ? 1 : 0, fl.R ? 1 : 0, fl.G ? 1 : 0, fl.P ? 1 : 0]; })]);
  await require('./recipeLabService').copy(conn, base.id, r.insertId, userId);   // the new version keeps the lab tests of the old one
  const created = await getById(r.insertId, conn);
  await audit({ userId, action: 'CREATE', table: 'recipe_master', recordId: r.insertId, oldValues: base, newValues: { ...created, changes: d }, ip }, conn);
  return created;
}

async function checkMaterials(conn, ids) {
  if (!ids.length) return;
  const [mats] = await conn.query('SELECT id, material_name, unit, is_active FROM materials WHERE id IN (?)', [ids]);
  if (mats.length !== ids.length) throw new AppError('One or more materials do not exist');
  for (const m of mats) {
    if (!m.is_active) throw new AppError(`${m.material_name} is inactive`);
    // no unit yet = nothing received so far (the unit is chosen at the first receipt): allowed
    if (m.unit && m.unit !== 'KG' && m.unit !== 'GRAM') throw new AppError(`${m.material_name} is in ${m.unit}. Only GRAM or KG materials can be used in a recipe`);
  }
}

// Product has no recipe yet -> version 1.   Product already has a recipe -> the new materials are added in a NEW version
// (existing materials, quantities and processing are copied, nothing is removed, the old version is kept).
async function create(body, userId, ip) {
  const productId = v.toId(body.product_id, 'product');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!Array.isArray(body.ingredients) || !body.ingredients.length) throw new AppError('Add at least one material');
  if (body.ingredients.length > 60) throw new AppError('Too many materials');

  // accepts [{ material_id, process_type? | needs_filtering? }] (or plain ids)
  const ids = body.ingredients.map((i) => v.toId(i && typeof i === 'object' ? i.material_id : i, 'material'));
  if (new Set(ids).size !== ids.length) throw new AppError('A material is added twice in this recipe');
  // process path per material (exactly the ticked steps; a material added without any choice defaults to Roasting + Grinding + Blending + Packing)
  const itemOf = new Map(body.ingredients.map((x, n) => [ids[n], normItem(x, null)]));
  // kg of the material for 1 kg of product, as typed (Product Preparation checks the stock with it)
  const qtyOf = new Map(body.ingredients.map((x, n) => [ids[n], x && typeof x === 'object' ? v.num(x.quantity_kg, 'Quantity', SCHEMA_QTY) : 0]));

  return withTransaction(async (conn) => {
    const [prod] = await conn.query('SELECT id, is_active FROM product_master WHERE id = ? FOR UPDATE', [productId]);
    if (!prod.length) throw new AppError('Product not found', 404);
    if (!prod[0].is_active) throw new AppError('Product is inactive');

    const [existing] = await conn.query(
      'SELECT id FROM recipe_master WHERE product_id = ? ORDER BY is_active DESC, version_no DESC LIMIT 1 FOR UPDATE', [productId]);

    if (existing.length) {
      const before = await getById(existing[0].id, conn);
      const have = new Set(before.ingredients.map((i) => i.material_id));
      const fresh = ids.filter((id) => !have.has(id));
      if (!fresh.length) throw new AppError('These materials are already in this product\'s recipe', 409);
      await checkMaterials(conn, fresh);
      const next = [...before.ingredients.map((i) => ({ material_id: i.material_id, quantity_kg: i.quantity_kg, percentage: i.percentage, process_type: i.process_type, roast_type: i.roast_type || null, needs_blending: blendFlag(i) ? 1 : 0, flow: flowOf(i) })),
        ...fresh.map((id) => ({ material_id: id, quantity_kg: qtyOf.get(id), percentage: 0, ...itemOf.get(id) }))];
      return saveNewVersion(conn, before, next, userId, ip, remarks);
    }

    await checkMaterials(conn, ids);
    const no = await nextNumber(conn, 'RECIPE');
    // base quantity / filtering stages are not used any more -> stored as 0
    const [r] = await conn.query(
      `INSERT INTO recipe_master (recipe_no, product_id, version_no, base_quantity_kg, default_filter_stages, remarks, created_by)
       VALUES (?,?,1,0,0,?,?)`, [no, productId, remarks, userId]);
    await conn.query('INSERT INTO recipe_details (recipe_id, material_id, quantity_kg, percentage, needs_filtering, process_type, roast_type, needs_blending, needs_roasting, needs_grinding, needs_packing) VALUES ?',
      [ids.map((id) => { const it = itemOf.get(id); return [r.insertId, id, qtyOf.get(id), 0, it.process_type !== 'ROAST_ONLY' ? 1 : 0, it.process_type, it.roast_type || null, it.needs_blending, it.flow.R ? 1 : 0, it.flow.G ? 1 : 0, it.flow.P ? 1 : 0]; })]);
    // first version: every production lab test starts OFF (choose them in Recipe Management > Lab tests); rows are written so the
    // start-up seed (old settings) never touches a recipe made after the change
    await require('./recipeLabService').copy(conn, -1, r.insertId, userId);
    const created = await getById(r.insertId, conn);
    await audit({ userId, action: 'CREATE', table: 'recipe_master', recordId: r.insertId, newValues: created, ip }, conn);
    return created;
  });
}

// Change the materials / quantities / processing of a recipe.
// Body: { ingredients: [{ material_id, quantity_kg?, process_type? | needs_filtering?, roast_type?, needs_blending? }], remarks? } = the FULL new list.
// A value that is not sent keeps its old value. Only the latest version can be changed; the result is always a new version.
async function update(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'recipe id');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!Array.isArray(body.ingredients) || !body.ingredients.length) throw new AppError('A recipe needs at least one material');
  if (body.ingredients.length > 60) throw new AppError('Too many materials');
  const ids = body.ingredients.map((i) => v.toId(i && typeof i === 'object' ? i.material_id : i, 'material'));
  if (new Set(ids).size !== ids.length) throw new AppError('A material is added twice in this recipe');

  return withTransaction(async (conn) => {
    const [cur] = await conn.query('SELECT id, product_id, version_no FROM recipe_master WHERE id = ?', [id]);
    if (!cur.length) throw new AppError('Recipe not found', 404);
    await conn.query('SELECT id FROM product_master WHERE id = ? FOR UPDATE', [cur[0].product_id]);
    const [[{ maxV }]] = await conn.query('SELECT MAX(version_no) AS maxV FROM recipe_master WHERE product_id = ?', [cur[0].product_id]);
    if (cur[0].version_no !== maxV) throw new AppError('Only the latest recipe version can be changed. Reload and try again.', 409);

    const before = await getById(id, conn);
    const old = new Map(before.ingredients.map((i) => [i.material_id, i]));
    await checkMaterials(conn, ids.filter((m) => !old.has(m)));
    const next = body.ingredients.map((i, n) => {
      const o = old.get(ids[n]);
      const q = i && typeof i === 'object' && i.quantity_kg !== undefined && i.quantity_kg !== '' ? v.num(i.quantity_kg, 'Quantity', SCHEMA_QTY) : (o ? o.quantity_kg : 0);
      return { material_id: ids[n], quantity_kg: q, percentage: o ? o.percentage : 0, ...normItem(i, o) };
    });
    const d = diffIngredients(before.ingredients, next.map((i) => ({ ...i, material_name: '' })));
    if (!d.added.length && !d.removed.length && !d.qty.length && !d.process.length && !d.roast.length && !d.blend.length && !d.flow.length) throw new AppError('No changes to save', 409);
    return saveNewVersion(conn, before, next, userId, ip, remarks);
  });
}

// ---- used by New Batch (+ Add Material): needs batching permission only, not recipe permission ----
// GRAM / KG materials that are active and not yet in the product's current recipe.
async function addableMaterials(q) {
  const productId = v.toId(q.product_id, 'product');
  const [rows] = await pool.query(
    `SELECT m.id, m.material_code, m.material_name, m.unit FROM materials m
     WHERE m.is_active = 1 AND m.unit IN ('KG','GRAM')
       AND m.id NOT IN (SELECT d.material_id FROM recipe_details d JOIN recipe_master r ON r.id = d.recipe_id
                        WHERE r.product_id = ? AND r.is_active = 1)
     ORDER BY m.material_name`, [productId]);
  return rows;
}

// Add ONE existing material to the product's recipe (saved as a new recipe version). The product must already have a recipe.
// The new material is Roasting Only (change it in Recipe Management).
async function addMaterial(body, userId, ip) {
  const productId = v.toId(body.product_id, 'product');
  const materialId = v.toId(body.material_id, 'material');
  const [r] = await pool.query('SELECT id FROM recipe_master WHERE product_id = ? LIMIT 1', [productId]);
  if (!r.length) throw new AppError('This product has no recipe. Ask an admin to create the recipe first.');
  return create({ product_id: productId, ingredients: [{ material_id: materialId }] }, userId, ip);
}

// Switch a version on/off. Switching one on switches the other versions of the product off.
async function setStatus(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'recipe id');
  const active = v.toBool(body.is_active, 'is_active');
  return withTransaction(async (conn) => {
    const [cur] = await conn.query('SELECT id, product_id, is_active FROM recipe_master WHERE id = ? FOR UPDATE', [id]);
    if (!cur.length) throw new AppError('Recipe not found', 404);
    if (active) await conn.query('UPDATE recipe_master SET is_active = 0 WHERE product_id = ? AND id <> ?', [cur[0].product_id, id]);
    await conn.query('UPDATE recipe_master SET is_active = ? WHERE id = ?', [active ? 1 : 0, id]);
    await audit({ userId, action: 'STATUS_CHANGE', table: 'recipe_master', recordId: id,
      oldValues: { is_active: !!cur[0].is_active }, newValues: { is_active: active }, ip }, conn);
    return getById(id, conn);
  });
}

// ---- Product page (Product + MRP + Recipe on one screen) ----
// Materials of many recipe versions in ONE query -> Map(recipe_id -> ingredients[])
async function loadIngredients(db, recipeIds) {
  const map = new Map(recipeIds.map((id) => [id, []]));
  if (!recipeIds.length) return map;
  const [rows] = await db.query(
    `SELECT d.id, d.recipe_id, d.material_id, m.material_code, m.material_name, m.unit, d.quantity_kg, d.percentage, d.needs_filtering, d.process_type, d.roast_type, d.needs_blending,
            d.needs_roasting, d.needs_grinding, d.needs_packing
     FROM recipe_details d JOIN materials m ON m.id = d.material_id WHERE d.recipe_id IN (?) ORDER BY d.id`, [recipeIds]);
  rows.forEach((r) => map.get(r.recipe_id).push(withFlag(r)));
  return map;
}

// Latest version (highest version_no) of each product, with its materials -> Map(product_id -> recipe)
// Used by the product list so the page shows the current recipe without one request per product.
async function currentByProducts(db, productIds) {
  const out = new Map();
  if (!productIds.length) return out;
  const [rows] = await db.query(
    `SELECT r.id, r.recipe_no, r.product_id, r.version_no, r.is_active, r.remarks, r.created_by, r.created_at, u.full_name AS created_by_name
     FROM recipe_master r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.product_id IN (?) AND r.version_no = (SELECT MAX(x.version_no) FROM recipe_master x WHERE x.product_id = r.product_id)
     ORDER BY r.id`, [productIds]);
  const ing = await loadIngredients(db, rows.map((r) => r.id));
  rows.forEach((r) => out.set(r.product_id, { ...shape(r), ingredients: ing.get(r.id) }));
  return out;
}

// Every version of one product with its materials, oldest -> newest (2 queries, whatever the number of versions).
// The screen compares each version with the one before it to show what changed.
async function history(productIdRaw) {
  const productId = v.toId(productIdRaw, 'product');
  const [[prod]] = await pool.query('SELECT id, product_code, product_name FROM product_master WHERE id = ?', [productId]);
  if (!prod) throw new AppError('Product not found', 404);
  const [rows] = await pool.query(
    `SELECT r.id, r.recipe_no, r.product_id, r.version_no, r.is_active, r.remarks, r.created_by, r.created_at, u.full_name AS created_by_name
     FROM recipe_master r LEFT JOIN users u ON u.id = r.created_by
     WHERE r.product_id = ? ORDER BY r.version_no ASC, r.id ASC`, [productId]);
  const ing = await loadIngredients(pool, rows.map((r) => r.id));
  const versions = rows.map((r, i) => ({ ...shape(r), is_latest: i === rows.length - 1, ingredients: ing.get(r.id) }));
  return { product_id: prod.id, product_code: prod.product_code, product_name: prod.product_name, latest_version_no: rows.length ? rows[rows.length - 1].version_no : null, versions };
}

// Delete the WHOLE recipe of a product (every version + its materials). The product itself stays.
// Blocked when a batch / blending record already uses one of the versions - those records must keep their recipe.
async function removeForProduct(productIdRaw, userId, ip) {
  const productId = v.toId(productIdRaw, 'product');
  return withTransaction(async (conn) => {
    const [prod] = await conn.query('SELECT id, product_name FROM product_master WHERE id = ? FOR UPDATE', [productId]);
    if (!prod.length) throw new AppError('Product not found', 404);
    const [vers] = await conn.query('SELECT id, recipe_no, version_no FROM recipe_master WHERE product_id = ?', [productId]);
    if (!vers.length) throw new AppError('This product has no recipe', 404);
    const ids = vers.map((x) => x.id);

    const uses = [
      ['batch', 'batches', 'SELECT COUNT(*) AS n FROM batch_master WHERE recipe_id IN (?)'],
      ['blending entry', 'blending entries', 'SELECT COUNT(*) AS n FROM blending_details WHERE recipe_id IN (?)'],
    ];
    for (const [one, many, sql] of uses) {
      let n = 0;
      try { [[{ n }]] = await conn.query(sql, [ids]); }
      catch (e) { if (e.code === 'ER_NO_SUCH_TABLE' || e.code === 'ER_BAD_FIELD_ERROR') continue; throw e; } // not in this database
      if (n > 0) throw new AppError(`The recipe of ${prod[0].product_name} is used in ${n} ${n > 1 ? many : one} and cannot be deleted. Edit the ingredients instead`, 409);
    }

    try {
      await conn.query('DELETE FROM recipe_details WHERE recipe_id IN (?)', [ids]);
      await conn.query('DELETE FROM recipe_master WHERE product_id = ?', [productId]);
    } catch (e) {
      if (e.code === 'ER_ROW_IS_REFERENCED_2' || e.code === 'ER_ROW_IS_REFERENCED') throw new AppError(`The recipe of ${prod[0].product_name} is used in other records and cannot be deleted`, 409);
      throw e;
    }
    await audit({ userId, action: 'DELETE', table: 'recipe_master', recordId: productId,
      oldValues: { product_id: productId, product_name: prod[0].product_name, versions: vers }, ip }, conn);
    return { product_id: productId, deleted_versions: ids.length };
  });
}

module.exports = { list, getById, create, update, setStatus, addableMaterials, addMaterial, currentByProducts, history, removeForProduct };