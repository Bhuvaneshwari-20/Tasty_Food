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

/* A "lot" = one batch + one pack size: what Packing accepted, minus what is already bundled and what went to stalls. */
const LOT_SELECT = `
  SELECT pd.batch_id, ${codeSql('pd.batch_id', 'pd.packing_rate_id')} AS batch_no, b.batch_no AS bat_no, pd.product_id, p.product_name, pd.packing_rate_id,
         r.sku_code, r.packing_size_label, r.weight_grams, r.pcs_per_bundle, r.bag_kg, r.hsn_code,
         SUM(pd.accepted_bag_count) AS packed_pcs,
         COALESCE(bd.bundled_pcs, 0) AS bundled_pcs,
         COALESCE(sl.stall_pcs, 0) AS stall_pcs
    FROM packing_details pd
    JOIN batch_master b ON b.id = pd.batch_id
    JOIN product_master p ON p.id = pd.product_id
    JOIN product_packing_rates r ON r.id = pd.packing_rate_id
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
            r.sku_code, r.packing_size_label, r.weight_grams, r.pcs_per_bundle, r.bag_kg, r.hsn_code, bd.bundled_pcs, sl.stall_pcs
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
async function lookups() {
  const [rows] = await pool.query(
    `${LOT_SELECT}
     WHERE pd.status <> 'CANCELLED' AND b.status <> 'CANCELLED'
     ${LOT_GROUP}
     HAVING SUM(pd.accepted_bag_count) - COALESCE(bd.bundled_pcs, 0) - COALESCE(sl.stall_pcs, 0) > 0
     ORDER BY pd.batch_id DESC, r.weight_grams`);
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
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, r.pcs_per_bundle, r.bag_kg, r.sack_weight_g, r.hsn_code, p.product_name
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 ORDER BY p.product_name, r.weight_grams`);
  return {
    items: rows.map((r) => ({
      ...r,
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

// PUT /bundling/bundle-sizes/:rateId  { pcs_per_bundle?, bag_kg?, hsn_code? }  (blank = clear, not sent = unchanged)
async function setBundleSize(rateIdRaw, body = {}, userId, ip) {
  const rateId = v.toId(rateIdRaw, 'pack size');
  const changes = {};
  if (body.pcs_per_bundle !== undefined) {
    changes.pcs_per_bundle = v.clean(body.pcs_per_bundle)
      ? v.intRange(body.pcs_per_bundle, 'Pieces per bundle', 1, 1000000) : null;
  }
  if (body.bag_kg !== undefined) {
    changes.bag_kg = v.clean(body.bag_kg)
     ? v.num(body.bag_kg, 'Bag in kg', { max: 100, decimals: 3 }) : null;   // weight of the empty sack itself (a few kg), not of the packets

    if (changes.bag_kg !== null && changes.bag_kg <= 0) throw new AppError('Bag in kg must be more than 0');
  }
  if (body.sack_weight_g !== undefined) {
    changes.sack_weight_g = v.clean(body.sack_weight_g)
      ? v.intRange(body.sack_weight_g, 'Empty bag weight (g)', 1, 5000) : null;
  }
  if (body.hsn_code !== undefined) {
    const t = String(body.hsn_code || '').trim();
    if (t && !/^\d{4,8}$/.test(t)) throw new AppError('HSN code must be 4 to 8 digits');
    changes.hsn_code = t || null;
  }
  if (!Object.keys(changes).length) throw new AppError('Nothing to update');

  return withTransaction(async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, sku_code,weight_grams, pcs_per_bundle, bag_kg, sack_weight_g, hsn_code FROM product_packing_rates WHERE id = ? FOR UPDATE', [rateId]);
    if (!rows.length) throw new AppError('Pack size not found', 404);
    const old = rows[0];

    const pcs = changes.pcs_per_bundle !== undefined ? changes.pcs_per_bundle : old.pcs_per_bundle;
const kg = changes.bag_kg !== undefined ? changes.bag_kg : old.bag_kg;
if (pcs && kg) {
  const w = h.r3((Number(pcs) * Number(old.weight_grams)) / 1000);   // packets only, no empty bag
  if (Math.abs(Number(kg) - w) >= 0.001) {
    throw new AppError(`Bag kg must be ${w} for ${old.sku_code}`);
  }
}
  try {
      await conn.query('UPDATE product_packing_rates SET ? WHERE id = ?', [changes, rateId]);
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw new AppError('This HNS code is already used by another pack size', 409);
      throw e;
    }
        await audit({
      userId, action: 'UPDATE', table: 'product_packing_rates', recordId: rateId,
      oldValues: { pcs_per_bundle: old.pcs_per_bundle, bag_kg: old.bag_kg, sack_weight_g: old.sack_weight_g, hsn_code: old.hsn_code },
      newValues: changes, ip
    }, conn);

    return { id: rateId, sku_code: old.sku_code, pcs_per_bundle: old.pcs_per_bundle, bag_kg: old.bag_kg, sack_weight_g: old.sack_weight_g, hsn_code: old.hsn_code, ...changes };
  });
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
      [d.batch_id, d.packing_rate_id]);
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
     ORDER BY pd.batch_id DESC, r.weight_grams`);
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

module.exports = { lookups, bundleSizes, setBundleSize, create, list, get, bags, batches };