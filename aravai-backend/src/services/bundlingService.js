const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const h = require('../utils/productionHelpers');
const { checkPhoto } = require('../utils/scaleOcr');
// Bundling = packed packets go into bags. Every pack size (SKU) has a fixed piece count (pcs_per_bundle)
// and a fixed bag in kg (bag_kg), e.g. 50 g = 400 pcs, 20 kg.

// CHANGED: true = every bag needs a weight AND a photo (old behaviour); false = both optional
const REQUIRE_BAG_ENTRY = false;


const todayStr = () => new Date(Date.now() + 19800000).toISOString().slice(0, 10);   // IST
const dayBefore = (d) => new Date(Date.parse(d) - 86400000).toISOString().slice(0, 10);

/* A "lot" = one batch + one pack size: what Packing accepted, minus what is already bundled and what went to stalls. */
const LOT_SELECT = `
  SELECT pd.batch_id, ${codeSql('pd.batch_id', 'pd.packing_rate_id')} AS batch_no, b.batch_no AS bat_no, pd.product_id, p.product_name, pd.packing_rate_id,
         r.sku_code, r.packing_size_label, r.weight_grams, s.pcs_per_bundle, s.bag_kg, r.hsn_code,
         SUM(pd.accepted_bag_count) AS packed_pcs,
         COALESCE(bd.bundled_pcs, 0) AS bundled_pcs,
         COALESCE(sl.stall_pcs, 0) AS stall_pcs
    FROM packing_details pd
    JOIN batch_master b ON b.id = pd.batch_id
    JOIN product_master p ON p.id = pd.product_id
    JOIN product_packing_rates r ON r.id = pd.packing_rate_id
        LEFT JOIN bundle_size_periods s ON s.packing_rate_id = r.id
          AND ? BETWEEN s.from_date AND COALESCE(s.to_date, '9999-12-31')
    LEFT JOIN (SELECT batch_id, packing_rate_id, SUM(total_pcs) AS bundled_pcs
                 FROM bundling_details WHERE status <> 'CANCELLED'
                GROUP BY batch_id, packing_rate_id) bd
           ON bd.batch_id = pd.batch_id AND bd.packing_rate_id = pd.packing_rate_id
    LEFT JOIN (SELECT f.batch_id, f.packing_rate_id, SUM(CASE WHEN t.stall_txn_type = 'STALL_ISSUE' THEN t.quantity ELSE -t.quantity END) AS stall_pcs
                 FROM finished_goods_transactions t JOIN finished_goods_stock f ON f.id = t.fg_stock_id
                WHERE t.stall_txn_type IN ('STALL_ISSUE','STALL_RETURN')
                GROUP BY f.batch_id, f.packing_rate_id) sl
           ON sl.batch_id = pd.batch_id AND sl.packing_rate_id = pd.packing_rate_id
`;
const LOT_GROUP = `
   GROUP BY pd.batch_id, pd.packing_rate_id, b.batch_no, pd.product_id, p.product_name,
            r.sku_code, r.packing_size_label, r.weight_grams, s.pcs_per_bundle, s.bag_kg, r.hsn_code, bd.bundled_pcs, sl.stall_pcs
`;
const numOrNull = (x) => (x == null ? null : Number(x));
const lotShape = (l) => {
  const packed = Number(l.packed_pcs);
  const bundled = Number(l.bundled_pcs);
  const per = numOrNull(l.pcs_per_bundle);
  const stall = Number(l.stall_pcs);
  const available = Math.max(packed - bundled - stall, 0);
  return {
    ...l,
    weight_grams: Number(l.weight_grams),
    pcs_per_bundle: per,
    bag_kg: numOrNull(l.bag_kg),
    packed_pcs: packed,
    bundled_pcs: bundled,
    stall_pcs: stall,
    available_pcs: available,
    max_bundles: per ? Math.floor(available / per) : 0
  };
};

/* ---------- dropdown data for the form ---------- */
async function lookups(date) {
  const day = todayStr();   // always the size running today
  const [rows] = await pool.query(
    `${LOT_SELECT}
     WHERE pd.status <> 'CANCELLED' AND b.status <> 'CANCELLED'
     ${LOT_GROUP}
     HAVING SUM(pd.accepted_bag_count) - COALESCE(bd.bundled_pcs, 0) - COALESCE(sl.stall_pcs, 0) > 0
     ORDER BY pd.batch_id DESC, r.weight_grams`, [day]);
  // empty bag weight for the form: the one set in "Bundle sizes", else the one typed last time
  const [set] = await pool.query('SELECT id, sack_weight_g FROM product_packing_rates WHERE sack_weight_g IS NOT NULL');
  const [sacks] = await pool.query(
    `SELECT packing_rate_id, sack_weight_kg FROM bundling_details
      WHERE id IN (SELECT MAX(id) FROM bundling_details WHERE status <> 'CANCELLED' GROUP BY packing_rate_id)`);
  const last = Object.fromEntries(sacks.map((s) => [s.packing_rate_id, Number(s.sack_weight_kg) || 0]));
  set.forEach((s) => { last[s.id] = Number(s.sack_weight_g) / 1000; });
  return { lots: rows.map((r) => ({ ...lotShape(r), last_sack_kg: last[r.packing_rate_id] || 0 })) };
}
/* ---------- fixed pieces and bag kg, per pack size ---------- */
async function bundleSizes() {
  const [rows] = await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, r.sack_weight_g, r.hsn_code, p.product_name,
            s.pcs_per_bundle, s.bag_kg,
            DATE_FORMAT(s.from_date, '%Y-%m-%d') AS from_date, DATE_FORMAT(s.to_date, '%Y-%m-%d') AS to_date
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
       LEFT JOIN bundle_size_periods s ON s.id = (SELECT x.id FROM bundle_size_periods x
             WHERE x.packing_rate_id = r.id ORDER BY x.from_date DESC LIMIT 1)
      WHERE r.is_active = 1 ORDER BY p.product_name, r.weight_grams`);

  // NEW: all periods, for the history list
  const [periods] = await pool.query(
    `SELECT packing_rate_id, pcs_per_bundle, bag_kg,
            DATE_FORMAT(from_date, '%Y-%m-%d') AS from_date, DATE_FORMAT(to_date, '%Y-%m-%d') AS to_date
       FROM bundle_size_periods ORDER BY from_date`);
  const [log] = await pool.query(
    `SELECT l.id, l.packing_rate_id, l.field, l.old_value, l.new_value, u.full_name AS edited_by,
            DATE_FORMAT(l.edited_at, '%d-%m-%Y %h:%i %p') AS edited_at
       FROM bundle_size_log l LEFT JOIN users u ON u.id = l.edited_by ORDER BY l.id DESC`);

  return {
    items: rows.map((r) => ({
      ...r,
      history: periods.filter((p) => p.packing_rate_id === r.id),
      log: log.filter((x) => x.packing_rate_id === r.id),
      weight_grams: Number(r.weight_grams),
      pcs_per_bundle: numOrNull(r.pcs_per_bundle),
      bag_kg: numOrNull(r.bag_kg),
      sack_weight_g: numOrNull(r.sack_weight_g),
      bundle_kg: r.pcs_per_bundle ? h.r3((Number(r.pcs_per_bundle) * Number(r.weight_grams)) / 1000) : null,
      total_kg: r.pcs_per_bundle && r.bag_kg != null
        ? Number(r.bag_kg)
        : null
    }))
  };
}
// PUT /bundling/bundle-sizes/:rateId  { pcs_per_bundle?, bag_kg?, sack_weight_g?, hsn_code?, from_date?, to_date? }
// not sent = unchanged; blank to_date = still running
async function setBundleSize(rateIdRaw, body = {}, userId, ip) {
  const rateId = v.toId(rateIdRaw, 'pack size');
  const rate = {};   // saved on product_packing_rates (no dates)
  const size = {};   // saved on bundle_size_periods (with dates)
  if (body.pcs_per_bundle !== undefined) {
    size.pcs_per_bundle = v.clean(body.pcs_per_bundle)
      ? v.intRange(body.pcs_per_bundle, 'Pieces per bundle', 1, 1000000) : null;
  }
  if (body.bag_kg !== undefined) {
    size.bag_kg = v.clean(body.bag_kg) ? v.num(body.bag_kg, 'Bag in kg', { max: 100, decimals: 3 }) : null;
    if (size.bag_kg !== null && size.bag_kg <= 0) throw new AppError('Bag in kg must be more than 0');
  }
  if (body.sack_weight_g !== undefined) {
    rate.sack_weight_g = v.clean(body.sack_weight_g)
      ? v.intRange(body.sack_weight_g, 'Empty bag weight (g)', 1, 5000) : null;
  }
  if (body.hsn_code !== undefined) {
    const t = String(body.hsn_code || '').trim();
    if (t && !/^\d{4,8}$/.test(t)) throw new AppError('HSN code must be 4 to 8 digits');
    rate.hsn_code = t || null;
  }
  const from = v.clean(body.from_date) ? h.reqDate(body.from_date, 'From date') : null;
  let to;   // undefined = not changed, null = cleared
  if (body.to_date !== undefined) to = v.clean(body.to_date) ? h.reqDate(body.to_date, 'To date') : null;

  const periodChange = Object.keys(size).length > 0 || !!from || to !== undefined;
  if (!periodChange && !Object.keys(rate).length) throw new AppError('Nothing to update');

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, sku_code, weight_grams, sack_weight_g, hsn_code FROM product_packing_rates WHERE id = ? FOR UPDATE', [rateId]);
    if (!rows.length) throw new AppError('Pack size not found', 404);
    const old = rows[0];
    let last;
    let after = {};

    // a From date that belongs to an older saved period: leave that history as it is
    let already = null;
    if (periodChange && from) {
      const [found] = await conn.query(
        `SELECT DATE_FORMAT(from_date, '%Y-%m-%d') AS f FROM bundle_size_periods
          WHERE packing_rate_id = ? ORDER BY from_date DESC`, [rateId]);
      if (found.slice(1).some((p) => p.f === from)) {
        already = `Size from ${from.split('-').reverse().join('-')} already exists, not changed`;
      }
    }
    if (periodChange && !already) {
      [[last]] = await conn.query(
        `SELECT id, pcs_per_bundle, bag_kg, DATE_FORMAT(from_date, '%Y-%m-%d') AS from_date,
                DATE_FORMAT(to_date, '%Y-%m-%d') AS to_date
           FROM bundle_size_periods WHERE packing_rate_id = ? ORDER BY from_date DESC LIMIT 1`, [rateId]);
      const today = todayStr();
      // packets or kg changed without a From date = new period from today
      const start = from || (!last ? today
        : Object.keys(size).length && last.from_date < today ? today : last.from_date);
      const isNew = !last || start > last.from_date;
      const end = to !== undefined ? to : isNew ? null : last.to_date;
      if (end && end < start) throw new AppError('To date cannot be before From date');

      const pcs = size.pcs_per_bundle !== undefined ? size.pcs_per_bundle : last ? last.pcs_per_bundle : null;
      const kg = size.bag_kg !== undefined ? size.bag_kg : last ? last.bag_kg : null;
      if (pcs && kg) {
        const w = h.r3((Number(pcs) * Number(old.weight_grams)) / 1000);   // packets only, no empty bag
        if (Math.abs(Number(kg) - w) >= 0.001) throw new AppError(`Bag kg must be ${w} for ${old.sku_code}`);
      }

      after = { pcs_per_bundle: pcs, bag_kg: kg, from_date: start, to_date: end };

      if (isNew) {
        // close the old period the day before the new one starts
        if (last && (!last.to_date || last.to_date >= start)) {
          await conn.query('UPDATE bundle_size_periods SET to_date = ? WHERE id = ?', [dayBefore(start), last.id]);
        }
        await conn.query(
          'INSERT INTO bundle_size_periods (packing_rate_id, pcs_per_bundle, bag_kg, from_date, to_date) VALUES (?,?,?,?,?)',
          [rateId, pcs, kg, start, end]);
      } else {
        // same period, or an earlier From date: update it in place (From date included)
        await conn.query('UPDATE bundle_size_periods SET pcs_per_bundle = ?, bag_kg = ?, from_date = ?, to_date = ? WHERE id = ?',
          [pcs, kg, start, end, last.id]);
        // keep older periods from overlapping it (overlaps would show a pack size twice in Bundling)
        await conn.query('DELETE FROM bundle_size_periods WHERE packing_rate_id = ? AND id <> ? AND from_date >= ?', [rateId, last.id, start]);
        await conn.query(
          `UPDATE bundle_size_periods SET to_date = ?
            WHERE packing_rate_id = ? AND id <> ? AND from_date < ? AND (to_date IS NULL OR to_date >= ?)`,
          [dayBefore(start), rateId, last.id, start, start]);
      }
    }

    if (Object.keys(rate).length) {
      try {
        await conn.query('UPDATE product_packing_rates SET ? WHERE id = ?', [rate, rateId]);
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw new AppError('This HSN code is already used by another pack size', 409);
        throw e;
      }
    }

    const changes = { ...rate, ...size, ...(from && { from_date: from }), ...(to !== undefined && { to_date: to }) };
    await audit({
      userId, action: 'UPDATE', table: 'product_packing_rates', recordId: rateId,
      oldValues: { ...last, sack_weight_g: old.sack_weight_g, hsn_code: old.hsn_code }, newValues: changes, ip
    }, conn);

    // one log row for every field that really changed
    const before = { ...last, sack_weight_g: old.sack_weight_g, hsn_code: old.hsn_code };
    const txt = (k, x) => (x == null || x === '' ? null : k === 'bag_kg' ? String(Number(x)) : String(x));
    for (const [k, x] of Object.entries({ ...after, ...rate })) {
      if ((k === 'from_date' && !from) || (k === 'to_date' && to === undefined)) continue;   // dates of a new period set automatically, not typed by the user
      if (txt(k, before[k]) === txt(k, x)) continue;
      await conn.query('INSERT INTO bundle_size_log (packing_rate_id, field, old_value, new_value, edited_by) VALUES (?,?,?,?,?)',
        [rateId, k, txt(k, before[k]), txt(k, x), userId]);
    }

    return { id: rateId, sku_code: old.sku_code, ...changes, already };
  });
}

// "10 GM" / "10G" / "1 KG" -> { grams, label }, null if not a size
const parseSize = (s) => {
  const m = /^(\d+(?:\.\d+)?)\s*(GM|G|KG)$/i.exec(String(s || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  const kg = m[2].toUpperCase() === 'KG';
  return n > 0 ? { grams: kg ? n * 1000 : n, label: `${n} ${kg ? 'KG' : 'GM'}` } : null;
};

// POST /bundling/bundle-sizes/new  { rows: [{ product_name, size, hsn_code, pcs_per_bundle, mrp, bag_rate, from_date, to_date }] }
// new product / pack size = added (all or none). A pack size that already exists is updated instead.
async function addBundleSizes(body = {}, userId, ip) {
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) throw new AppError('No new rows');
  if (rows.length > 200) throw new AppError('Maximum 200 new rows at a time');

  const result = await withTransaction(async (conn) => {
    const today = todayStr();
    const created = [];
    const existing = [];
    for (const [i, r] of rows.entries()) {
      const line = `New row ${i + 1}`;
      const name = String(r.product_name || '').trim();
      if (!name || name.length > 120) throw new AppError(`${line}: enter the product name (max 120 characters)`);
      const size = parseSize(r.size);
      if (!size) throw new AppError(`${line}: size must look like "10 GM" or "1 KG"`);
      const hsn = String(r.hsn_code || '').trim();
      if (hsn && !/^\d{4,8}$/.test(hsn)) throw new AppError(`${line}: HSN code must be 4 to 8 digits`);
      const mrp = 0;       // price is set later in Product & MRP
      const bagRate = 0;
      const pcs = v.clean(r.pcs_per_bundle) ? v.intRange(r.pcs_per_bundle, 'Packets per bag', 1, 1000000) : null;
      const from = v.clean(r.from_date) ? h.reqDate(r.from_date, 'From date') : today;
      const to = v.clean(r.to_date) ? h.reqDate(r.to_date, 'To date') : null;
      if (to && to < from) throw new AppError(`${line}: To date cannot be before From date`);

      // product: reuse by name, else create with the next PRD code
      let [[p]] = await conn.query('SELECT id, product_code FROM product_master WHERE LOWER(product_name) = LOWER(?) LIMIT 1', [name]);
      if (!p) {
        const [[last]] = await conn.query(
          `SELECT product_code FROM product_master WHERE product_code REGEXP '^PRD[0-9]+$'
            ORDER BY CAST(SUBSTRING(product_code, 4) AS UNSIGNED) DESC LIMIT 1 FOR UPDATE`);
        const code = `PRD${String((last ? Number(last.product_code.slice(3)) : 0) + 1).padStart(3, '0')}`;
        const [ins] = await conn.query('INSERT INTO product_master (product_code, product_name, hsn_code) VALUES (?,?,?)', [code, name, hsn || null]);
        p = { id: ins.insertId, product_code: code };
      }

      const [[dup]] = await conn.query('SELECT id FROM product_packing_rates WHERE product_id = ? AND weight_grams = ? LIMIT 1', [p.id, size.grams]);
      if (dup) { existing.push({ id: dup.id, grams: size.grams, label: `${name} ${size.label}`, r }); continue; }

      const sku = `${p.product_code}-${size.grams}G`;
      let rate;
      try {
        [rate] = await conn.query(
          `INSERT INTO product_packing_rates (product_id, sku_code, packing_size_label, weight_grams, hsn_code, mrp, bag_rate)
           VALUES (?,?,?,?,?,?,?)`, [p.id, sku, size.label, size.grams, hsn || null, mrp, bagRate]);
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw new AppError(`${line}: this SKU or HSN code is already used by another pack size`, 409);
        throw e;
      }
      if (pcs) {
        await conn.query('INSERT INTO bundle_size_periods (packing_rate_id, pcs_per_bundle, bag_kg, from_date, to_date) VALUES (?,?,?,?,?)',
          [rate.insertId, pcs, h.r3((pcs * size.grams) / 1000), from, to]);
      }
      created.push({ id: rate.insertId, product_name: name, sku_code: sku });
    }
    if (created.length) {
      await audit({ userId, action: 'CREATE', table: 'product_packing_rates', recordId: created[0].id, newValues: { created }, ip }, conn);
    }
    return { created, existing };
  });

  // already existing pack sizes: update them with what the Excel has
  const updated = [];
  const failed = [];
  for (const { id, grams, label, r } of result.existing) {
    const change = {};
    ['hsn_code', 'from_date', 'to_date'].forEach((k) => { if (v.clean(r[k])) change[k] = r[k]; });
    const [[cur]] = await pool.query(
      `SELECT pcs_per_bundle, DATE_FORMAT(from_date, '%Y-%m-%d') AS from_date
         FROM bundle_size_periods WHERE packing_rate_id = ? ORDER BY from_date DESC LIMIT 1`, [id]);

    // older From date in Excel = update the current size, keep its dates
    if (cur && change.from_date && change.from_date < cur.from_date) {
      change.from_date = cur.from_date;
      delete change.to_date;
    }

    if (v.clean(r.pcs_per_bundle)
        && (v.clean(r.from_date) || !cur || Number(cur.pcs_per_bundle) !== Number(r.pcs_per_bundle))) {
      change.pcs_per_bundle = r.pcs_per_bundle;
      change.bag_kg = h.r3((Number(r.pcs_per_bundle) * grams) / 1000);
    }
    if (!Object.keys(change).length) continue;
    try { await setBundleSize(id, change, userId, ip); updated.push(label); }
    catch (e) { failed.push(`${label}: ${e.message}`); }
  }
  if (failed.length) throw new AppError(failed.join('; '));
  return { created: result.created, updated };
}

/* ---------- validation ---------- */
function cleanInput(body) {
  const d = {
    batch_id: v.toId(body.batch_id, 'batch'),
    packing_rate_id: v.toId(body.packing_rate_id, 'pack size'),
    bundle_date: h.reqDate(body.bundle_date, 'Bundle date'),
    bundle_count: h.wholeNum(body.bundle_count, 'Number of bundles', { max: 1000000 }),
    // optional: a smaller bag than the standard one (empty = the standard count of the pack size)
    pcs_per_bundle: v.clean(body.pcs_per_bundle) ? v.intRange(body.pcs_per_bundle, 'Packets per bag', 1, 1000000) : null,
    // optional: weight of ONE empty bag in grams (typed in g, saved in kg)
    sack_weight_kg: h.r3(v.num(body.sack_weight_g, 'Empty bag weight', { max: 5000, decimals: 0 }) / 1000),
    bags: Array.isArray(body.bags) ? body.bags : [],
    remarks: v.optStr(body.remarks, 'Remarks', 255)
  };
  if (d.bundle_count <= 0) throw new AppError('Number of bundles must be more than 0');
  if (d.bundle_count > 20) throw new AppError('Maximum 20 bags in one entry');
  if (d.bags.length !== d.bundle_count) throw new AppError('Number of bags must match the number of bundles');

  d.bags = d.bags.map((b, i) => {
    // CHANGED: weight and photo are optional unless REQUIRE_BAG_ENTRY is true
    const rawW = b.weight_kg;
    const hasWeight = rawW !== null && rawW !== undefined && String(rawW).trim() !== '';
    const rawP = String(b.photo || '');
    const hasPhoto = rawP !== '';

    if (REQUIRE_BAG_ENTRY && !hasWeight) throw new AppError(`Enter the weight of bag ${i + 1}`);
    if (REQUIRE_BAG_ENTRY && !hasPhoto) throw new AppError(`Take the photo of bag ${i + 1}`);

    const weight_kg = hasWeight ? v.num(rawW, `Bag ${i + 1} weight`, { max: 1000, decimals: 3 }) : null;
    if (hasWeight && weight_kg <= 0) throw new AppError(`Enter the weight of bag ${i + 1}`);

    if (hasPhoto && !rawP.startsWith('data:image/')) throw new AppError(`Take the photo of bag ${i + 1}`);
    if (hasPhoto && rawP.length > 900000) throw new AppError(`Photo of bag ${i + 1} is too large`);
    const photo = hasPhoto ? rawP : null;

    // photo_match / photo_read are set by the server in create()
    return { weight_kg, photo, photo_match: null, photo_read: null };
  });
  return d;
}

/* ---------- submit ---------- */
async function create(body, userId, ip) {
  const d = cleanInput(body);
  // the server reads each scale photo itself and compares it with the typed weight (before the DB transaction starts)
  for (const b of d.bags) {
    // CHANGED: only check when both the photo and the weight are present
    if (b.photo && b.weight_kg != null) {
      const c = await checkPhoto(b.photo, b.weight_kg);
      b.photo_match = c.match;
      b.photo_read = c.read || null;
    }
  }

  return withTransaction(async (conn) => {
    // serialise bundling of the same batch so two people cannot bundle the same packets
    const [bl] = await conn.query('SELECT id, batch_no FROM batch_master WHERE id = ? FOR UPDATE', [d.batch_id]);
    if (!bl.length) throw new AppError('Batch not found', 404);

    const [lots] = await conn.query(
      `${LOT_SELECT} WHERE pd.status <> 'CANCELLED' AND pd.batch_id = ? AND pd.packing_rate_id = ? ${LOT_GROUP}`,
      [todayStr(), d.batch_id, d.packing_rate_id]);   // was d.bundle_date      
    if (!lots.length) throw new AppError(`Nothing is packed for this pack size in batch ${bl[0].batch_no}. Add a packing entry first`);
    const lot = lotShape(lots[0]);

    if (!lot.pcs_per_bundle) throw new AppError(`Pieces per bundle is not set for ${lot.sku_code}. Set it in "Bundle sizes" first`);
    if (!lot.bag_kg) throw new AppError(`Bag weight (kg) is not set for ${lot.sku_code}. Set it in "Bundle sizes" first`);

    const per = d.pcs_per_bundle || lot.pcs_per_bundle;
    if (per !== lot.pcs_per_bundle) throw new AppError(`Only full bags: ${lot.sku_code} needs ${lot.pcs_per_bundle} packets per bag`);
    const totalPcs = d.bundle_count * per;
    if (totalPcs > lot.available_pcs) {
      throw new AppError(`Only ${lot.available_pcs} packets of ${lot.sku_code} are left to bundle in batch ${bl[0].batch_no}`);
    }

    // bundled bag weight = fixed bag weight + the packets in it (pieces per bundle x pack size)
    const packetsKg = h.r3((per * lot.weight_grams) / 1000);
    const netKg = per === lot.pcs_per_bundle ? Number(lot.bag_kg) : packetsKg;   // sheet "Bag in kg" = a full bag, packets only
    const expectedKg = h.r3(netKg + d.sack_weight_kg);

    // CHANGED: totals use only the bags that have a weight
    const weighed = d.bags.filter((b) => b.weight_kg != null);
    let fill = null;
    let diffKg = null;
    d.overall_weight_kg = null;
    if (weighed.length) {
      const diffs = weighed.map((b) => h.r3(b.weight_kg - expectedKg));
      fill = diffs.some((x) => x < -0.0005) ? 'UNDER' : diffs.some((x) => x > 0.0005) ? 'OVER' : 'EXACT';
      d.overall_weight_kg = h.r3(weighed.reduce((t, b) => t + b.weight_kg, 0) / weighed.length);   // average
      diffKg = h.r3(d.overall_weight_kg - expectedKg);
    }

    const [r] = await conn.query(
      `INSERT INTO bundling_details (bundle_date, batch_id, product_id, packing_rate_id, pack_size_grams, pcs_per_bundle,
         bundle_count, total_pcs, sack_weight_kg, expected_weight_kg, overall_weight_kg, difference_kg, fill_status,
         operator_id, status, remarks)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'COMPLETED',?)`,
      [d.bundle_date, d.batch_id, lot.product_id, d.packing_rate_id, lot.weight_grams, per,
        d.bundle_count, totalPcs, d.sack_weight_kg, expectedKg, d.overall_weight_kg, diffKg, fill,
        userId, d.remarks]);

    for (const [i, b] of d.bags.entries()) {
      await conn.query('INSERT INTO bundling_bag_weights (bundling_id, bag_no, weight_kg, photo, photo_match, photo_read) VALUES (?,?,?,?,?,?)',
        [r.insertId, i + 1, b.weight_kg, b.photo || '', b.photo_match, b.photo_read]);
    }

    const result = {
      id: r.insertId, batch_no: bl[0].batch_no, sku_code: lot.sku_code, bundle_count: d.bundle_count,
      pcs_per_bundle: per, total_pcs: totalPcs, expected_weight_kg: expectedKg,
      overall_weight_kg: d.overall_weight_kg, difference_kg: diffKg, fill_status: fill
    };
    await audit({ userId, action: 'CREATE', table: 'bundling_details', recordId: r.insertId, newValues: result, ip }, conn);
    return result;
  });
}

/* ---------- list / one entry ---------- */
const FROM = `
  FROM bundling_details bd
  JOIN batch_master b ON b.id = bd.batch_id
  JOIN product_master p ON p.id = bd.product_id
  JOIN product_packing_rates r ON r.id = bd.packing_rate_id
  JOIN users u ON u.id = bd.operator_id
`;
const COLS = `
  bd.id, bd.bundle_date, ${codeSql('bd.batch_id', 'bd.packing_rate_id')} AS batch_no, b.batch_no AS bat_no, p.product_name, r.sku_code, r.packing_size_label, bd.pack_size_grams,
  bd.pcs_per_bundle, bd.bundle_count, bd.total_pcs, bd.sack_weight_kg, bd.expected_weight_kg, bd.overall_weight_kg,
  bd.difference_kg, bd.fill_status, bd.status, bd.remarks, u.full_name AS operator_name, bd.created_at,
  (SELECT GROUP_CONCAT(COALESCE(w.weight_kg, '-') ORDER BY w.bag_no SEPARATOR ', ')
     FROM bundling_bag_weights w WHERE w.bundling_id = bd.id) AS bag_weights,
  (SELECT GROUP_CONCAT(COALESCE(w.photo_read, '') ORDER BY w.bag_no SEPARATOR ', ')
     FROM bundling_bag_weights w WHERE w.bundling_id = bd.id) AS photo_reads,
  (SELECT COALESCE(SUM(w.photo_match = 0), 0) FROM bundling_bag_weights w WHERE w.bundling_id = bd.id) AS photo_mismatch,
  (SELECT COALESCE(SUM(w.photo_match = 1), 0) FROM bundling_bag_weights w WHERE w.bundling_id = bd.id) AS photo_matched
`;

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const conds = [];
  const args = [];
  const search = v.clean(q.search);

  if (search) {
    conds.push(`(b.batch_no LIKE ? OR p.product_name LIKE ? OR r.sku_code LIKE ?
      OR EXISTS (SELECT 1 FROM packing_details sp WHERE sp.batch_id = bd.batch_id AND sp.packing_rate_id = bd.packing_rate_id AND sp.packing_code LIKE ?))`);
    args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
  }
  if (q.batch_id) {
    conds.push('bd.batch_id = ?');
    args.push(v.toId(q.batch_id, 'batch'));
  }
  const w = conds.length ? `WHERE ${conds.join(' AND ')}` : '';

  const [[{ total }]] = await pool.query(`SELECT COUNT(*) AS total ${FROM} ${w}`, args);
  const [items] = await pool.query(
    `SELECT ${COLS} ${FROM} ${w} ORDER BY bd.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);

  return { items, page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1) };
}

async function get(idRaw) {
  const id = v.toId(idRaw, 'bundling entry');
  const [rows] = await pool.query(`SELECT ${COLS} ${FROM} WHERE bd.id = ?`, [id]);
  if (!rows.length) throw new AppError('Bundling entry not found', 404);
  return rows[0];
}

async function bags(idRaw) {
  const id = v.toId(idRaw, 'bundling entry');
  const [rows] = await pool.query(
    'SELECT bag_no, weight_kg, photo, photo_match, photo_read FROM bundling_bag_weights WHERE bundling_id = ? ORDER BY bag_no', [id]);
  // CHANGED: weight_kg can be null, so numOrNull instead of Number
  return { items: rows.map((r) => ({ ...r, weight_kg: numOrNull(r.weight_kg), photo_match: r.photo_match == null ? null : Number(r.photo_match) })) };
}

async function batches() {
  const [rows] = await pool.query(
    `${LOT_SELECT} WHERE pd.status <> 'CANCELLED' AND b.status <> 'CANCELLED' ${LOT_GROUP}
     ORDER BY pd.batch_id DESC, r.weight_grams`, [todayStr()]);
  const [ents] = await pool.query(
    `SELECT batch_id, COUNT(*) AS n, MAX(bundle_date) AS last_date
       FROM bundling_details WHERE status <> 'CANCELLED' GROUP BY batch_id`);
  const em = Object.fromEntries(ents.map((e) => [e.batch_id, e]));
  const map = new Map();
  rows.map(lotShape).forEach((l) => {
    const b = map.get(l.batch_id) || { batch_id: l.batch_id, bat_no: l.bat_no, codes: [], product_name: l.product_name,
      packs: [], lots: [], packed_pcs: 0, bundled_pcs: 0, max_bundles: 0 };
    b.packs.push(l.packing_size_label);
    b.codes.push(...String(l.batch_no).split(', '));
    b.lots.push({
      packing_rate_id: l.packing_rate_id, batch_no: l.batch_no, label: l.packing_size_label, sku_code: l.sku_code,
      pcs_per_bundle: l.pcs_per_bundle, packed_pcs: l.packed_pcs, bundled_pcs: l.bundled_pcs,
      left_pcs: l.available_pcs, max_bundles: l.max_bundles,
    });
    b.packed_pcs += l.packed_pcs; b.bundled_pcs += l.bundled_pcs; b.max_bundles += l.max_bundles;
    map.set(l.batch_id, b);
  });
  const items = [...map.values()].map(({ codes, ...b }) => ({
    ...b,
    batch_no: [...new Set(codes)].join(', '),   // the codes of all its pack sizes
    left_pcs: b.lots.reduce((a, x) => a + x.left_pcs, 0),
    entries: em[b.batch_id] ? em[b.batch_id].n : 0,
    last_date: em[b.batch_id] ? em[b.batch_id].last_date : null,
    status: b.lots.every((x) => x.left_pcs === 0) ? 'BUNDLED' : b.bundled_pcs === 0 ? 'READY' : 'BUNDLING'
  }));
  return { items };
}

module.exports = { lookups, bundleSizes, setBundleSize, addBundleSizes, create, list, get, bags, batches };