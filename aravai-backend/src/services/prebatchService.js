// Pre-batching lab testing. A plan (product, recipe, materials + kg) is made BEFORE the batch. Every material is allocated to stock lots (FIFO);
// each lot needs an approved lab test (PO test reused, or a PRE_BATCH test). batchService.start calls authorizeBatchStart inside its own transaction.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const lots = require('./stockLotService');
const lab = require('./labTestService');
const stock = require('./stockService');

const EPS = 0.0005;
const r3 = P.r3;
const FACTOR = { KG: 1, GRAM: 1000 };
const factorOf = (unit, name) => {
  const f = FACTOR[String(unit || '').toUpperCase()];
  if (!f) throw new AppError(`${name} is in ${unit}; only KG or GRAM materials can be batched`);
  return f;
};
const recipeLab = require('./recipeLabService');
// moisture is needed for a pre-sensory PASS unless the recipe has Pre-Sensory ON with Pre-Sensory Moisture OFF
const moistureNeeded = (f) => !(f && f.PRE_SENSORY && !f.PRE_SENSORY_MOISTURE);

const STATE_TEXT = { PENDING: 'Pre Sensory Process pending', PARTIAL: 'Pre Sensory Process partially completed', FAILED: 'Pre Sensory Process failed / on hold', APPROVED: 'Pre Sensory Process approved' };

/* ------------------------------ evaluation ------------------------------ */
// PASS never comes automatically: every plan has its OWN test for every lot (a purchase / earlier plan approval is never reused).
function labOf(a, t, preReq = false) {
  // Pre Sensory ON: the purchase approval never replaces this lot's own cooking / sensory test
  if (!preReq && Number(a.po_approved) === 1) return { state: 'PASS', basis: 'PO_TEST', test_id: a.po_test_id, test_no: a.po_test_no };
  
  if (!t) return { state: 'PENDING' };
  const base = { test_id: t.id, test_no: t.test_no, attempt_no: t.attempt_no, result: t.result, sample_weight_g: t.sample_weight_g == null ? null : Number(t.sample_weight_g),
    tare_weight_g: t.tare_weight_g == null ? null : Number(t.tare_weight_g), total_weight_g: t.total_weight_g == null ? null : Number(t.total_weight_g),
      moisture_pct: t.moisture_pct == null ? null : Number(t.moisture_pct), observations: t.observations,
    final_weight_g: t.final_weight_g == null ? null : Number(t.final_weight_g),
    inputs: (() => { try { return typeof t.inputs_json === 'string' ? JSON.parse(t.inputs_json) : (t.inputs_json || null); } catch (e) { return null; } })(),
    moisture_pct: t.moisture_pct == null ? null : Number(t.moisture_pct),
    tested_by: t.tested_by_name, tested_at: t.ended_at || t.started_at, approved_by: t.approved_by_name, approved_at: t.approved_at,
    test_type: t.test_type || null, submit_state: t.submit_state || null, submitted_by: t.submitted_by_name || null, submitted_at: t.submitted_at || null, remarks_text: t.qc_remarks || null };
  if (t.result === 'PASS') {
    if (!t.approved_at && t.submit_state === 'DRAFT') return { ...base, state: 'IN_PROGRESS', not_submitted: true };   // saved PASS, not yet submitted
    if (!t.approved_at) return { ...base, state: 'PENDING', awaiting_approval: true };
    return Number(t.qc_approved_qty) > 0 ? { ...base, state: 'PASS', basis: 'PRE_BATCH' } : { ...base, state: 'FAIL', rejected: true, remarks: t.qc_remarks };
  }
  if (t.result === 'FAIL') return { ...base, state: 'FAIL' };
  if (t.result === 'PENDING') return { ...base, state: t.started_at ? 'IN_PROGRESS' : 'PENDING' };
  return { ...base, state: 'HOLD' };
}
const itemState = (allocs) => {
  if (!allocs.length) return 'PENDING';
  const s = allocs.map((a) => a.lab.state);
  if (s.includes('FAIL')) return 'FAIL';
  if (s.includes('HOLD')) return 'HOLD';
  if (s.every((x) => x === 'PASS')) return 'PASS';
  return s.some((x) => x === 'PASS' || x === 'IN_PROGRESS') ? 'IN_PROGRESS' : 'PENDING';
};

// Split plans: the two tests of a lot are combined for the lot's state. Both must be PASS + approved (Moisture only when the recipe needs it).
function combine(c, m) {
  if (!m) return c;
  const st = [c.state, m.state];
  let state = 'PENDING';
  if (st.includes('FAIL')) state = 'FAIL';
  else if (st.includes('HOLD')) state = 'HOLD';
  else if (st.every((x) => x === 'PASS')) state = 'PASS';
  else if (st.some((x) => ['PASS', 'IN_PROGRESS'].includes(x)) || c.awaiting_approval || m.awaiting_approval) state = 'IN_PROGRESS';
  return { ...c, state, basis: state === 'PASS' ? 'PRE_BATCH' : c.basis, awaiting_approval: !!(c.awaiting_approval || m.awaiting_approval),
    rejected: !!(c.rejected || m.rejected) };
}
// what is still missing for one test, in plain words (shown on screen and in the batching error)
function partText(x) {
  if (!x) return 'not created';
  if (x.state === 'PASS') return 'approved';
  if (x.rejected) return `rejected${x.remarks ? ` (${x.remarks})` : ''} - retest needed`;
  if (x.awaiting_approval) return 'waiting for approval';
  if (x.not_submitted) return 'PASS saved, not submitted for approval';
  if (x.state === 'FAIL') return 'FAIL - retest needed';
  if (x.state === 'HOLD') return 'on hold';
  if (x.state === 'IN_PROGRESS') return 'in progress';
  return 'not entered';
}

async function evaluatePlan(db, planId, lock = false) {
  const [[plan]] = await db.query(
    `SELECT p.*, pr.product_name, r.recipe_no, r.version_no, u.full_name AS created_by_name, b.batch_no
       FROM prebatch_plans p JOIN product_master pr ON pr.id = p.product_id LEFT JOIN recipe_master r ON r.id = p.recipe_id
       JOIN users u ON u.id = p.created_by LEFT JOIN batch_master b ON b.id = p.batch_id WHERE p.id = ?`, [planId]);
  if (!plan) throw new AppError('Pre Sensory plan not found', 404);
  const [items] = await db.query(
    `SELECT i.*, m.material_code, m.material_name, m.unit FROM prebatch_plan_items i JOIN materials m ON m.id = i.material_id WHERE i.plan_id = ? ORDER BY i.id`, [planId]);
  const ids = items.map((i) => i.id);
  const [allocs] = ids.length ? await db.query(
    `SELECT a.id AS alloc_id, a.item_id, a.lot_id, a.qty, a.sample_qty AS sample_stock, l.lot_no, l.source, l.remaining_qty, l.status AS lot_status, l.po_approved,
            l.lab_test_id AS po_test_id, g.grn_no, pt.test_no AS po_test_no
       FROM prebatch_allocations a JOIN stock_lots l ON l.id = a.lot_id
       LEFT JOIN grn_details gd ON gd.id = l.grn_detail_id LEFT JOIN grn_master g ON g.id = gd.grn_id LEFT JOIN lab_tests pt ON pt.id = l.lab_test_id
      WHERE a.item_id IN (?) ORDER BY l.id`, [ids]) : [[]];
  const lotIds = [...new Set(allocs.map((a) => a.lot_id))];
  if (lock && lotIds.length) await db.query('SELECT id FROM stock_lots WHERE id IN (?) ORDER BY id FOR UPDATE', [lotIds]);
  const [tests] = lotIds.length ? await db.query(
    
    `SELECT t.id, t.test_no, t.lot_id, t.test_type, t.submit_state, t.submitted_at, t.result, t.attempt_no, t.approved_at, t.qc_approved_qty, t.qc_remarks, t.sample_weight_g, t.tare_weight_g,
            t.total_weight_g, t.final_weight_g, t.moisture_pct, t.inputs_json, t.started_at, t.ended_at, t.observations,
            tu.full_name AS tested_by_name, au.full_name AS approved_by_name, su.full_name AS submitted_by_name
       FROM lab_tests t LEFT JOIN users tu ON tu.id = t.tested_by LEFT JOIN users au ON au.id = t.approved_by LEFT JOIN users su ON su.id = t.submitted_by
       WHERE t.stage = 'PRE_BATCH' AND t.is_current = 1 AND t.lot_id IN (?) AND t.plan_id = ?`, [lotIds, planId]) : [[]];

  const split = plan.lab_mode === 'SPLIT';
  const rflags = await recipeLab.flagsOf(db, plan.recipe_id);
  const moistReq = split && moistureNeeded(rflags);
  const byLot = new Map(tests.filter((t) => String(t.test_type || 'COOKING').toUpperCase() !== 'MOISTURE').map((t) => [t.lot_id, t]));   // Cooking (or old combined) test
  const moistByLot = new Map(tests.filter((t) => String(t.test_type || '').toUpperCase() === 'MOISTURE').map((t) => [t.lot_id, t]));
  const pendingApprovals = [];   // for the "production blocked" alert
  const [smp] = await db.query(
    `SELECT s.id, s.item_id, s.lot_id,s.lab_test_id, s.sample_qty, s.sample_unit, s.stock_qty, s.stock_txn_id, s.collected_at, u.full_name AS collected_by_name, t.test_no
       FROM prebatch_samples s JOIN users u ON u.id = s.collected_by LEFT JOIN lab_tests t ON t.id = s.lab_test_id
      WHERE s.plan_id = ? ORDER BY s.id`, [planId]);
      const preMap = new Map();
  for (const i of items) if (!preMap.has(i.material_id)) preMap.set(i.material_id, !!(await lab.requirementsOf(db, 'RAW_MATERIAL', i.material_id)).PRE_SENSORY);
  const blockers = [];
  const outItems = items.map((i) => {
    const f = FACTOR[String(i.unit).toUpperCase()] || 1;
    const need = r3(Number(i.required_kg) * f);
    const defStock = i.sample_qty == null ? null : r3((i.sample_unit === 'GRAM' ? Number(i.sample_qty) / 1000 : Number(i.sample_qty)) * f);
    const al = allocs.filter((a) => a.item_id === i.id).map((a) => {
      // old plans: unchanged rule. New plans: every lot needs its OWN Cooking (+ Moisture) test - a purchase approval never replaces it.
      const cook = labOf(a, byLot.get(a.lot_id), split ? !!preMap.get(i.material_id) : false);
      const moist = moistReq ? labOf(a, moistByLot.get(a.lot_id), true) : null;
      const lb = split ? { ...combine(cook, moist), cooking: cook, moisture: moist } : cook;
      if (split) {
        if (cook.awaiting_approval) pendingApprovals.push({ module: 'lab_pre_cooking', text: `${i.material_name} lot ${a.lot_no}: Cooking waiting for approval` });
        if (moist && moist.awaiting_approval) pendingApprovals.push({ module: 'lab_pre_moisture', text: `${i.material_name} lot ${a.lot_no}: Moisture waiting for approval` });
      }

      // after the check is approved, Batching may use what is left in this lot (the sample is already taken out of it)
      const effective = a.lot_status === 'ACTIVE' ? r3(Math.max(Number(a.remaining_qty), 0)) : 0;
      const stockOk = a.lot_status === 'ACTIVE' && Number(a.remaining_qty) > EPS;
      const cur = byLot.get(a.lot_id);
      
      const sample = cur ? smp.find((s) => s.lab_test_id === cur.id) : null;
 const sampleStatus = sample ? 'COLLECTED' : 'PENDING';

      return { id: a.alloc_id, lot_id: a.lot_id, lot_no: a.lot_no, source: a.source, grn_no: a.grn_no, qty: Number(a.qty), sample_stock_qty: Number(a.sample_stock),
        available_qty: effective, remaining_qty: Number(a.remaining_qty), stock_ok: stockOk, lab: lb, sample_status: sampleStatus,
         sample_default_stock_qty: sampleStatus === 'PENDING' ? defStock : null,
        sample: sample ? { qty: Number(sample.sample_qty), unit: sample.sample_unit, collected_by: sample.collected_by_name, collected_at: sample.collected_at } : null };

    });
    const total = r3(al.reduce((s, a) => s + a.qty, 0));
    const sampleTotal = r3(al.reduce((s, a) => s + a.sample_stock_qty, 0));
    const availTotal = r3(al.reduce((s, a) => s + a.available_qty, 0));
    const state = itemState(al);
    if (Math.abs(total - need) > EPS) blockers.push(`${i.material_name}: allocated ${total} ${i.unit}, needs ${need}`);
    al.forEach((a) => {
      if (!a.stock_ok) blockers.push(`${i.material_name}: lot ${a.lot_no} has only ${a.remaining_qty} ${i.unit} left`);
      if (a.lab.state !== 'PASS') {
        if (split) {
          const parts = [['Cooking', a.lab.cooking], ...(a.lab.moisture ? [['Moisture', a.lab.moisture]] : [])].filter(([, x]) => !x || x.state !== 'PASS');
          blockers.push(`${i.material_name}: lot ${a.lot_no} - ${parts.map(([n, x]) => `${n} ${partText(x)}`).join(', ')}`);
        } else blockers.push(`${i.material_name}: lot ${a.lot_no} pre sensory process ${a.lab.awaiting_approval ? 'PASS, waiting for approval' : a.lab.state}`);
      }
    });
    return { id: i.id, material_id: i.material_id, material_code: i.material_code, material_name: i.material_name, unit: i.unit,
      required_kg: Number(i.required_kg), planned_kg: Number(i.required_kg), required_qty: need, allocated_qty: total,
      sample_qty: i.sample_qty == null ? null : Number(i.sample_qty), sample_unit: i.sample_unit,
      sample_consumed_kg: r3(sampleTotal / f), remaining_kg: r3(availTotal / f), max_batch_kg: r3(availTotal / f),   // what Batching may use
      state, allocations: al };
  });
  let labState = 'PENDING';
  if (outItems.some((i) => ['FAIL', 'HOLD'].includes(i.state))) labState = 'FAILED';
  else if (outItems.length && outItems.every((i) => i.state === 'PASS')) labState = 'APPROVED';
  else if (outItems.some((i) => ['PASS', 'IN_PROGRESS'].includes(i.state))) labState = 'PARTIAL';
  // per-test summary for the two tabs (new plans): how many lots are approved / waiting / still to enter
  const tally = (key) => {
    const list = outItems.flatMap((i) => i.allocations.map((a) => a.lab[key])).filter(Boolean);
    return { total: list.length, approved: list.filter((x) => x.state === 'PASS').length, waiting: list.filter((x) => x.awaiting_approval).length,
      rejected: list.filter((x) => x.rejected || x.state === 'FAIL').length };
  };
  return { ...plan, items: outItems, samples: smp, lab_state: labState, lab_state_text: STATE_TEXT[labState],
    lab_mode: split ? 'SPLIT' : 'COMBINED',
    recipe_tests: { pre_sensory: !!(rflags && rflags.PRE_SENSORY), pre_sensory_moisture: split ? moistReq : moistureNeeded(rflags) },
    tests_summary: split ? { cooking: tally('cooking'), moisture: moistReq ? tally('moisture') : null } : null,
    pending_approvals: pendingApprovals,
    ready: plan.status === 'OPEN' && labState === 'APPROVED' && !blockers.length, blockers };
}
const getPlan = (id, db = pool) => evaluatePlan(db, v.toId(id, 'pre sensory plan'));

/* ------------------------------ plan creation / allocation ------------------------------ */
async function writeAllocations(conn, itemId, rows) {
  await conn.query('DELETE FROM prebatch_allocations WHERE item_id = ?', [itemId]);
  for (const a of rows) await conn.query('INSERT INTO prebatch_allocations (item_id, lot_id, qty) VALUES (?,?,?)', [itemId, a.lot_id, a.qty]);
  await conn.query(
    `UPDATE prebatch_allocations a SET a.sample_qty = COALESCE((SELECT SUM(s.stock_qty) FROM prebatch_samples s WHERE s.item_id = a.item_id AND s.lot_id = a.lot_id), 0)
      WHERE a.item_id = ?`, [itemId]);
}
// every allocated lot gets (or already has) this plan's OWN lab test request(s); an approval from an earlier plan is not reused.
// New plans (lab_mode SPLIT): a Cooking test and, when the recipe needs it, a separate Moisture test. Old plans: one combined test.
async function ensureTests(conn, planId, itemId, userId) {
  const [rows] = await conn.query('SELECT a.lot_id, a.qty FROM prebatch_allocations a WHERE a.item_id = ?', [itemId]);
  const [[pl]] = await conn.query('SELECT recipe_id, lab_mode FROM prebatch_plans WHERE id = ?', [planId]);
  const split = pl && pl.lab_mode === 'SPLIT';
  const withMoisture = split && moistureNeeded(await recipeLab.flagsOf(conn, pl.recipe_id));
  for (const r of rows) {
    await lab.createForLot(conn, { lot_id: r.lot_id, plan_id: planId, qty: r.qty, user_id: userId, test_type: split ? 'COOKING' : null });   // idempotent (active key)
    if (withMoisture) await lab.createForLot(conn, { lot_id: r.lot_id, plan_id: planId, qty: r.qty, user_id: userId, test_type: 'MOISTURE' });
  }
}

async function createPlan(body, userId, ip) {
  const productId = v.toId(body.product_id, 'product');
  const recipeId = v.toId(body.recipe_id, 'recipe');
  if (!Array.isArray(body.items) || !body.items.length) throw new AppError('Add at least one raw material');
  if (body.items.length > 100) throw new AppError('Too many materials');
   const items = body.items.map((x, i) => {
    // The check is done BEFORE batching, so no batch quantity is entered here: only the sample. The batch quantity is entered later, in Batching.
    if (!x || x.sample_qty === undefined || x.sample_qty === null || String(x.sample_qty).trim() === '') throw new AppError(`Item ${i + 1}: enter the sample quantity`);
    const su = P.enumOf(x.sample_unit || 'GRAM', ['GRAM', 'KG'], `Item ${i + 1}: sample unit`);
    const sq = v.positive(x.sample_qty, `Item ${i + 1}: sample quantity`, { max: 1000000 });
    // stock is kept to 3 decimals in kg: under 0.5 gram would round to 0, so no lot and no lab test would be made
    if ((su === 'GRAM' ? sq : sq * 1000) < 0.5) throw new AppError(`Item ${i + 1}: sample must be at least 0.5 gram`);
    const sampleKg = r3(su === 'GRAM' ? sq / 1000 : sq);
    // old clients may still send required_kg; then it is kept. Otherwise the lot is reserved for the sample only.
    const kg = (x.required_kg ?? x.quantity_kg) != null && String(x.required_kg ?? x.quantity_kg).trim() !== ''
      ? v.positive(x.required_kg ?? x.quantity_kg, `Item ${i + 1}: planned quantity (kg)`, { max: 1000000 }) : sampleKg;
    if (sampleKg > kg + EPS) throw new AppError(`Item ${i + 1}: the sample cannot be more than the planned quantity`);


   // cooking / sensory observations and the moisture weights can be typed in the same popup (all optional here; result stays PENDING)
    const w = (k, label) => (x[k] === undefined || x[k] === null || String(x[k]).trim() === '' ? null : v.num(x[k], `Item ${i + 1}: ${label}`, { max: 100000 }));
    const moist = { tare: w('tare_weight_g', 'empty dish (g)'), total: w('total_weight_g', 'dish + sample before oven (g)'), final: w('final_weight_g', 'dish + sample after oven (g)') };
    if (moist.tare != null && moist.total != null && moist.total <= moist.tare) throw new AppError(`Item ${i + 1}: dish + sample must be more than the empty dish`);
    if (moist.total != null && moist.final != null && moist.final > moist.total) throw new AppError(`Item ${i + 1}: after-oven weight cannot be more than before oven`);
    if (moist.tare != null && moist.final != null && moist.final < moist.tare) throw new AppError(`Item ${i + 1}: after-oven weight cannot be less than the empty dish`);
    const std = ['tare_g', 'raw_g', 'dried_g'].some((k) => x[k] !== undefined && x[k] !== null && String(x[k]).trim() !== '')
      ? { tare_g: w('tare_g', 'tare weight (g)'), raw_g: w('raw_g', 'raw material weight (g)'), dried_g: w('dried_g', 'after drying tare weight (g)') } : null;
    return { material_id: v.toId(x && x.material_id, `Item ${i + 1}: material`), kg, sq, su,
      observations: v.optStr(x.observations, `Item ${i + 1}: cooking / sensory observations`, 500), moist, std };
  });
  const takeNow = body.take_sample === undefined ? true : [true, 'true', 1, '1'].includes(body.take_sample);   // the sample leaves stock when the plan is saved

  if (new Set(items.map((i) => i.material_id)).size !== items.length) throw new AppError('A material is added twice');
  const notes = v.optStr(body.notes, 'Notes', 255);

  return withTransaction(async (conn) => {
    const [[rec]] = await conn.query('SELECT id, product_id, is_active FROM recipe_master WHERE id = ?', [recipeId]);
    if (!rec) throw new AppError('Recipe not found', 404);
    if (rec.product_id !== productId) throw new AppError('This recipe does not belong to the selected product');
    if (!rec.is_active) throw new AppError('This recipe is not the latest version. Select the product again', 409);
    const [inRecipe] = await conn.query('SELECT d.material_id, m.material_name, m.unit FROM recipe_details d JOIN materials m ON m.id = d.material_id WHERE d.recipe_id = ?', [recipeId]);
    const byId = new Map(inRecipe.map((r) => [r.material_id, r]));
    for (const i of items) {
      const m = byId.get(i.material_id);
      if (!m) throw new AppError('One of the materials is not part of the recipe');
      factorOf(m.unit, m.material_name);
            const rq = await lab.requirementsOf(conn, 'RAW_MATERIAL', i.material_id);
      if (!rq.PRE_SENSORY) throw new AppError(`${m.material_name} does not require a pre sensory check. Remove it from the plan`, 409);
    }
    const no = await nextNumber(conn, 'PREBATCH');
    const [pr] = await conn.query("INSERT INTO prebatch_plans (plan_no, product_id, recipe_id, status, notes, created_by, lab_mode) VALUES (?,?,?,?,?,?, 'SPLIT')", [no, productId, recipeId, 'OPEN', notes, userId]);
    const planId = pr.insertId;
    for (const i of items) {
      const m = byId.get(i.material_id);
      const need = r3(i.kg * factorOf(m.unit, m.material_name));
      await lots.reconcile(conn, i.material_id);
      const [ls] = await conn.query(
        "SELECT id, remaining_qty FROM stock_lots WHERE material_id = ? AND status = 'ACTIVE' AND remaining_qty > 0 ORDER BY (source = 'OPENING') DESC, id FOR UPDATE", [i.material_id]);
      let left = need; const rows = [];
      for (const l of ls) {
        if (left <= EPS) break;
        const t = Math.min(left, Number(l.remaining_qty));
        rows.push({ lot_id: l.id, qty: r3(t) }); left = r3(left - t);
      }
      if (left > EPS) throw new AppError(`${m.material_name}: only ${r3(need - left)} ${m.unit} is available in stock, the sample needs ${need}`, 409);
      const [ir] = await conn.query('INSERT INTO prebatch_plan_items (plan_id, material_id, required_kg, sample_qty, sample_unit) VALUES (?,?,?,?,?)', [planId, i.material_id, i.kg, i.sq, i.su]);
      await writeAllocations(conn, ir.insertId, rows);
      await ensureTests(conn, planId, ir.insertId, userId);
       i.item_id = ir.insertId;
    }
    await audit({ userId, action: 'CREATE', table: 'prebatch_plans', recordId: planId, newValues: { plan_no: no, product_id: productId, recipe_id: recipeId, items }, ip }, conn);

      if (takeNow) {
      for (const i of items) {
        const [als] = await conn.query('SELECT id, qty FROM prebatch_allocations WHERE item_id = ? ORDER BY id', [i.item_id]);
        for (const al of als) {
          // the sample of a lot = what was allocated to it (FIFO split of the sample grams), in grams when the plan was typed in grams
          const m = byId.get(i.material_id);
          const kg = r3(Number(al.qty) / factorOf(m.unit, m.material_name));
          const g = r3(kg * 1000);
          const t = await takeSample(conn, al.id, i.su === 'GRAM' ? { sample_qty: g, sample_unit: 'GRAM' } : { sample_qty: kg, sample_unit: 'KG' }, userId, ip);
          await lab.recordPreSensory(conn, t.test_id, { observations: i.observations, tare: i.moist.tare, total: i.moist.total, final: i.moist.final, moisture: i.std, userId });
        }
      }
    }

    return evaluatePlan(conn, planId);
  });
}

// replacement stock: choose other lots for one material. qty in kg. The new lots need their own approved lab test.
async function reallocate(itemIdRaw, body, userId, ip) {
  const itemId = v.toId(itemIdRaw, 'plan item');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  if (!Array.isArray(body.allocations) || !body.allocations.length) throw new AppError('Select at least one stock lot');
  return withTransaction(async (conn) => {
    const [[it]] = await conn.query(
      `SELECT i.id, i.plan_id, i.material_id, i.required_kg, m.material_name, m.unit, p.status, p.plan_no
         FROM prebatch_plan_items i JOIN prebatch_plans p ON p.id = i.plan_id JOIN materials m ON m.id = i.material_id WHERE i.id = ? FOR UPDATE`, [itemId]);
    if (!it) throw new AppError('Plan item not found', 404);
    if (it.status !== 'OPEN') throw new AppError(`Plan ${it.plan_no} is ${it.status.toLowerCase()}`, 409);
    const f = factorOf(it.unit, it.material_name);
    const need = r3(Number(it.required_kg) * f);
    const seen = new Set(); const rows = [];
    for (const a of body.allocations) {
      const lotId = v.toId(a && a.lot_id, 'stock lot');
      if (seen.has(lotId)) throw new AppError('The same lot is selected twice');
      seen.add(lotId);
      const qty = r3(v.positive(a.qty_kg, 'Quantity (kg)', { max: 1000000 }) * f);
      const [[l]] = await conn.query('SELECT id, material_id, status, remaining_qty, lot_no FROM stock_lots WHERE id = ? FOR UPDATE', [lotId]);
      if (!l || l.material_id !== it.material_id) throw new AppError('A selected lot is not a lot of this material');
      if (l.status !== 'ACTIVE' || Number(l.remaining_qty) + EPS < qty) throw new AppError(`Lot ${l.lot_no} has only ${l.remaining_qty} ${it.unit} left`, 409);
      rows.push({ lot_id: lotId, qty });
    }
    const total = r3(rows.reduce((s, r) => s + r.qty, 0));
    if (Math.abs(total - need) > EPS) throw new AppError(`Selected lots give ${total} ${it.unit}, the batch needs ${need}`);
    const [old] = await conn.query('SELECT lot_id, qty FROM prebatch_allocations WHERE item_id = ?', [itemId]);
    await writeAllocations(conn, itemId, rows);
    await ensureTests(conn, it.plan_id, itemId, userId);
    await audit({ userId, action: 'UPDATE', table: 'prebatch_allocations', recordId: itemId, oldValues: { allocations: old }, newValues: { allocations: rows, reason }, ip }, conn);
    return evaluatePlan(conn, it.plan_id);
  });
}

async function cancelPlan(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'pre sensory plan');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[p]] = await conn.query('SELECT id, plan_no, status FROM prebatch_plans WHERE id = ? FOR UPDATE', [id]);
    if (!p) throw new AppError('Pre Sensory plan not found', 404);
    if (p.status !== 'OPEN') throw new AppError(`Plan ${p.plan_no} is ${p.status.toLowerCase()}`, 409);
    await conn.query("UPDATE prebatch_plans SET status = 'CANCELLED', notes = ? WHERE id = ?", [reason, id]);
    await audit({ userId, action: 'CANCEL', table: 'prebatch_plans', recordId: id, newValues: { reason }, ip }, conn);
    return evaluatePlan(conn, id);
  });
}

async function listPlans(q) {
  const { page, limit, offset } = v.paging(q);
  const where = []; const args = [];
  if (q.status) { where.push('p.status = ?'); args.push(P.enumOf(q.status, ['OPEN', 'USED', 'CANCELLED'], 'Status')); }

   if (q.product_id) { where.push('p.product_id = ?'); args.push(v.toId(q.product_id, 'product')); }
  if (q.recipe_id) { where.push('p.recipe_id = ?'); args.push(v.toId(q.recipe_id, 'recipe')); }
  const withItems = q.include === 'items';   // Batching: sample, moisture, observations and approver of every material

  const s = v.clean(q.search);
  if (s) { where.push('(p.plan_no LIKE ? OR pr.product_name LIKE ?)'); args.push(`%${s}%`, `%${s}%`); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const from = `FROM prebatch_plans p JOIN product_master pr ON pr.id = p.product_id ${w}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, args);
  const [rows] = await pool.query(`SELECT p.id ${from} ORDER BY p.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const items = [];
 for (const r of rows) {
    const e = await evaluatePlan(pool, r.id);
    if (withItems) e.summary = e.items.map((it) => ({ material_id: it.material_id, material_name: it.material_name, state: it.state,
      lots: it.allocations.map((a) => ({ lot_no: a.lot_no, sample: a.sample, moisture_pct: (a.lab.moisture ? a.lab.moisture.moisture_pct : a.lab.moisture_pct) ?? null, observations: a.lab.observations || null,
        cooking: a.lab.cooking ? { state: a.lab.cooking.state, approved_by: a.lab.cooking.approved_by || null } : null,
        moisture: a.lab.moisture ? { state: a.lab.moisture.state, approved_by: a.lab.moisture.approved_by || null } : null,
        result: a.lab.result || 'PENDING', approved_by: a.lab.approved_by || null, approved_at: a.lab.approved_at || null, rejected: !!a.lab.rejected })) }));
    delete e.items; items.push(e);
  } // header + lab_state + ready

  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1) };
}

// lots of a material with their lab state (replacement-stock picker)
async function listLots(q) {
  const materialId = v.toId(q.material_id, 'material');
  const preReq = !!(await lab.requirementsOf(pool, 'RAW_MATERIAL', materialId)).PRE_SENSORY;
  const [ls] = await pool.query(
    `SELECT l.id, l.lot_no, l.source, l.remaining_qty, l.po_approved, l.lab_test_id AS po_test_id, g.grn_no, pt.test_no AS po_test_no, m.unit
       FROM stock_lots l JOIN materials m ON m.id = l.material_id LEFT JOIN grn_details gd ON gd.id = l.grn_detail_id LEFT JOIN grn_master g ON g.id = gd.grn_id
       LEFT JOIN lab_tests pt ON pt.id = l.lab_test_id
      WHERE l.material_id = ? AND l.status = 'ACTIVE' AND l.remaining_qty > 0 ORDER BY (l.source = 'OPENING') DESC, l.id`, [materialId]);
  const [ts] = ls.length ? await pool.query(
    `SELECT t.id, t.test_no, t.lot_id, t.result, t.attempt_no, t.approved_at, t.qc_approved_qty, t.qc_remarks, t.sample_weight_g, t.tare_weight_g, t.total_weight_g, t.moisture_pct, t.started_at, t.ended_at
      FROM lab_tests t WHERE t.stage = 'PRE_BATCH' AND t.is_current = 1 AND (t.test_type IS NULL OR t.test_type = 'COOKING') AND t.lot_id IN (?) ORDER BY t.id`, [ls.map((l) => l.id)]) : [[]];

  const byLot = new Map(ts.map((t) => [t.lot_id, t]));
  return { items: ls.map((l) => ({ id: l.id, lot_no: l.lot_no, source: l.source, grn_no: l.grn_no, unit: l.unit, remaining_qty: Number(l.remaining_qty), lab: labOf(l, byLot.get(l.id), preReq) })) };
}

/* Approve / Reject of a pre-sensory test: services/labApprovalService.js (right of the test's own module, never the person who entered it) */
async function invalidateLot(lotIdRaw, body, userId, ip) {
  const lotId = v.toId(lotIdRaw, 'stock lot');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[l]] = await conn.query('SELECT id, lot_no FROM stock_lots WHERE id = ? FOR UPDATE', [lotId]);
    if (!l) throw new AppError('Stock lot not found', 404);
    await conn.query('UPDATE stock_lots SET po_approved = 0, invalid_reason = ? WHERE id = ?', [reason, lotId]);
    await conn.query(
      "UPDATE lab_tests SET qc_approved_qty = 0, qc_remarks = ? WHERE stage = 'PRE_BATCH' AND lot_id = ? AND is_current = 1 AND approved_at IS NOT NULL",
      [`Invalidated: ${reason}`.slice(0, 255), lotId]);
    await audit({ userId, action: 'UPDATE', table: 'stock_lots', recordId: lotId, newValues: { invalidated: true, reason }, ip }, conn);
    return { id: lotId, lot_no: l.lot_no, invalidated: true };
  });
}

/* ------------------------------ used by batchService.start (inside its transaction) ------------------------------ */
// require_all = the recipe has Pre-Sensory ON: every material of the batch must be in this plan
async function authorizeBatchStart(conn, { plan_id, product_id, recipe_id, items, require_all = false }) {

  const [[p]] = await conn.query('SELECT * FROM prebatch_plans WHERE id = ? FOR UPDATE', [plan_id]);
  if (!p) throw new AppError('Pre Sensory plan not found', 404);
  if (p.status !== 'OPEN') throw new AppError(`Pre Sensory plan ${p.plan_no} is ${p.status.toLowerCase()}. Create a new plan for this batch`, 409);
  if (p.product_id !== product_id || p.recipe_id !== recipe_id) throw new AppError(`Pre Sensory plan ${p.plan_no} is for a different product / recipe`, 409);
  const ev = await evaluatePlan(conn, plan_id, true);
  if (!ev.ready) {
    const e = new AppError(`Batching cannot start: ${ev.lab_state_text.toLowerCase()}. ${ev.blockers.slice(0, 3).join('; ')}`, 409);
    e.labBlock = { plan: { id: ev.id, plan_no: ev.plan_no, product_name: ev.product_name }, pending: ev.pending_approvals || [] };   // alert sent by the caller after rollback
    throw e;
  }
  const byMaterial = new Map();
  for (const x of items) {
    const it = ev.items.find((i) => i.material_id === x.material_id);
        if (!it) {
     if (require_all) {
        const [[m]] = await conn.query('SELECT material_name FROM materials WHERE id = ?', [x.material_id]);
        throw new AppError(`${m ? m.material_name : 'A material'} is not in the pre sensory plan ${p.plan_no}. This recipe needs the Pre-Sensory Test for every material: create a plan that includes it`, 409);
      }
      continue;   // recipe without Pre-Sensory: a material outside the plan is batched from normal stock

    }
    const kg = r3(x.quantity_kg);
    if (!(kg > 0)) throw new AppError(`${it.material_name}: enter the actual quantity`, 409);
    if (kg > it.max_batch_kg + EPS) throw new AppError(`${it.material_name}: only ${it.max_batch_kg} kg is available in the checked stock lot(s) (sample taken ${it.sample_consumed_kg} kg). You entered ${kg} kg. Create another pre sensory process for more stock`, 409);
    let left = r3(kg * (FACTOR[String(it.unit).toUpperCase()] || 1));
    const out = [];
    for (const a of it.allocations) {            // only the approved lots of this plan, FIFO
      if (left <= EPS) break;
      const take = Math.min(left, a.available_qty);
      if (take > 0) out.push({ lot_id: a.lot_id, qty: r3(take), basis: a.lab.basis, test_id: a.lab.test_id || null });
      left = r3(left - take);
    }
    if (left > EPS) throw new AppError(`${it.material_name}: insufficient approved stock for ${kg} kg`, 409);
    byMaterial.set(x.material_id, out);
  }
  return { plan: ev, byMaterial };
}
async function markUsed(conn, planId, batchId) {
  await conn.query("UPDATE prebatch_plans SET status = 'USED', batch_id = ? WHERE id = ?", [batchId, planId]);
  await conn.query('UPDATE batch_master SET prebatch_plan_id = ? WHERE id = ?', [planId, batchId]);
}
const toStockQty = (qty, unit, matUnit) => r3((unit === 'GRAM' ? qty / 1000 : qty) * (FACTOR[String(matUnit).toUpperCase()] || 1));

// Sample physically taken from ONE lot. Idempotent: one sample per test chain (root test), a repeated call changes nothing.
async function confirmSample(allocIdRaw, body, userId, ip) {
  const allocId = v.toId(allocIdRaw, 'plan lot');
  return withTransaction(async (conn) => {
  const r = await takeSample(conn, allocId, body || {}, userId, ip);
    return { ...r, plan: await evaluatePlan(conn, r.plan_id) };
  });
}
// inside the caller's transaction (plan save / "Confirm sample taken" for a retest). Returns { duplicate, sample_id, test_id, plan_id }
async function takeSample(conn, allocId, body, userId, ip) {
  


  const [[a]] = await conn.query(
      `SELECT a.id, a.item_id, a.lot_id, a.qty, a.sample_qty AS taken, i.plan_id, i.material_id, i.sample_qty AS def_qty, i.sample_unit AS def_unit,
              p.status, p.plan_no, m.unit, m.material_name, l.po_approved, l.lot_no
         FROM prebatch_allocations a JOIN prebatch_plan_items i ON i.id = a.item_id JOIN prebatch_plans p ON p.id = i.plan_id
         JOIN materials m ON m.id = i.material_id JOIN stock_lots l ON l.id = a.lot_id WHERE a.id = ? FOR UPDATE`, [allocId]);
    if (!a) throw new AppError('Plan lot not found', 404);
    if (a.status !== 'OPEN') throw new AppError(`Plan ${a.plan_no} is ${a.status.toLowerCase()}`, 409);
    // one physical sample per lot attempt, linked to the Cooking test; the Moisture test of the same lot uses it (no second stock deduction)
    const [[t]] = await conn.query("SELECT * FROM lab_tests WHERE stage = 'PRE_BATCH' AND lot_id = ? AND plan_id = ? AND is_current = 1 AND (test_type IS NULL OR test_type = 'COOKING') FOR UPDATE", [a.lot_id, a.plan_id]);
    if (!t) throw new AppError('No lab test request for this lot', 404);
const root = t.root_test_id || t.id;

const [[ex]] = await conn.query(
  'SELECT * FROM prebatch_samples WHERE lab_test_id = ? FOR UPDATE',
  [t.id]
);


if (ex) return { duplicate: true, sample_id: ex.id, test_id: t.id, plan_id: a.plan_id };

    if (t.approved_at) throw new AppError('This test has already been decided', 409);

    const qtyIn = body.sample_qty !== undefined && body.sample_qty !== '' ? body.sample_qty : a.def_qty;
    const unit = body.sample_unit ? P.enumOf(body.sample_unit, ['GRAM', 'KG'], 'Sample unit') : a.def_unit;
    if (qtyIn == null || !unit) throw new AppError('Enter the lab sample quantity and its unit');
    const qty = v.positive(qtyIn, 'Sample quantity', { max: 1000000 });
    const stockQty = toStockQty(qty, unit, a.unit);
    if (!(stockQty > 0)) throw new AppError('Sample quantity is too small');
    // Attempt 1 uses the remaining planned quantity.
// Retest uses the configured sample quantity again.
const cap = Number(t.attempt_no) > 1
  ? (a.def_qty == null ? null : toStockQty(a.def_qty, a.def_unit, a.unit))
  : r3(Number(a.qty) - Number(a.taken));

if (cap != null && stockQty > cap + EPS) {
  throw new AppError(
    `The sample cannot be more than ${cap} ${a.unit} for lot ${a.lot_no}`,
    409
  );
}

    // separate stock transaction (material card shows it as an issue), then the same lot is reduced. Negative stock is refused by both.
    const txn = await stock.postTxn(conn, {
      material_id: a.material_id, direction: 'OUT', txn_type: 'LAB_SAMPLE_CONSUMPTION', qty: stockQty, txn_date: v.date(null),
      issue_type: 'SAMPLE', purpose: `Lab sample ${t.test_no} (pre-batch ${a.plan_no}, lot ${a.lot_no})`, reference_type: 'LAB_SAMPLE', reference_no: t.test_no,
      entered_by: userId, skip_lot_sync: true,
    });
    await lots.consumeSample(conn, a.lot_id, stockQty);
    const [r] = await conn.query(
      `INSERT INTO prebatch_samples (plan_id, item_id, alloc_id, lot_id, material_id, root_test_id, lab_test_id, sample_qty, sample_unit, stock_qty, stock_txn_id, collected_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, [a.plan_id, a.item_id, a.id, a.lot_id, a.material_id, root, t.id, qty, unit, stockQty, txn.txn_id, userId]);
    await conn.query('UPDATE prebatch_allocations SET sample_qty = sample_qty + ? WHERE id = ?', [stockQty, a.id]);
    await conn.query(
  'UPDATE lab_tests SET sample_weight_g = ? WHERE id = ?',
  [unit === 'GRAM' ? qty : r3(qty * 1000), t.id]
);
    await audit({ userId, action: 'CREATE', table: 'prebatch_samples', recordId: r.insertId,
      newValues: { plan_id: a.plan_id, lot_id: a.lot_id, lab_test_id: t.id, sample_qty: qty, sample_unit: unit, stock_qty: stockQty, stock_txn_id: txn.txn_id }, ip }, conn);
    return { duplicate: false, sample_id: r.insertId, stock_txn_id: txn.txn_id, test_id: t.id, plan_id: a.plan_id };
}
async function listSamples(idRaw) {
  const id = v.toId(idRaw, 'pre sensory plan');
  const [rows] = await pool.query(
    `SELECT s.*, l.lot_no, m.material_name, t.test_no, u.full_name AS collected_by_name FROM prebatch_samples s JOIN stock_lots l ON l.id = s.lot_id
       JOIN materials m ON m.id = s.material_id LEFT JOIN lab_tests t ON t.id = s.lab_test_id JOIN users u ON u.id = s.collected_by WHERE s.plan_id = ? ORDER BY s.id`, [id]);
  return { items: rows };
}
// materials of a recipe that need the pre sensory check (Material Master flag)
// Recipe Management decides it: Pre-Sensory ON -> every material of the recipe; OFF -> none (a plan is then optional)

async function requiredMaterials(q) {
  const recipeId = v.toId(q.recipe_id, 'recipe');
    const f = await recipeLab.flagsOf(pool, recipeId);

  const [rows] = await pool.query('SELECT DISTINCT material_id FROM recipe_details WHERE recipe_id = ?', [recipeId]);
    return { material_ids: f.PRE_SENSORY ? rows.map((r) => r.material_id) : [], pre_sensory: !!f.PRE_SENSORY, pre_sensory_moisture: moistureNeeded(f) };

  const ids = [];
  for (const r of rows) if ((await lab.requirementsOf(pool, 'RAW_MATERIAL', r.material_id)).PRE_SENSORY) ids.push(r.material_id);
  return { material_ids: ids };
}
module.exports = { _combine: combine, _partText: partText, createPlan, getPlan, listPlans, listLots, reallocate, cancelPlan, moistureNeeded, authorizeBatchStart, markUsed, evaluatePlan ,confirmSample, listSamples, requiredMaterials};