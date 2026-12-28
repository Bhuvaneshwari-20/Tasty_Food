const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql, entryCodeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const h = require('../utils/productionHelpers');

// ---- QC gate: only Lab Test PASS + QC approved powder can be packed ----
const PACK_OK = ['APPROVED', 'PARTIAL', 'LEGACY_APPROVED'];
const PACK_OK_SQL = "b.fp_qc_status IN ('APPROVED','PARTIAL','LEGACY_APPROVED')";
// kg that may be packed: QC approved kg (blended kg for batches from before Lab Testing)
const CAP_SQL = "(CASE WHEN b.fp_qc_status IN ('APPROVED','PARTIAL') THEN COALESCE(b.fp_qc_approved_kg, 0) ELSE b.current_output_kg END)";
// kg already packed in a batch (cancelled entries do not count)
const PACKED_SQL = "COALESCE((SELECT SUM(pd.total_packing_weight) FROM packing_details pd WHERE pd.batch_id = b.id AND pd.status <> 'CANCELLED'), 0)";
// kg kept as remaining masala before / during packing: this powder is not available for packets any more
const ASIDE_SQL = "COALESCE((SELECT SUM(la.quantity_kg) FROM loose_masala la WHERE la.batch_id = b.id AND la.source = 'SET_ASIDE'), 0)";
const asideKg = async (conn, batchId) => {
  const [[r]] = await conn.query("SELECT COALESCE(SUM(quantity_kg), 0) AS kg FROM loose_masala WHERE batch_id = ? AND source = 'SET_ASIDE'", [batchId]);
  return Number(r.kg);
};
const packLimit = (b) => (['APPROVED', 'PARTIAL'].includes(b.fp_qc_status) ? Number(b.fp_qc_approved_kg || 0) : Number(b.current_output_kg));
function assertQc(b) {
  if (!PACK_OK.includes(b.fp_qc_status)) {
    throw new AppError(`Batch ${b.batch_no} cannot be packed: finished-product QC is ${String(b.fp_qc_status).replace(/_/g, ' ').toLowerCase()}. Packing is allowed only after Lab Test PASS and QC approval`, 409);
  }
}

// QC is skipped only when the recipe selected no finished test and none was ever created for the batch
async function qcSkipped(db, b) {
  if (!b.lab_snapshot || ['REJECTED', 'HOLD'].includes(b.fp_qc_status)) return false;
  if (await require('../utils/finalLab').finalLabNeeded(db, b)) return false;
  const [[t]] = await db.query("SELECT COUNT(*) AS n FROM lab_tests WHERE batch_id = ? AND stage = 'FINISHED_PRODUCT' AND is_current = 1", [b.id]);
  return Number(t.n) === 0;
}
async function assertPackQc(db, b) {
  if (PACK_OK.includes(b.fp_qc_status) || (await qcSkipped(db, b))) return;
  assertQc(b);
}
// the ONE rule used by the dropdown and by Save
async function assertPackable(db, b) {
  await assertPackQc(db, b);
  if (b.lab_snapshot) {
    await require('./labSampleService').assertBlendTestsDone(db, b.id);
    await require('../utils/finalLab').assertPostBatchUnprocessed(db, b.id);
  }
}

/* ---------- dropdown data for the form ---------- */
async function lookups() {
  const [batches] = await pool.query(
    `SELECT b.id, b.batch_no, b.product_id, p.product_name, ${CAP_SQL} AS current_output_kg, b.fp_qc_status,
            wm.id AS weighing_machine_id, wm.machine_code AS weighing_machine_code, wm.machine_name AS weighing_machine_name, b.lab_snapshot,
            ${PACKED_SQL} + ${ASIDE_SQL} AS packed_kg,   -- packed + kept as remaining masala
            COALESCE((SELECT SUM(bd.weighed_qty) FROM batching_details bd WHERE bd.batch_id = b.id), 0) AS batching_kg,
            (SELECT DATE_FORMAT(MAX(g.grind_date), '%Y-%m-%d') FROM grinding_details g
              WHERE g.batch_id = b.id AND g.status <> 'REJECTED') AS grinding_date
       FROM batch_master b JOIN product_master p ON p.id = b.product_id
       LEFT JOIN machine_master wm ON wm.id = b.weighing_machine_id
      WHERE b.current_stage = 'PACKING' AND b.status IN ('OPEN','IN_PROGRESS') AND (${PACK_OK_SQL} OR b.lab_snapshot IS NOT NULL)
        AND ${CAP_SQL} - ${PACKED_SQL} - ${ASIDE_SQL} > 0.001   -- nothing left to pack = not offered
      ORDER BY b.id DESC`);
  const [machines] = await pool.query(
    "SELECT id, machine_code, machine_name, print_code, print_codes FROM machine_master WHERE machine_type = 'PACKING' AND status IN ('ACTIVE','IDLE') ORDER BY machine_name");
  const [rates] = await pool.query(
    'SELECT id, product_id, sku_code, packing_size_label, weight_grams, mrp, cover_material_id FROM product_packing_rates WHERE is_active = 1 ORDER BY product_id, weight_grams');
  const [covers] = await pool.query(
    `SELECT id, material_name, unit, current_stock, cover_pcs FROM materials
      WHERE material_type = 'COVER' AND unit = 'KG' AND is_active = 1 ORDER BY material_name`);
  const ready = [];
  for (const b of batches) {
    try { await assertPackable(pool, b); ready.push(b); } catch (e) { if (!(e instanceof AppError)) throw e; }
  }
  return { batches: ready, machines, rates, covers };
}

const MAX_LINES = 6;

/* ---------- validation ---------- */
// one pack size row of the form
function cleanLine(body, i, many) {
  const tag = many ? `Pack size ${i + 1}: ` : '';
  const d = {
    packing_rate_id: v.toId(body.packing_rate_id, `${tag}pack size`),
    machine_id: body.machine_id ? v.toId(body.machine_id, 'machine') : null,
    packing_code: v.optStr(body.packing_code, 'Packing code', 50),
    total_bag_count: h.wholeNum(body.total_bag_count, 'Total bag count', { max: 100000000 }),
    rejected_bag_count: h.wholeNum(body.rejected_bag_count, 'Rejected bag count', { max: 100000000 }),
    cover_wastage_count: body.cover_wastage_count === '' || body.cover_wastage_count == null ? 0 : h.wholeNum(body.cover_wastage_count, 'Cover wastage count', { max: 100000000 }),
    auger_count: body.auger_count === '' || body.auger_count == null ? null : h.wholeNum(body.auger_count, 'Auger count', { max: 4000000000 }),
    puller_count: body.puller_count === '' || body.puller_count == null ? null : h.wholeNum(body.puller_count, 'Puller count', { max: 4000000000 }),
        cover_material_id: body.cover_material_id ? v.toId(body.cover_material_id, 'cover') : null,
    production_count: body.production_count === '' || body.production_count == null ? null : h.wholeNum(body.production_count, 'Production count', { max: 4000000000 }),
  };
  if (d.total_bag_count <= 0) throw new AppError(`${tag}Total bag count must be more than 0`);
  if (d.rejected_bag_count > d.total_bag_count) throw new AppError(`${tag}Rejected bags cannot be more than total bags`);
  return d;
}

// shared part (batch, dates, remarks) + body.lines = one row per pack size. A body without "lines" is one pack size (old format).
function cleanInput(body) {
  const raw = Array.isArray(body.lines) && body.lines.length ? body.lines : [body];
  if (raw.length > MAX_LINES) throw new AppError(`At most ${MAX_LINES} pack sizes can be packed in one entry`);
  const d = {
    batch_id: v.toId(body.batch_id, 'batch'),
    packing_date: h.reqDate(body.packing_date, 'Packing date'),
    use_by_date: h.reqDate(body.use_by_date, 'Use by date'),
    remarks: v.optStr(body.remarks, 'Remarks', 255),
    close_batch: body.close_batch === undefined ? false : v.toBool(body.close_batch, 'close_batch'),
    lines: raw.map((r, i) => cleanLine(r, i, raw.length > 1)),
  };
  if (new Set(d.lines.map((l) => l.packing_rate_id)).size !== d.lines.length) throw new AppError('Each pack size can be added only once in one entry');
  if (d.use_by_date <= d.packing_date) throw new AppError('Use by date must be after the packing date');
  return d;
}

/* ---------- submit: one packing entry (row in packing_details) per pack size ---------- */
async function create(body, userId, ip) {
  const d = cleanInput(body);
  return withTransaction(async (conn) => {
    const batch = await h.lockBatch(conn, d.batch_id, 'PACKING');
    await assertPackable(conn, batch);

    // cannot pack more than the QC approved output (blended output for batches from before Lab Testing); ALL rows share this limit
    const [[{ packed }]] = await conn.query(
      "SELECT COALESCE(SUM(total_packing_weight), 0) AS packed FROM packing_details WHERE batch_id = ? AND status <> 'CANCELLED'", [batch.id]);
    const outKg = packLimit(batch);
    const unapprovedKg = h.r3(Math.max(Number(batch.current_output_kg) - outKg, 0)); // blended but not QC approved
    if (!(outKg > 0)) throw new AppError(`Batch ${batch.batch_no} has no QC approved output, so nothing can be packed. Finish blending, Lab Test and QC approval first`);
    let remaining = h.r3(outKg - Number(packed) - await asideKg(conn, batch.id));
    if (remaining <= 0.001) throw new AppError(`Batch ${batch.batch_no} is fully packed. Nothing is left to pack`);

    const made = [];
    let rejectedKgAll = 0;
    let lastId = null;
    for (const [i, L] of d.lines.entries()) {
      const tag = d.lines.length > 1 ? `Pack size ${i + 1}: ` : '';
      const machineId = await h.stageMachine(conn, batch.id, L.machine_id, 'PACKING');

      const [rr] = await conn.query('SELECT * FROM product_packing_rates WHERE id = ? AND is_active = 1', [L.packing_rate_id]);
      if (!rr.length) throw new AppError(`${tag}Selected pack size does not exist or is inactive`);
      const rate = rr[0];
      if (rate.product_id !== batch.product_id) throw new AppError(`${tag}Selected pack size belongs to a different product`);
      const target = Number(rate.weight_grams); // target is always the pack size

      // Stock weights (kg) are bags x pack size. They drive "left in batch" and wastage.
      const accepted = L.total_bag_count - L.rejected_bag_count;
      const totalKg = h.r3((L.total_bag_count * target) / 1000);
      const rejectedKg = h.r3((L.rejected_bag_count * target) / 1000);
      const acceptedKg = h.r3(totalKg - rejectedKg);
      // a rejected bag and an empty (wasted) cover both still used a pouch
      const bagCost = h.r2((L.total_bag_count + L.cover_wastage_count) * Number(rate.bag_material_cost));
      const productionCost = h.r2(accepted * Number(rate.production_rate));

      if (totalKg > remaining + 0.001) {
        throw new AppError(`${tag}Only ${remaining} kg is left in batch ${batch.batch_no}, but this entry packs ${totalKg} kg`);
      }
      remaining = h.r3(remaining - totalKg);
      rejectedKgAll = h.r3(rejectedKgAll + rejectedKg);

      const [pk] = await conn.query(
        `INSERT INTO packing_details (packing_date, use_by_date, packing_code, batch_id, product_id, packing_rate_id, machine_id, bag_size_grams, mrp_snapshot,
           bag_rate_snapshot, bag_material_cost_snapshot, production_rate_snapshot, target_weight, actual_weight, total_bag_count,
           rejected_bag_count, cover_wastage_count, accepted_bag_count, total_packing_weight, rejected_weight, accepted_weight, total_bag_material_cost,
           production_cost, auger_count, puller_count, production_count, operator_id, status, remarks)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'COMPLETED',?)`,
        [d.packing_date, d.use_by_date, L.packing_code, batch.id, batch.product_id, rate.id, machineId, rate.weight_grams, rate.mrp, rate.bag_rate,
          rate.bag_material_cost, rate.production_rate, target, target, L.total_bag_count,
          L.rejected_bag_count, L.cover_wastage_count, accepted, totalKg, rejectedKg, acceptedKg, bagCost,
          productionCost, L.auger_count, L.puller_count, L.production_count, userId, d.remarks]);
      lastId = pk.insertId;
      // covers: packets made + empty covers wasted, taken out by pieces (kg follows)
          const coverMaterialId = L.cover_material_id || rate.cover_material_id || null;
      if (coverMaterialId) {
        const pcs = L.total_bag_count + L.cover_wastage_count;
        const used = await h.issueCover(conn, {
          materialId: coverMaterialId, pcs, date: d.packing_date, batch, userId, packingId: pk.insertId,
          purpose: `Packing ${rate.sku_code} (${L.total_bag_count} packets + ${L.cover_wastage_count} wasted covers)`,
        });
        await conn.query('UPDATE packing_details SET cover_material_id = ?, cover_pcs_used = ?, cover_kg_used = ? WHERE id = ?',
          [coverMaterialId, used.pcs, used.kg, pk.insertId]);
      } else {
        const [[cv]] = await conn.query("SELECT COUNT(*) AS n FROM materials WHERE material_type = 'COVER' AND unit = 'KG' AND is_active = 1");
        if (Number(cv.n) > 0) throw new AppError(`${tag}Select the cover used for ${rate.sku_code}`);
      }
      // accepted bags go into finished goods stock (one row per batch + pack size)
      if (accepted > 0) {
        await conn.query(
          `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock)
           VALUES (?,?,?,?,?,?,?)
           ON DUPLICATE KEY UPDATE produced_qty = produced_qty + VALUES(produced_qty), stock_inward = stock_inward + VALUES(stock_inward),
             available_qty = available_qty + VALUES(available_qty), closing_stock = closing_stock + VALUES(closing_stock)`,
          [batch.product_id, rate.id, batch.id, accepted, accepted, accepted, accepted]);
        const [[fg]] = await conn.query('SELECT id FROM finished_goods_stock WHERE batch_id = ? AND packing_rate_id = ?', [batch.id, rate.id]);
        await conn.query(
          `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, packing_id, entered_by, remarks)
           VALUES (?,?,'INWARD',?,?,?,?,'From packing')`, [fg.id, d.packing_date, accepted, batch.batch_no, pk.insertId, userId]);
      }

      const line = { id: pk.insertId, sku_code: rate.sku_code, total_bag_count: L.total_bag_count, accepted_bag_count: accepted,
        cover_wastage_count: L.cover_wastage_count, total_packing_weight: totalKg };
      made.push(line);
      await audit({ userId, action: 'CREATE', table: 'packing_details', recordId: pk.insertId, newValues: { batch_no: batch.batch_no, ...line }, ip }, conn);
    }

    // rejected packets count as batch wastage (kg).
    // When the last powder is packed (or "last run" is ticked) the batch completes:
    //   powder that is blended but not QC approved  -> wastage
    //   powder that is not packed (< one packet)    -> REMAINING MASALA (kg), given to others
    const closeNow = d.close_batch || remaining <= 0.001;
    const looseKg = closeNow ? Math.max(remaining, 0) : 0;
    if (closeNow) {
      await conn.query(
        `UPDATE batch_master SET total_wastage_kg = total_wastage_kg + ?, current_stage = 'COMPLETED', status = 'COMPLETED',
                completed_at = NOW() WHERE id = ?`, [h.r3(rejectedKgAll + unapprovedKg), batch.id]);
      if (looseKg > 0.001) {
        await conn.query(
          'INSERT INTO loose_masala (batch_id, product_id, packing_id, quantity_kg, created_by) VALUES (?,?,?,?,?)',
          [batch.id, batch.product_id, lastId, looseKg, userId]);
      }
    } else {
      await conn.query('UPDATE batch_master SET total_wastage_kg = total_wastage_kg + ?, status = ? WHERE id = ?',
        [rejectedKgAll, 'IN_PROGRESS', batch.id]);
    }

    return { id: made[0].id, ids: made.map((m) => m.id), batch_no: batch.batch_no, lines: made,
      total_bag_count: made.reduce((a, m) => a + m.total_bag_count, 0), total_packing_weight: h.r3(made.reduce((a, m) => a + m.total_packing_weight, 0)),
      batch_closed: closeNow, loose_kg: looseKg, unapproved_kg: closeNow ? unapprovedKg : 0 };
  });
}
/* ---------- one entry, for the details view ---------- */
async function get(id) {
  const pid = v.toId(id, 'packing entry');
  const [rows] = await pool.query(
    `SELECT pd.*, ${entryCodeSql} AS batch_no, b.batch_no AS bat_no, b.current_stage AS batch_stage, b.status AS batch_status, b.current_output_kg AS batch_output_kg,
            p.product_name, r.sku_code, r.packing_size_label, m.machine_code, m.machine_name, u.full_name AS operator_name,
            COALESCE((SELECT SUM(bd.weighed_qty) FROM batching_details bd WHERE bd.batch_id = b.id), 0) AS batching_kg,
            COALESCE((SELECT SUM(x.total_packing_weight) FROM packing_details x WHERE x.batch_id = b.id AND x.status <> 'CANCELLED'), 0) AS batch_packed_kg,
            (SELECT COUNT(*) FROM packing_details x WHERE x.batch_id = b.id AND x.status <> 'CANCELLED') AS batch_runs
       FROM packing_details pd
       JOIN batch_master b ON b.id = pd.batch_id
       JOIN product_master p ON p.id = pd.product_id
       JOIN product_packing_rates r ON r.id = pd.packing_rate_id
       JOIN machine_master m ON m.id = pd.machine_id
       JOIN users u ON u.id = pd.operator_id
      WHERE pd.id = ?`, [pid]);
  if (!rows.length) throw new AppError('Packing entry not found', 404);
  return rows[0];
}

/* ---------- entries: one batch (batch_id) or every entry (History tab) ---------- */
async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const args = [];
  const conds = [];
  const search = v.clean(q.search);
  if (search) {
    conds.push('(b.batch_no LIKE ? OR p.product_name LIKE ? OR r.sku_code LIKE ? OR pd.packing_code LIKE ?)');
    args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (q.batch_id) {
    conds.push('pd.batch_id = ?');
    args.push(v.toId(q.batch_id, 'batch'));
  }
  const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';
  const from = `FROM packing_details pd JOIN batch_master b ON b.id = pd.batch_id JOIN product_master p ON p.id = pd.product_id
    JOIN product_packing_rates r ON r.id = pd.packing_rate_id JOIN machine_master m ON m.id = pd.machine_id
    JOIN users u ON u.id = pd.operator_id ${w}`;
  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${from}`, args);
  const [items] = await pool.query(
    `SELECT pd.id, pd.packing_date, pd.use_by_date, pd.packing_code, ${entryCodeSql} AS batch_no, b.batch_no AS bat_no, p.product_name, r.sku_code, r.packing_size_label,
            m.machine_name, u.full_name AS operator_name,
            pd.total_bag_count, pd.rejected_bag_count, pd.cover_wastage_count, pd.accepted_bag_count, pd.total_packing_weight, pd.status,
            b.current_output_kg AS batch_output_kg, b.status AS batch_status,
            COALESCE((SELECT SUM(x.total_packing_weight) FROM packing_details x WHERE x.batch_id = b.id AND x.status <> 'CANCELLED'), 0) AS batch_packed_kg
       ${from}
      ORDER BY pd.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1) };
}

/* ---------- packing board: one card per batch ---------- */
// PENDING     = blended, QC approved and ready to pack (no packing entry yet)
// IN_PROGRESS = packing started, powder still left
// WAITING     = batch is on hold
// COMPLETED   = batch completed (shown for 2 days after it was completed)
async function queue(q) {
  const search = v.clean(q.search);
  const args = [];
  let like = '';
  if (search) {
    like = ` AND (b.batch_no LIKE ? OR p.product_name LIKE ?
                  OR EXISTS (SELECT 1 FROM packing_details sd JOIN product_packing_rates sr ON sr.id = sd.packing_rate_id
                              WHERE sd.batch_id = b.id AND sd.status <> 'CANCELLED' AND (sr.sku_code LIKE ? OR sr.packing_size_label LIKE ? OR sd.packing_code LIKE ?)))`;
    args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  const [rows] = await pool.query(
    `SELECT b.id AS batch_id, ${codeSql('b.id')} AS batch_no, b.batch_no AS bat_no, b.product_id, p.product_name, b.status AS batch_status, b.hold_reason, b.lab_snapshot,
            ${CAP_SQL} AS output_kg, b.current_output_kg AS blended_kg, b.fp_qc_status,
            COALESCE(pk.packed_kg, 0) AS packed_kg, COALESCE(pk.runs, 0) AS runs,
            COALESCE(pk.accepted_bags, 0) AS accepted_bags, COALESCE(pk.rejected_bags, 0) AS rejected_bags,
            COALESCE(pk.cover_wastage, 0) AS cover_wastage,
            COALESCE((SELECT SUM(lm.quantity_kg) FROM loose_masala lm WHERE lm.batch_id = b.id), 0) AS loose_kg,
            COALESCE((SELECT SUM(lm.quantity_kg) FROM loose_masala lm WHERE lm.batch_id = b.id AND lm.given_to IS NULL), 0) AS loose_pending_kg,
            ${ASIDE_SQL} AS aside_kg,
            pk.sizes, DATE_FORMAT(pk.last_date, '%Y-%m-%d') AS last_date,
            (SELECT MIN(r.weight_grams) FROM product_packing_rates r WHERE r.product_id = b.product_id AND r.is_active = 1) AS min_pack_g
       FROM batch_master b
       JOIN product_master p ON p.id = b.product_id
       LEFT JOIN (
         SELECT pd.batch_id, SUM(pd.total_packing_weight) AS packed_kg, COUNT(*) AS runs,
                SUM(pd.accepted_bag_count) AS accepted_bags, SUM(pd.rejected_bag_count) AS rejected_bags,
                SUM(pd.cover_wastage_count) AS cover_wastage,
                GROUP_CONCAT(DISTINCT r.packing_size_label ORDER BY r.weight_grams SEPARATOR ', ') AS sizes,
                MAX(pd.packing_date) AS last_date
           FROM packing_details pd
           JOIN product_packing_rates r ON r.id = pd.packing_rate_id
          WHERE pd.status <> 'CANCELLED'
          GROUP BY pd.batch_id
       ) pk ON pk.batch_id = b.id
      WHERE b.status <> 'CANCELLED'
        AND ((b.current_stage = 'PACKING' AND b.status IN ('OPEN','IN_PROGRESS','ON_HOLD') AND (${PACK_OK_SQL} OR b.lab_snapshot IS NOT NULL) AND ${CAP_SQL} > 0.001)
          OR (b.status = 'COMPLETED' AND (COALESCE(pk.runs, 0) > 0 OR ${ASIDE_SQL} > 0) AND b.completed_at >= NOW() - INTERVAL 2 DAY))${like}
      ORDER BY b.id DESC`, args);

    for (let i = rows.length - 1; i >= 0; i -= 1) {
    const r = rows[i];
    if (r.batch_status === 'COMPLETED' || PACK_OK.includes(r.fp_qc_status)) continue;
    if (!(await qcSkipped(pool, { ...r, id: r.batch_id }))) rows.splice(i, 1);
  }
  // powder kept by hand, shown with "Put back" while nothing of it is given out
  const asideRows = rows.length ? (await pool.query(
    `SELECT la.id, la.batch_id, la.quantity_kg, la.remarks, DATE_FORMAT(la.created_at, '%Y-%m-%d') AS kept_on,
            COALESCE((SELECT SUM(x.quantity_kg) FROM loose_masala_sales x WHERE x.loose_masala_id = la.id), 0) AS sold_kg
       FROM loose_masala la WHERE la.source = 'SET_ASIDE' AND la.batch_id IN (?) ORDER BY la.id`, [rows.map((r) => r.batch_id)]))[0] : [];
  const ORDER = { IN_PROGRESS: 0, PENDING: 1, WAITING: 2, COMPLETED: 3 };
  const items = rows.map((r) => {
    const runs = Number(r.runs);
    const output = Number(r.output_kg);
    const packed = Number(r.packed_kg);
    const aside = Number(r.aside_kg);   // kept as remaining masala by hand
    const left = Math.max(h.r3(output - packed - aside), 0);
    const minG = r.min_pack_g == null ? 0 : Number(r.min_pack_g);
    const done = r.batch_status === 'COMPLETED';
    const hold = !done && r.batch_status === 'ON_HOLD';
    return {
      batch_id: r.batch_id, batch_no: r.batch_no, bat_no: r.bat_no, product_id: r.product_id, product_name: r.product_name, batch_status: r.batch_status,
      status: done ? 'COMPLETED' : hold ? 'WAITING' : runs > 0 ? 'IN_PROGRESS' : 'PENDING',
      reason: hold ? `Batch is on hold${r.hold_reason ? ` (${r.hold_reason})` : ''}` : '',
      qc_status: r.fp_qc_status,
      runs, sizes: r.sizes || '', last_date: r.last_date || null,
      output_kg: output, packed_kg: packed, aside_kg: aside, left_kg: left,
      aside_entries: asideRows.filter((x) => x.batch_id === r.batch_id).map((x) => ({ id: x.id, quantity_kg: Number(x.quantity_kg), sold_kg: Number(x.sold_kg), kept_on: x.kept_on, remarks: x.remarks })),
      unapproved_kg: Math.max(h.r3(Number(r.blended_kg) - output), 0),   // blended but not QC approved
      accepted_bags: Number(r.accepted_bags), rejected_bags: Number(r.rejected_bags), cover_wastage: Number(r.cover_wastage),
      loose_kg: Number(r.loose_kg), loose_pending_kg: Number(r.loose_pending_kg),
      min_pack_g: minG,
      // "Complete batch" opens once less than one (smallest) packet of powder is left; that rest becomes remaining masala
      can_complete: !done && !hold && (runs > 0 || aside > 0) && minG > 0 && left * 1000 < minG,
    };
  }).sort((a, b) => (ORDER[a.status] - ORDER[b.status]) || (b.batch_id - a.batch_id));

  const counts = { ALL: items.length, PENDING: 0, IN_PROGRESS: 0, WAITING: 0, COMPLETED: 0 };
  items.forEach((i) => { counts[i.status] += 1; });
  return { items, counts };
}

/* ---------- Complete batch: the powder left (less than one packet) is recorded as remaining masala (kg) ---------- */
async function closeBatch(id, userId, ip) {
  const batchId = v.toId(id, 'batch');
  return withTransaction(async (conn) => {
    const batch = await h.lockBatch(conn, batchId, 'PACKING');
    if (batch.status === 'ON_HOLD') {
      throw new AppError(`Batch ${batch.batch_no} is on hold${batch.hold_reason ? ` (${batch.hold_reason})` : ''}. Resume it first`, 409);
    }
    await assertPackQc(conn, batch);
    const [[{ packed, runs }]] = await conn.query(
      "SELECT COALESCE(SUM(total_packing_weight), 0) AS packed, COUNT(*) AS runs FROM packing_details WHERE batch_id = ? AND status <> 'CANCELLED'", [batch.id]);
    const aside = await asideKg(conn, batch.id);
    if (!Number(runs) && !(aside > 0)) throw new AppError(`Nothing is packed from batch ${batch.batch_no} yet. Add a packing entry first`);

    const [[{ min_g }]] = await conn.query(
      'SELECT MIN(weight_grams) AS min_g FROM product_packing_rates WHERE product_id = ? AND is_active = 1', [batch.product_id]);
    const limit = packLimit(batch);
    const unapprovedKg = h.r3(Math.max(Number(batch.current_output_kg) - limit, 0));   // blended but not QC approved
    const left = Math.max(h.r3(limit - Number(packed) - aside), 0);
    if (min_g != null && left * 1000 >= Number(min_g)) {
      throw new AppError(`${left} kg is still left in batch ${batch.batch_no}. Pack it, or complete the batch once less than ${Number(min_g)} g (one packet) is left`);
    }

    await conn.query(
      `UPDATE batch_master SET total_wastage_kg = total_wastage_kg + ?, current_stage = 'COMPLETED', status = 'COMPLETED',
         completed_at = NOW() WHERE id = ?`, [unapprovedKg, batch.id]);
    if (left > 0.001) {
      await conn.query(
        'INSERT INTO loose_masala (batch_id, product_id, quantity_kg, created_by) VALUES (?,?,?,?)',
        [batch.id, batch.product_id, left, userId]);
    }

    const result = { batch_id: batch.id, batch_no: batch.batch_no, loose_kg: left, unapproved_kg: unapprovedKg };
    await audit({ userId, action: 'UPDATE', table: 'batch_master', recordId: batch.id, newValues: { ...result, completed_from: 'PACKING' }, ip }, conn);
    return result;
  });
}

/* ---------- Keep some powder as remaining masala BEFORE it is packed (sold loose, e.g. to a college) ---------- */
// Same gate as packing: QC approved and every mandatory Post-Sensory test done. The kg leaves "left to pack" at once.
async function setAside(id, body, userId, ip) {
  const batchId = v.toId(id, 'batch');
  const kg = v.num(body.quantity_kg, 'Quantity (kg)', { max: 1000000, decimals: 3 });
  if (!(kg > 0)) throw new AppError('Enter the kg to keep as remaining masala');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const batch = await h.lockBatch(conn, batchId, 'PACKING');
    await assertPackable(conn, batch);
    const [[{ packed }]] = await conn.query(
      "SELECT COALESCE(SUM(total_packing_weight), 0) AS packed FROM packing_details WHERE batch_id = ? AND status <> 'CANCELLED'", [batch.id]);
    const limit = packLimit(batch);
    const before = Math.max(h.r3(limit - Number(packed) - await asideKg(conn, batch.id)), 0);
    if (kg > before + 0.0005) throw new AppError(`Only ${before} kg is left in batch ${batch.batch_no}`);
    const left = Math.max(h.r3(before - kg), 0);
    const [r] = await conn.query(
      "INSERT INTO loose_masala (batch_id, product_id, quantity_kg, source, remarks, created_by) VALUES (?,?,?,'SET_ASIDE',?,?)",
      [batch.id, batch.product_id, kg, remarks, userId]);
    // nothing left to pack = the batch is finished (same rule as a packing entry)
    const closed = left <= 0.001;
    if (closed) {
      const unapprovedKg = h.r3(Math.max(Number(batch.current_output_kg) - limit, 0));
      await conn.query(
        `UPDATE batch_master SET total_wastage_kg = total_wastage_kg + ?, current_stage = 'COMPLETED', status = 'COMPLETED',
           completed_at = NOW() WHERE id = ?`, [unapprovedKg, batch.id]);
    }
    const result = { id: r.insertId, batch_id: batch.id, batch_no: batch.batch_no, quantity_kg: kg, left_kg: left, batch_closed: closed };
    await audit({ userId, action: 'CREATE', table: 'loose_masala', recordId: r.insertId, newValues: result, ip }, conn);
    return result;
  });
}

/* ---------- Put kept powder back to "left to pack" (wrong entry). Only while nothing of it is given out ---------- */
async function putBack(id, looseIdRaw, userId, ip) {
  const batchId = v.toId(id, 'batch');
  const looseId = v.toId(looseIdRaw, 'remaining masala');
  return withTransaction(async (conn) => {
    const [[batch]] = await conn.query('SELECT * FROM batch_master WHERE id = ? FOR UPDATE', [batchId]);
    if (!batch) throw new AppError('Batch not found', 404);
    const [[lm]] = await conn.query("SELECT id, quantity_kg, given_to FROM loose_masala WHERE id = ? AND batch_id = ? AND source = 'SET_ASIDE' FOR UPDATE", [looseId, batchId]);
    if (!lm) throw new AppError('This remaining masala entry does not exist any more', 404);
    const [[s]] = await conn.query('SELECT COUNT(*) AS n FROM loose_masala_sales WHERE loose_masala_id = ?', [looseId]);
    if (Number(s.n) > 0 || lm.given_to) throw new AppError('Some of this masala is already given out, so it cannot be put back', 409);
    const reopen = batch.status === 'COMPLETED';
    if (reopen) {
      // completed with a rest recorded after packing: that rest is stock now, so the batch stays closed
      const [[r]] = await conn.query('SELECT COUNT(*) AS n FROM loose_masala WHERE batch_id = ? AND source IS NULL', [batchId]);
      if (Number(r.n) > 0) throw new AppError(`Batch ${batch.batch_no} is already completed, so this cannot be put back`, 409);
      const unapprovedKg = h.r3(Math.max(Number(batch.current_output_kg) - packLimit(batch), 0));   // was counted as wastage at completion
      await conn.query(
        `UPDATE batch_master SET status = 'IN_PROGRESS', current_stage = 'PACKING', completed_at = NULL,
           total_wastage_kg = GREATEST(total_wastage_kg - ?, 0) WHERE id = ?`, [unapprovedKg, batchId]);
    } else if (batch.status === 'CANCELLED') throw new AppError(`Batch ${batch.batch_no} is cancelled`, 409);
    await conn.query('DELETE FROM loose_masala WHERE id = ?', [looseId]);
    const result = { batch_id: batchId, batch_no: batch.batch_no, quantity_kg: Number(lm.quantity_kg), reopened: reopen };
    await audit({ userId, action: 'DELETE', table: 'loose_masala', recordId: looseId, oldValues: result, ip }, conn);
    return result;
  });
}

/* ---------- Give the remaining masala of a batch to someone (kg) ---------- */
async function giveLoose(id, body, userId, ip) {
  const batchId = v.toId(id, 'batch');
  const givenTo = v.optStr(body.given_to, 'Given to', 100);
  if (!givenTo) throw new AppError('Enter who the remaining masala is given to');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [[{ kg }]] = await conn.query(
      'SELECT COALESCE(SUM(quantity_kg), 0) AS kg FROM loose_masala WHERE batch_id = ? AND given_to IS NULL FOR UPDATE', [batchId]);
    if (!(Number(kg) > 0.001)) throw new AppError('No remaining masala is waiting to be given for this batch');
    await conn.query(
      'UPDATE loose_masala SET given_to = ?, remarks = ?, given_at = NOW() WHERE batch_id = ? AND given_to IS NULL', [givenTo, remarks, batchId]);
    const result = { batch_id: batchId, given_kg: Number(kg), given_to: givenTo };
    await audit({ userId, action: 'UPDATE', table: 'loose_masala', recordId: batchId, newValues: result, ip }, conn);
    return result;
  });
}

async function packSizes() {
  const [rows] = await pool.query(
    'SELECT DISTINCT weight_grams FROM product_packing_rates WHERE is_active = 1 ORDER BY weight_grams');
  return { items: rows.map((r) => Number(r.weight_grams)) };   // 50.000 -> 50
}

module.exports = { lookups, create, list, get, queue, closeBatch, setAside, putBack, giveLoose, packSizes };