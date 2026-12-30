// Stock lots = shadow ledger of materials.current_stock. One lot per GRN line, per manual receipt, plus one OPENING lot.
// stockService.postTxn keeps it in step (onStockMove). Batching consumes lots explicitly (consume / restoreForBatch).
const AppError = require('../utils/AppError');

const EPS = 0.0005;
const r3 = (n) => Math.round(Number(n || 0) * 1e6) / 1e6;
const missing = (e) => e && e.code === 'ER_NO_SUCH_TABLE';
const ORDER = "ORDER BY (source = 'OPENING') DESC, id";

async function setRemaining(conn, id, rem) {
  await conn.query('UPDATE stock_lots SET remaining_qty = ?, status = ? WHERE id = ?', [rem, rem <= EPS ? 'CLOSED' : 'ACTIVE', id]);
}
async function takeFrom(conn, lots, qty) {
  let left = r3(qty);
  for (const l of lots) {
    if (left <= EPS) break;
    const t = Math.min(left, Number(l.remaining_qty));
    await setRemaining(conn, l.id, r3(Number(l.remaining_qty) - t));
    left = r3(left - t);
  }
  return left;
}
// HOLD: a GRN lot with a failed (or rejected) raw material test, until a later attempt is approved. Worked out live, nothing stored.
const HELD = `(l.grn_detail_id IS NOT NULL
  AND EXISTS (SELECT 1 FROM lab_tests f WHERE f.grn_detail_id = l.grn_detail_id AND f.stage = 'RAW_MATERIAL'
               AND (f.result = 'FAIL' OR (f.approved_at IS NOT NULL AND f.qc_approved_qty = 0)))
  AND NOT EXISTS (SELECT 1 FROM lab_tests p WHERE p.grn_detail_id = l.grn_detail_id AND p.stage = 'RAW_MATERIAL' AND p.is_current = 1
               AND p.approved_at IS NOT NULL AND p.qc_approved_qty > 0))`;
const heldLots = (db, materialId) => db.query(
  `SELECT l.id, l.grn_detail_id, l.remaining_qty FROM stock_lots l WHERE l.material_id = ? AND l.status = 'ACTIVE' AND l.remaining_qty > 0 AND ${HELD}`, [materialId]);
const heldQty = async (db, materialId) => r3((await heldLots(db, materialId))[0].reduce((s, x) => s + Number(x.remaining_qty), 0));
const activeLots = async (conn, materialId) => (await conn.query(
  `SELECT l.id, l.remaining_qty, l.po_approved, l.lab_test_id, l.source FROM stock_lots l WHERE l.material_id = ? AND l.status = 'ACTIVE' AND l.remaining_qty > 0 AND NOT ${HELD} ${ORDER} FOR UPDATE`, [materialId]))[0];

async function addToOpening(conn, materialId, qty) {
  const [[l]] = await conn.query("SELECT id FROM stock_lots WHERE lot_no = ? FOR UPDATE", [`OPEN-${materialId}`]);
  if (!l) {
    await conn.query("INSERT INTO stock_lots (material_id, source, lot_no, initial_qty, remaining_qty) VALUES (?, 'OPENING', ?, ?, ?)", [materialId, `OPEN-${materialId}`, qty, qty]);
    return;
  }
  await conn.query("UPDATE stock_lots SET initial_qty = initial_qty + ?, remaining_qty = remaining_qty + ?, status = 'ACTIVE' WHERE id = ?", [qty, qty, l.id]);
}
// every manual receipt / correction-in is its own lot, so it can never inherit another lot's lab approval
async function addManualLot(conn, materialId, qty, txnId) {
  const no = `MAN-${txnId}`;
  const [[l]] = await conn.query('SELECT id FROM stock_lots WHERE lot_no = ? FOR UPDATE', [no]);
  if (l) { await conn.query("UPDATE stock_lots SET initial_qty = initial_qty + ?, remaining_qty = remaining_qty + ?, status = 'ACTIVE' WHERE id = ?", [qty, qty, l.id]); return; }
  await conn.query("INSERT INTO stock_lots (material_id, source, lot_no, initial_qty, remaining_qty) VALUES (?, 'MANUAL', ?, ?, ?)", [materialId, no, qty, qty]);
}
async function createGrnLot(conn, { material_id, grn_detail_id, lot_no, qty, lab_test_id = null, po_approved = 0 }) {
  await conn.query(
    "INSERT INTO stock_lots (material_id, source, grn_detail_id, lot_no, initial_qty, remaining_qty, po_approved, lab_test_id) VALUES (?, 'GRN', ?, ?, ?, ?, ?, ?)",
    [material_id, grn_detail_id, lot_no, qty, qty, po_approved ? 1 : 0, po_approved ? lab_test_id : null]);
}
async function reduceFifo(conn, materialId, qty) { await takeFrom(conn, await activeLots(conn, materialId), qty); }
async function reduceGrnLot(conn, grnDetailId, qty) {
  const [rows] = await conn.query('SELECT id, remaining_qty FROM stock_lots WHERE grn_detail_id = ? FOR UPDATE', [grnDetailId]);
  await takeFrom(conn, rows, qty);
}
async function lotOfGrnLine(conn, grnDetailId) {
  const [[l]] = await conn.query('SELECT id, initial_qty, remaining_qty FROM stock_lots WHERE grn_detail_id = ? FOR UPDATE', [grnDetailId]);
  return l || null;
}

// called by stockService.postTxn (unless skip_lot_sync)
async function onStockMove(conn, t) {
  try {
    const qty = r3(t.qty);
    if (!(qty > 0)) return;
    if (t.direction === 'IN') { await addManualLot(conn, t.material_id, qty, t.txn_id); return; }
    if (t.grn_detail_id) { await reduceGrnLot(conn, t.grn_detail_id, qty); return; }
    await reduceFifo(conn, t.material_id, qty);
  } catch (e) { if (!missing(e)) throw e; }
}

// A manual receipt was edited by `delta` (stock unit). Its own lot (MAN-<txnId>) follows the change first;
// only what that lot no longer has (already used) comes out of the other lots, oldest first.
async function adjustReceiptLot(conn, materialId, txnId, delta) {
  try {
    const d = r3(delta);
    if (Math.abs(d) <= EPS) return;
    if (d > 0) { await addManualLot(conn, materialId, d, txnId); return; }
    const [[own]] = await conn.query('SELECT id, initial_qty, remaining_qty FROM stock_lots WHERE lot_no = ? AND material_id = ? FOR UPDATE', [`MAN-${txnId}`, materialId]);
    let left = -d;
    if (own) {
      const t = Math.min(left, Number(own.remaining_qty));
      await conn.query('UPDATE stock_lots SET initial_qty = GREATEST(initial_qty - ?, 0) WHERE id = ?', [left, own.id]);
      await setRemaining(conn, own.id, r3(Number(own.remaining_qty) - t));
      left = r3(left - t);
    }
    if (left > EPS) await reduceFifo(conn, materialId, left);
  } catch (e) { if (!missing(e)) throw e; }
}

// lots may drift when stock is changed outside postTxn: make the lots add up to materials.current_stock again
async function reconcile(conn, materialId) {
  const [[m]] = await conn.query('SELECT current_stock FROM materials WHERE id = ? FOR UPDATE', [materialId]);
  const [[s]] = await conn.query("SELECT COALESCE(SUM(remaining_qty), 0) AS n FROM stock_lots WHERE material_id = ? AND status = 'ACTIVE'", [materialId]);
  const diff = r3(Number(m.current_stock) - Number(s.n));
  if (diff > EPS) await addToOpening(conn, materialId, diff);
  else if (diff < -EPS) await reduceFifo(conn, materialId, -diff);
}

// PRE_BATCH test that currently approves a lot: Map(lot_id -> test_id)
async function validTests(db, lotIds) {
  const out = new Map();
  if (!lotIds.length) return out;
  const [rows] = await db.query(
    `SELECT id, lot_id FROM lab_tests WHERE stage = 'PRE_BATCH' AND is_current = 1 AND result = 'PASS' AND approved_at IS NOT NULL
        AND qc_approved_qty > 0 AND lot_id IN (?)`, [lotIds]);
  rows.forEach((r) => out.set(r.lot_id, r.id));
  return out;
}

// FIFO over lots that are lab-approved (PO test reused, or a valid pre-batch test). qty in stock unit.
async function pickValid(conn, materialId, qty, name = 'Material', { ownTest = false } = {}) {
  const lots = await activeLots(conn, materialId);
  const vt = await validTests(conn, lots.map((l) => l.id));
  let left = r3(qty);
  const out = [];
  for (const l of lots) {
    const po = !ownTest && Number(l.po_approved) === 1;   // ownTest: Pre Sensory ON, only a lot's own pre sensory approval counts
    if (left <= EPS) break;
    if (!po && !vt.has(l.id)) continue;
    const t = Math.min(left, Number(l.remaining_qty));
    out.push({ lot_id: l.id, qty: r3(t), basis: po ? 'PO_TEST' : 'PRE_BATCH', test_id: po ? l.lab_test_id : vt.get(l.id) });
    left = r3(left - t);
  }
  if (left > EPS) throw new AppError(`${name}: only ${r3(qty - left)} of lab-approved stock is available (needs ${r3(qty)}). Stock without an approved lab test cannot be used in a batch`, 409);
  return out;
}

// takes quantity out of the chosen lots and links the lab test to the batch consumption
async function consume(conn, { allocations, batch_id, batching_detail_id, material_id, stock_txn_id }) {
  for (const a of allocations || []) {
    const [[l]] = await conn.query('SELECT id, remaining_qty FROM stock_lots WHERE id = ? FOR UPDATE', [a.lot_id]);
    if (!l || Number(l.remaining_qty) + EPS < a.qty) throw new AppError('A stock lot changed while the batch was being saved. Reload and try again', 409);
    await setRemaining(conn, l.id, r3(Number(l.remaining_qty) - a.qty));
    await conn.query(
      `INSERT INTO batch_lot_usage (batch_id, batching_detail_id, material_id, stock_lot_id, qty, lab_test_id, approval_basis, stock_txn_id) VALUES (?,?,?,?,?,?,?,?)`,
      [batch_id, batching_detail_id || null, material_id, a.lot_id, a.qty, a.test_id || null, a.basis, stock_txn_id || null]);
  }
}

// material taken out of a batch (edit / delete): the quantity goes back to the lots it came from
async function restoreForBatch(conn, { batch_id, material_id, qty }) {
  let left = r3(qty);
  const [rows] = await conn.query(
    'SELECT id, stock_lot_id, qty, returned_qty FROM batch_lot_usage WHERE batch_id = ? AND material_id = ? AND qty > returned_qty ORDER BY id DESC FOR UPDATE', [batch_id, material_id]);
  for (const u of rows) {
    if (left <= EPS) break;
    const back = Math.min(left, r3(Number(u.qty) - Number(u.returned_qty)));
    await conn.query("UPDATE stock_lots SET remaining_qty = remaining_qty + ?, status = 'ACTIVE' WHERE id = ?", [back, u.stock_lot_id]);
    await conn.query('UPDATE batch_lot_usage SET returned_qty = returned_qty + ? WHERE id = ?', [back, u.id]);
    left = r3(left - back);
  }
   // more came back than was taken from lots: a batch made before lot tracking, or one that used more than the stock.
  // The lots are made to add up to the stock again (the stock itself is already corrected), so nothing appears twice.
  if (left > EPS) await reconcile(conn, material_id);

}

// lab sample: takes the quantity out of ONE specific lot (never FIFO), refuses to go below zero
async function consumeSample(conn, lotId, qty) {
  const [[l]] = await conn.query('SELECT id, lot_no, remaining_qty FROM stock_lots WHERE id = ? FOR UPDATE', [lotId]);
  if (!l) throw new AppError('Stock lot not found', 404);
  if (Number(l.remaining_qty) + EPS < qty) throw new AppError(`Lot ${l.lot_no} has only ${l.remaining_qty} left. The sample (${r3(qty)}) is more than the lot quantity`, 409);
  await setRemaining(conn, l.id, r3(Number(l.remaining_qty) - qty));
}

module.exports = { EPS, r3, onStockMove, adjustReceiptLot, createGrnLot, lotOfGrnLine, reconcile, validTests, pickValid, consume, restoreForBatch, addToOpening, consumeSample, heldLots, heldQty };