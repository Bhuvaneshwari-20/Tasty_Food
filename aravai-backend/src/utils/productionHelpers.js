// Shared by blendingService and packingService.
const AppError = require('./AppError');
const v = require('./validate');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const pad = (n) => String(n).padStart(2, '0');

// Pack covers: false = Packing takes covers out by PIECES only (the kg balance of the cover is not reduced).
//              true  = Packing also takes the matching kg out (pieces x average weight of one cover in stock).
const DEDUCT_KG = false;

const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;

// 'YYYY-MM-DD' that really exists (rejects 2026-02-31)
function reqDate(val, label) {
  const s = v.clean(val);
  if (!s || !DATE_RE.test(s)) throw new AppError(`${label} must be a valid date (YYYY-MM-DD)`);
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) throw new AppError(`${label} is not a real date`);
  return s;
}

function reqTime(val, label) {
  const s = v.clean(val);
  if (!s || !TIME_RE.test(s)) throw new AppError(`${label} must be a valid time (HH:mm, 24 hour)`);
  return s;
}

// whole number >= 0 (empty -> 0)
function wholeNum(val, label, { max = 1000000 } = {}) {
  const n = v.num(val, label, { max, decimals: 0 });
  if (!Number.isInteger(n)) throw new AppError(`${label} must be a whole number`);
  return n;
}

// 'YYYY-MM-DD' + 'HH:mm' (+ minutes) -> 'YYYY-MM-DD HH:mm:00' for a DATETIME column
function dateTimeStr(date, time, addMinutes = 0) {
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  const dt = new Date(y, m - 1, d, hh, mm + addMinutes, 0);
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())} ${pad(dt.getHours())}:${pad(dt.getMinutes())}:00`;
}

// Lock the batch row and make sure it is at the expected stage.
async function lockBatch(conn, batchId, stage) {
  const [rows] = await conn.query('SELECT * FROM batch_master WHERE id = ? FOR UPDATE', [batchId]);
  if (!rows.length) throw new AppError('Batch not found', 404);
  const b = rows[0];
  if (['COMPLETED', 'CANCELLED'].includes(b.status)) throw new AppError(`Batch ${b.batch_no} is already ${b.status.toLowerCase()}`, 409);
  // a batch on hold must be resumed first (saving here would otherwise set it back to IN_PROGRESS without anybody resuming it)
  if (b.status === 'ON_HOLD') throw new AppError(`Batch ${b.batch_no} is on hold${b.hold_reason ? ` (${b.hold_reason})` : ''}. Resume it first`, 409);
  if (b.current_stage !== stage) {
    throw new AppError(`Batch ${b.batch_no} is at the ${b.current_stage} stage. ${stage} can only be entered for batches at the ${stage} stage`, 409);
  }
  return b;
}

async function checkMachine(conn, machineId, type) {
  const [rows] = await conn.query('SELECT id, machine_name, machine_type, status FROM machine_master WHERE id = ?', [machineId]);
  if (!rows.length) throw new AppError('Selected machine does not exist');
  const m = rows[0];
  if (m.machine_type !== type) throw new AppError(`${m.machine_name} is not a ${type.toLowerCase()} machine`);
  if (!['ACTIVE', 'IDLE'].includes(m.status)) throw new AppError(`${m.machine_name} is ${m.status.replace('_', ' ').toLowerCase()} and cannot be used`);
  return m;
}

// Machine of a production stage = the weighing machine chosen in Batching (batch_master.weighing_machine_id).
// Older batches without one still pick a machine of the stage's type. Returns the machine id to store.
async function stageMachine(db, batchId, bodyMachineId, type) {
  if (batchId) {
    const [[b]] = await db.query('SELECT weighing_machine_id FROM batch_master WHERE id = ?', [batchId]);
    if (b && b.weighing_machine_id) return b.weighing_machine_id;
  }
  if (!bodyMachineId) throw new AppError('Select a machine');
  const m = await checkMachine(db, bodyMachineId, type);
  return m.id;
}

async function checkUsers(conn, ids) {
  const uniq = [...new Set(ids.filter(Boolean))];
  const [rows] = await conn.query('SELECT id FROM users WHERE id IN (?) AND is_active = 1', [uniq]);
  if (rows.length !== uniq.length) throw new AppError('Done by / Checked by must be active users');
}

// Reduce raw-material stock and write the ledger row (Material Stock Card). Returns the ledger row id.
// Goes through stockService.postTxn, so the issue is saved with the average cost BEFORE the deduction like every other issue.
// Weights on the forms are in kg, so only KG / GRAM stocked materials can be issued here.
async function issueRawMaterial(conn, { materialId, weightKg, date, batch, userId, purpose }) {
  const [rows] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ?', [materialId]);
  if (!rows.length) throw new AppError('Material not found', 404);
  const m = rows[0];
  const factor = m.unit === 'KG' ? 1 : m.unit === 'GRAM' ? 1000 : null;
  if (!factor) throw new AppError(`${m.material_name} is stocked in ${m.unit}, so it cannot be issued by weight (kg)`);
  const res = await require('../services/stockService').postTxn(conn, {
    material_id: m.id, direction: 'OUT', txn_type: 'ISSUE', qty: r3(weightKg * factor), txn_date: date, issue_type: 'PRODUCTION', purpose,
    reference_type: 'BATCH', reference_no: batch.batch_no, batch_id: batch.id, entered_by: userId, skip_lot_sync: true,
  });
  return res.txn_id;
}

// Take pack covers out of stock by PIECES (materials.cover_pcs) and write a cover_pcs_ledger line.
// DEDUCT_KG = false: only the pieces go down. DEDUCT_KG = true: the kg also goes down through postTxn
// (pieces x average weight of one cover = stock kg / pieces in stock).
async function issueCover(conn, { materialId, pcs, date, batch, userId, purpose, packingId = null }) {
  const [[m]] = await conn.query(
    'SELECT id, material_name, unit, material_type, current_stock, cover_pcs FROM materials WHERE id = ? FOR UPDATE', [materialId]);
  if (!m) throw new AppError('Cover material not found', 404);
  if (m.material_type !== 'COVER') throw new AppError(`${m.material_name} is not a cover material`);
  const bal = Number(m.cover_pcs || 0);
  if (pcs > bal) throw new AppError(`${m.material_name}: only ${bal} covers in stock, ${pcs} needed`, 409);

  let kg = 0;
  let txnId = null;
  if (DEDUCT_KG) {
    if (m.unit !== 'KG') throw new AppError(`${m.material_name} must be stocked in KG`);
    const stockKg = Number(m.current_stock);
    kg = pcs === bal ? stockKg : r3((stockKg * pcs) / bal);   // the last covers take the exact rest, so no kg is left behind
    if (kg > 0) {
      const res = await require('../services/stockService').postTxn(conn, {
        material_id: m.id, direction: 'OUT', txn_type: 'ISSUE', qty: kg, txn_date: date, issue_type: 'PRODUCTION', purpose,
        reference_type: 'BATCH', reference_no: batch.batch_no, batch_id: batch.id, entered_by: userId, skip_lot_sync: true,
      });
      txnId = res.txn_id;
    }
  }
  await conn.query('UPDATE materials SET cover_pcs = GREATEST(COALESCE(cover_pcs, 0) - ?, 0) WHERE id = ?', [pcs, m.id]);
  await conn.query(
    `INSERT INTO cover_pcs_ledger (material_id, txn_date, direction, pcs, kg, reference_no, packing_id, batch_id, stock_txn_id, remarks, created_by)
     VALUES (?,?,'OUT',?,?,?,?,?,?,?,?)`, [m.id, date, pcs, kg, batch.batch_no, packingId, batch.id, txnId, purpose, userId]);
  return { txn_id: txnId, pcs, kg };
}

module.exports = { r2, r3, reqDate, reqTime, wholeNum, dateTimeStr, lockBatch, checkMachine, stageMachine, checkUsers, issueRawMaterial, issueCover };