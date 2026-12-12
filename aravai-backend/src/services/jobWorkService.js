const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const stock = require('./stockService');
const { label: gramLabel } = require('./gramService');

const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;

// A cover is a material whose name or category contains the word "cover" (e.g. "semiya cover"). Only covers are used in Seal Printing and Send to Vendor.
const COVER_SQL = "(m.material_name LIKE '%cover%' OR c.category_name LIKE '%cover%')";
async function assertCover(db, materialId) {
  const [r] = await db.query(`SELECT m.id FROM materials m JOIN material_categories c ON c.id = m.category_id WHERE m.id = ? AND ${COVER_SQL}`, [materialId]);
  if (!r.length) throw new AppError('Only a cover material can be used here. Select a cover, for example semiya cover', 409);
}

const ASA_SQL = "(p.product_type = 'BOUGHT_OUT' OR r.id IN (SELECT packing_rate_id FROM jw_asa_material UNION SELECT packing_rate_id FROM jw_asa_receipt))";
async function assertNotAsafoetida(db, rateId, at = '') {
  const [r] = await db.query(`SELECT r.id FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ? AND ${ASA_SQL}`, [rateId]);
  if (r.length) throw new AppError(`${at}Asafoetida packs are added only from the Asafoetida tab`, 409);
}

// Dropdowns for the three forms
async function lookups() {
  // sealed_available = covers sealed by us and not yet sent to a vendor (+ unused covers that came back)
  const [materials] = await pool.query(
    `SELECT m.id, m.material_code, m.material_name, m.unit, m.current_stock,
            (COALESCE((SELECT SUM(s.sealed_qty) FROM jw_seal s WHERE s.material_id = m.id), 0)
             - COALESCE((SELECT SUM(i.qty) FROM jw_issue i WHERE i.material_id = m.id AND i.process <> 'SEMIYA'), 0)
             + COALESCE((SELECT SUM(t.covers_returned) FROM jw_receipt t JOIN jw_issue x ON x.id = t.issue_id WHERE x.material_id = m.id AND x.process <> 'SEMIYA'), 0)) AS sealed_available
       FROM materials m JOIN material_categories c ON c.id = m.category_id
      WHERE m.is_active = 1 AND ${COVER_SQL} ORDER BY m.material_name`);
  const [vendors] = await pool.query("SELECT id, vendor_name, mobile, contact_person, address, city, gst_number FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name");
  const [packs] = await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, p.product_name, p.product_type, ${ASA_SQL} AS is_asafoetida
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
      WHERE r.is_active = 1 AND p.is_active = 1
      ORDER BY (p.product_type = 'MANUFACTURED'), p.product_name, r.weight_grams`);
  const [grams] = await pool.query('SELECT id, weight_grams FROM pack_sizes WHERE is_active = 1 ORDER BY weight_grams'); // Gram master (Seal Printing)
  return {
    materials: materials.map((m) => ({ ...m, current_stock: Number(m.current_stock), sealed_available: Math.max(r3(m.sealed_available), 0) })),
    vendors, packs: packs.map((p) => ({ ...p, is_asafoetida: !!Number(p.is_asafoetida) })),
    grams: grams.map((g) => ({ id: g.id, weight_grams: Number(g.weight_grams), label: gramLabel(Number(g.weight_grams)) })),
    sealed: await sealedByGram(pool),
  };
}

// Sealed covers ready to send, cover + gram wise: sealed - sent + unused covers that came back (same cover, same gram)
async function sealedByGram(db, materialId = null) {
  const f = materialId ? ' AND material_id = ?' : '';
  const a = materialId ? [materialId] : [];
  const [s] = await db.query(`SELECT material_id, weight_grams AS g, SUM(sealed_qty) AS q FROM jw_seal WHERE weight_grams IS NOT NULL${f} GROUP BY material_id, weight_grams`, a);
  const [i] = await db.query(`SELECT material_id, weight_grams AS g, SUM(qty) AS q FROM jw_issue WHERE weight_grams IS NOT NULL AND process <> 'SEMIYA'${f} GROUP BY material_id, weight_grams`, a);
  const [r] = await db.query(
    `SELECT x.material_id, x.weight_grams AS g, SUM(t.covers_returned) AS q FROM jw_receipt t JOIN jw_issue x ON x.id = t.issue_id
      WHERE x.weight_grams IS NOT NULL AND x.process <> 'SEMIYA'${f.replace('material_id', 'x.material_id')} GROUP BY x.material_id, x.weight_grams`, a);
  const map = new Map();
  const add = (rows, sign) => rows.forEach((x) => {
    const k = `${x.material_id}|${Number(x.g)}`;
    map.set(k, (map.get(k) || 0) + sign * Number(x.q));
  });
  add(s, 1); add(i, -1); add(r, 1);
  return [...map.entries()].map(([k, q]) => {
    const [m, g] = k.split('|');
    return { material_id: Number(m), weight_grams: Number(g), label: gramLabel(Number(g)), ready: Math.max(r3(q), 0) };
  });
}

// Covers that are sealed and still with us (sealed - sent to vendors + unused covers that came back). Only these can be sent to a vendor.
async function sealedAvailable(db, materialId) {
  const [[s]] = await db.query('SELECT COALESCE(SUM(sealed_qty), 0) AS q FROM jw_seal WHERE material_id = ?', [materialId]);
  const [[i]] = await db.query('SELECT COALESCE(SUM(qty), 0) AS q FROM jw_issue WHERE material_id = ? AND process <> \'SEMIYA\'', [materialId]);
  const [[r]] = await db.query('SELECT COALESCE(SUM(t.covers_returned), 0) AS q FROM jw_receipt t JOIN jw_issue x ON x.id = t.issue_id WHERE x.material_id = ? AND x.process <> \'SEMIYA\'', [materialId]);
  return Math.max(r3(Number(s.q) - Number(i.q) + Number(r.q)), 0);
}

/* ---------- 1. Seal printing (covers sealed by us) ---------- */
async function sealList() {
  const [rows] = await pool.query(
    `SELECT s.id, s.entry_no, s.seal_date, s.material_id, m.material_name, m.material_code, m.unit, s.weight_grams, s.sealed_qty, s.damaged_qty, s.remarks, u.full_name AS user_name
       FROM jw_seal s JOIN materials m ON m.id = s.material_id JOIN users u ON u.id = s.user_id
      ORDER BY s.id DESC LIMIT 300`);
  return {
    items: rows.map((r) => {
      const g = r.weight_grams == null ? null : Number(r.weight_grams);
      return { ...r, weight_grams: g, gram_label: g ? gramLabel(g) : '' };
    }),
  };
}

// Reads the seal form. New form: covers: [{ material_id, lines: [{ weight_grams, sealed_qty, damaged_qty }] }]
// The old single-cover body (material_id, sealed_qty, damaged_qty, no gram) is still accepted.
function readSealCovers(body) {
  const multi = Array.isArray(body.covers);
  const raw = multi ? body.covers
    : [{ material_id: body.material_id, lines: [{ weight_grams: body.weight_grams, sealed_qty: body.sealed_qty, damaged_qty: body.damaged_qty }] }];
  if (!raw.length) throw new AppError('Add at least one cover');
  const byMat = new Map(); // material_id -> { lines, sealed, damaged }
  raw.forEach((c, ci) => {
    const materialId = v.toId(c && c.material_id, `cover ${ci + 1}`);
    const lines = Array.isArray(c.lines) ? c.lines : [];
    if (!lines.length) throw new AppError(`Cover ${ci + 1}: add at least one gram row`);
    const cur = byMat.get(materialId) || { lines: [], sealed: 0, damaged: 0 };
    lines.forEach((l, li) => {
      const at = `Cover ${ci + 1}, row ${li + 1}`;
      const grams = v.clean(l && l.weight_grams) ? v.positive(l.weight_grams, `${at}: Gram`, { max: 1000000, decimals: 2 }) : null;
      if (multi && !grams) throw new AppError(`${at}: select the gram`);
      const sealed = v.intRange(l.sealed_qty, `${at}: Sealed quantity`, 0, 100000000, 0);
      const damaged = v.intRange(l.damaged_qty, `${at}: Damaged quantity`, 0, 100000000, 0);
      if (sealed + damaged <= 0) throw new AppError(`${at}: enter the sealed quantity`);
      if (cur.lines.some((x) => x.grams === grams)) throw new AppError(`${at}: ${grams ? gramLabel(grams) : 'this row'} is entered twice for the same cover`);
      cur.lines.push({ grams, sealed, damaged });
      cur.sealed += sealed; cur.damaged += damaged;
    });
    byMat.set(materialId, cur);
  });
  return byMat;
}

// Damaged covers leave the material stock. Sealed covers stay in stock until they are sent to the vendor.
// One entry can hold many covers, and each cover many grams (200 g, 500 g ...) with their own sealed / damaged quantity.
async function sealCreate(body, userId, ip) {
  const date = v.date(body.seal_date, 'Date');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const byMat = readSealCovers(body);
  const ids = [...byMat.keys()].sort((a, b) => a - b); // lock the covers in id order
  return withTransaction(async (conn) => {
    const names = {};
    for (const materialId of ids) {
      const c = byMat.get(materialId);
      const [mm] = await conn.query('SELECT id, material_name, unit, current_stock, is_active FROM materials WHERE id = ? FOR UPDATE', [materialId]);
      if (!mm.length) throw new AppError('Cover not found', 404);
      await assertCover(conn, materialId);
      if (!mm[0].is_active) throw new AppError(`${mm[0].material_name} is inactive`);
      const have = Number(mm[0].current_stock);
      const unsealed = Math.max(r3(have - await sealedAvailable(conn, materialId)), 0); // covers in stock that are not sealed yet
      if (c.sealed + c.damaged > unsealed) throw new AppError(`Only ${unsealed} ${mm[0].unit} of ${mm[0].material_name} are left to seal (the rest are already sealed). Sealed + damaged of all its grams cannot be more`, 409);
      names[materialId] = mm[0].material_name;
    }
    let entryNo = null; const rowIds = [];
    for (const materialId of ids) {
      for (const l of byMat.get(materialId).lines) {
        const [r] = await conn.query('INSERT INTO jw_seal (material_id, weight_grams, seal_date, sealed_qty, damaged_qty, remarks, user_id) VALUES (?,?,?,?,?,?,?)',
          [materialId, l.grams, date, l.sealed, l.damaged, remarks, userId]);
        if (!entryNo) entryNo = `SEAL-${String(r.insertId).padStart(4, '0')}`;
        rowIds.push(r.insertId);
      }
    }
    await conn.query('UPDATE jw_seal SET entry_no = ? WHERE id IN (?)', [entryNo, rowIds]);
    let sealedAll = 0; let damagedAll = 0;
    for (const materialId of ids) {
      const c = byMat.get(materialId);
      sealedAll += c.sealed; damagedAll += c.damaged;
      if (c.damaged > 0) { // damaged covers of all grams leave the stock in one line per cover
        const grams = c.lines.filter((l) => l.damaged > 0).map((l) => `${l.grams ? gramLabel(l.grams) : ''} ${l.damaged}`.trim()).join(', ');
        await stock.postTxn(conn, { material_id: materialId, direction: 'OUT', txn_type: 'ISSUE', qty: c.damaged, txn_date: date, issue_type: 'WASTAGE',
          purpose: `Seal printing: damaged covers (${grams})`.slice(0, 255), reference_type: 'MANUAL', reference_no: entryNo, entered_by: userId, remarks });
      }
    }
    await audit({ userId, action: 'CREATE', table: 'jw_seal', recordId: rowIds[0], newValues: {
      entry_no: entryNo, covers: ids.map((id) => ({ material_id: id, lines: byMat.get(id).lines })) }, ip }, conn);
    return { entry_no: entryNo, covers: ids.length, rows: rowIds.length, material_names: ids.map((id) => names[id]), sealed_qty: sealedAll, damaged_qty: damagedAll };
  });
}

/* ---------- 2. Send to vendor (job work issue) ---------- */
const ISSUE_SELECT = `
  SELECT i.id, i.issue_no, i.challan_no, i.issue_date, i.vendor_id, ven.vendor_name, i.vendor_mobile, i.transport_mode, i.vehicle_no, i.driver_name, i.driver_mobile,
         i.material_id, m.material_name, m.material_code, m.unit, i.weight_grams, i.qty,
         i.packing_rate_id, CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, i.reference_no, i.remarks, i.status,
         COALESCE(x.goods, 0) AS goods_qty, COALESCE(x.dp, 0) AS damaged_packets, COALESCE(x.ret, 0) AS returned_qty, COALESCE(x.dmg, 0) AS damaged_qty,
         COALESCE(x.amt, 0) AS amount, COALESCE(x.cnt, 0) AS receipt_count, u.full_name AS user_name
    FROM jw_issue i
    JOIN vendors ven ON ven.id = i.vendor_id
    JOIN materials m ON m.id = i.material_id
    JOIN users u ON u.id = i.user_id
    LEFT JOIN product_packing_rates r ON r.id = i.packing_rate_id
    LEFT JOIN product_master p ON p.id = r.product_id
    LEFT JOIN (SELECT issue_id, SUM(goods_qty) AS goods, SUM(damaged_packets) AS dp, SUM(covers_returned) AS ret, SUM(covers_damaged) AS dmg,
                      SUM(COALESCE(amount, goods_qty * COALESCE(unit_cost, 0))) AS amt, COUNT(*) AS cnt
                 FROM jw_receipt GROUP BY issue_id) x ON x.issue_id = i.id`;

// 1 cover = 1 packet: what is still with the vendor = sent - good packets - damaged packets - covers returned - covers damaged
const withBalance = (r) => ({
  ...r, weight_grams: r.weight_grams == null ? null : Number(r.weight_grams), gram_label: r.weight_grams == null ? '' : gramLabel(Number(r.weight_grams)),
  qty: Number(r.qty), goods_qty: Number(r.goods_qty), damaged_packets: Number(r.damaged_packets || 0), returned_qty: Number(r.returned_qty), damaged_qty: Number(r.damaged_qty),
  amount: r2(r.amount), receipt_count: Number(r.receipt_count || 0),
  balance: Math.max(r3(Number(r.qty) - Number(r.goods_qty) - Number(r.damaged_packets || 0) - Number(r.returned_qty) - Number(r.damaged_qty)), 0),
});

async function issueList() {
  const [rows] = await pool.query(`${ISSUE_SELECT} WHERE i.process <> 'SEMIYA' ORDER BY i.id DESC LIMIT 300`);
  return { items: rows.map(withBalance) };
}

const TRANSPORT = ['VEHICLE', 'TEMPO', 'AUTO', 'BIKE', 'COURIER', 'HAND'];

// Send to Vendor = one delivery challan (DC-xxxx) with many lines (cover + gram + qty). Each line is one jw_issue row (JW-xxxx),
// so Receive Goods still works line by line. The old one-cover body (material_id, quantity) is still accepted.
async function issueCreate(body, userId, ip) {
  const vendorId = v.toId(body.vendor_id, 'vendor');
  const date = v.date(body.issue_date, 'Date');
  const refNo = v.optStr(body.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const vendorMobile = v.optStr(body.vendor_mobile, 'Vendor mobile', 15);
  if (vendorMobile && !v.MOBILE_RE.test(vendorMobile)) throw new AppError('Vendor mobile must be exactly 10 digits');
  const mode = v.clean(body.transport_mode) ? String(body.transport_mode).toUpperCase() : null;
  if (mode && !TRANSPORT.includes(mode)) throw new AppError('Select how the goods are sent');
  const vehicleNo = v.optStr(body.vehicle_no, 'Vehicle no', 20);
  const driverName = v.optStr(body.driver_name, 'Driver / person name', 80);
  const driverMobile = v.optStr(body.driver_mobile, 'Driver mobile', 15);
  if (driverMobile && !v.MOBILE_RE.test(driverMobile)) throw new AppError('Driver mobile must be exactly 10 digits');
  if (['VEHICLE', 'TEMPO', 'AUTO'].includes(mode) && !vehicleNo) throw new AppError('Enter the vehicle number');

  const raw = Array.isArray(body.lines) ? body.lines
    : [{ material_id: body.material_id, weight_grams: body.weight_grams, quantity: body.quantity, packing_rate_id: body.packing_rate_id }];
  if (!raw.length) throw new AppError('Add at least one cover');
  const lines = raw.map((l, i) => {
    const at = `Line ${i + 1}`;
    return {
      materialId: v.toId(l && l.material_id, `${at}: cover`),
      grams: v.clean(l.weight_grams) ? v.positive(l.weight_grams, `${at}: Gram`, { max: 1000000, decimals: 2 }) : null,
      qty: v.positive(l.quantity, `${at}: Quantity`),
      rateId: v.clean(l.packing_rate_id) ? v.toId(l.packing_rate_id, `${at}: pack size`) : null,
      at,
    };
  });
  const keys = lines.map((l) => `${l.materialId}|${l.grams}`);
  if (new Set(keys).size !== keys.length) throw new AppError('The same cover + gram is added twice. Enter it in one line');

  return withTransaction(async (conn) => {
    const [ven] = await conn.query('SELECT id, vendor_name, status, mobile FROM vendors WHERE id = ?', [vendorId]);
    if (!ven.length) throw new AppError('Vendor not found', 404);
    if (ven[0].status !== 'ACTIVE') throw new AppError(`Vendor ${ven[0].vendor_name} is ${String(ven[0].status).toLowerCase()}`);
    const mobile = vendorMobile || ven[0].mobile || null;

    // check every line first (covers locked in id order)
    const mats = [...new Set(lines.map((l) => l.materialId))].sort((x, y) => x - y);
    const info = {};
    for (const materialId of mats) {
      const [mm] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ? FOR UPDATE', [materialId]);
      if (!mm.length) throw new AppError('Cover not found', 404);
      await assertCover(conn, materialId);
      const mine = lines.filter((l) => l.materialId === materialId);
      const total = r3(mine.reduce((t, l) => t + l.qty, 0));
      const ready = await sealedAvailable(conn, materialId);
      if (total > ready) throw new AppError(`Only ${ready} sealed ${mm[0].material_name} ${ready === 1 ? 'is' : 'are'} ready to send. Do Seal Printing first`, 409);
      const byGram = await sealedByGram(conn, materialId);
      for (const l of mine) {
        if (!l.grams) continue;
        const g = byGram.find((x) => x.weight_grams === Number(l.grams));
        const gReady = g ? g.ready : 0;
        if (l.qty > gReady) throw new AppError(`${l.at}: only ${gReady} sealed ${mm[0].material_name} of ${gramLabel(l.grams)} ${gReady === 1 ? 'is' : 'are'} ready to send`, 409);
      }
      info[materialId] = mm[0];
    }
    for (const l of lines) {
      if (!l.rateId) continue;
      const [pr] = await conn.query('SELECT id FROM product_packing_rates WHERE id = ? AND is_active = 1', [l.rateId]);
      if (!pr.length) throw new AppError(`${l.at}: pack size not found`, 404);
      await assertNotAsafoetida(conn, l.rateId, `${l.at}: `);
    }

    let challanNo = null; const out = [];
    for (const l of lines) {
      const [r] = await conn.query(
        `INSERT INTO jw_issue (issue_date, vendor_id, material_id, weight_grams, qty, packing_rate_id, reference_no, remarks,
                               vendor_mobile, transport_mode, vehicle_no, driver_name, driver_mobile, user_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [date, vendorId, l.materialId, l.grams, l.qty, l.rateId, refNo, remarks, mobile, mode, vehicleNo, driverName, driverMobile, userId]);
      if (!challanNo) challanNo = `DC-${String(r.insertId).padStart(4, '0')}`;
      const issueNo = `JW-${String(r.insertId).padStart(4, '0')}`;
      await conn.query('UPDATE jw_issue SET issue_no = ?, challan_no = ? WHERE id = ?', [issueNo, challanNo, r.insertId]);
      // the covers leave the material stock (checks the balance)
      const res = await stock.postTxn(conn, { material_id: l.materialId, direction: 'OUT', txn_type: 'ISSUE', qty: l.qty, txn_date: date, issue_type: 'OTHER',
        purpose: `Job work: sent to ${ven[0].vendor_name} (${challanNo}${l.grams ? `, ${gramLabel(l.grams)}` : ''})`.slice(0, 255),
        reference_type: 'MANUAL', reference_no: issueNo, entered_by: userId, remarks });
      out.push({ id: r.insertId, issue_no: issueNo, material_name: info[l.materialId].material_name, weight_grams: l.grams, qty: l.qty, closing_stock: res.closing_stock });
    }
    await audit({ userId, action: 'CREATE', table: 'jw_issue', recordId: out[0].id, newValues: {
      challan_no: challanNo, vendor_id: vendorId, transport_mode: mode, vehicle_no: vehicleNo, lines: out.map((x) => ({ issue_no: x.issue_no, qty: x.qty, weight_grams: x.weight_grams })) }, ip }, conn);
    return { challan_no: challanNo, issue_no: out[0].issue_no, vendor_name: ven[0].vendor_name, lines: out, qty: r3(out.reduce((t, x) => t + x.qty, 0)) };
  });
}

/* ---------- 3. Receive goods (adds the finished packets to Finished Goods stock) ---------- */
async function receiptList() {
  const [rows] = await pool.query(
    `SELECT t.id, t.receipt_date, t.issue_id, i.issue_no, i.challan_no, i.weight_grams, ven.vendor_name, m.material_name, m.unit, t.goods_qty, t.damaged_packets, t.covers_returned, t.covers_damaged,
            t.unit_cost, COALESCE(t.amount, t.goods_qty * COALESCE(t.unit_cost, 0)) AS amount, t.goods_weight, CONCAT(p.product_name, ' ', r.packing_size_label) AS goods_name, t.reference_no, t.remarks, u.full_name AS user_name
       FROM jw_receipt t
       JOIN jw_issue i ON i.id = t.issue_id JOIN vendors ven ON ven.id = i.vendor_id JOIN materials m ON m.id = i.material_id JOIN users u ON u.id = t.user_id
       LEFT JOIN product_packing_rates r ON r.id = t.packing_rate_id LEFT JOIN product_master p ON p.id = r.product_id
      WHERE i.process <> 'SEMIYA'
      ORDER BY t.id DESC LIMIT 300`);
  return { items: rows.map((x) => ({ ...x, goods_weight: x.goods_weight == null ? null : Number(x.goods_weight), goods_qty: Number(x.goods_qty), covers_returned: Number(x.covers_returned), covers_damaged: Number(x.covers_damaged),
    damaged_packets: Number(x.damaged_packets || 0), amount: r2(x.amount), unit_cost: x.unit_cost == null ? null : Number(x.unit_cost),
    weight_grams: x.weight_grams == null ? null : Number(x.weight_grams), gram_label: x.weight_grams == null ? '' : gramLabel(Number(x.weight_grams)) })) };
}

// Reads one receipt line (one job work no). base = date / reference / remarks / close shared by all lines of one challan.
function readReceipt(body, base = {}) {
  const src = { ...base, ...body };
  const issueId = v.toId(src.issue_id, 'job work issue');
  const date = v.date(src.receipt_date, 'Date');
  const goods = v.intRange(src.goods_qty, 'Good packets', 0, 100000000, 0);
  const damagedPk = v.intRange(src.damaged_packets, 'Damaged packets', 0, 100000000, 0); // found damaged on checking: not added to Finished Goods, not paid
  const returned = v.num(src.covers_returned, 'Covers returned');
  const damaged = v.num(src.covers_damaged, 'Covers damaged');
  const unitCost = v.num(src.unit_cost, 'Cost per packet', { max: 1000000, decimals: 4 });
  const weight = v.clean(src.goods_weight) ? v.positive(src.goods_weight, 'Weight (kg)', { max: 10000000, decimals: 3 }) : null;   // weighed on receipt, optional
  const refNo = v.optStr(src.reference_no, 'Challan / reference no', 60);
  const remarks = v.optStr(src.remarks, 'Remarks', 255);
  const closeIt = src.close_issue === true || src.close_issue === 'true';
  if (goods + damagedPk + returned + damaged <= 0 && !closeIt) throw new AppError('Enter the goods received');
  return { issueId, date, goods, damagedPk, returned, damaged, unitCost, weight, refNo, remarks, closeIt, packing_rate_id: src.packing_rate_id };
}

// Posts one receipt line inside a transaction
async function receiveLine(conn, d, userId, ip) {
  const { issueId, date, goods, damagedPk, returned, damaged, unitCost, weight, refNo, remarks, closeIt } = d;
  const body = { packing_rate_id: d.packing_rate_id };
  const [iss] = await conn.query('SELECT * FROM jw_issue WHERE id = ? FOR UPDATE', [issueId]);
  if (!iss.length || iss[0].process === 'SEMIYA') throw new AppError('Job work entry not found', 404);
  const is = iss[0];
  if (is.status !== 'OPEN') throw new AppError(`${is.issue_no} is already closed`, 409);
  const [[sum]] = await conn.query(
    'SELECT COALESCE(SUM(goods_qty),0) AS g, COALESCE(SUM(damaged_packets),0) AS p, COALESCE(SUM(covers_returned),0) AS r, COALESCE(SUM(covers_damaged),0) AS d FROM jw_receipt WHERE issue_id = ?', [issueId]);
  const balance = r3(Number(is.qty) - Number(sum.g) - Number(sum.p) - Number(sum.r) - Number(sum.d));
  const incoming = r3(goods + damagedPk + returned + damaged);
  if (incoming > balance + 0.0005) throw new AppError(`Only ${balance} are still with the vendor. Packets (good + damaged) + covers returned + covers damaged cannot be more`, 409);
  const amount = unitCost ? r2(goods * unitCost) : null; // job work amount = good packets x rate

  // finished packets -> Finished Goods stock
  let rateId = null; let fgId = null;
  if (goods > 0) {
    rateId = v.clean(body.packing_rate_id) ? v.toId(body.packing_rate_id, 'pack size') : is.packing_rate_id;
    if (!rateId) throw new AppError('Select the product pack size that came back');
    await assertNotAsafoetida(conn, rateId);
    const [[rate]] = await conn.query('SELECT id, product_id, sku_code, is_active FROM product_packing_rates WHERE id = ?', [rateId]);
    if (!rate) throw new AppError('Pack size not found', 404);
    if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
    const [fg] = await conn.query(
      `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock, unit_cost, remarks)
       VALUES (?,?,NULL,0,?,?,?,?,?)`, [rate.product_id, rateId, goods, goods, goods, unitCost || null, `Job work ${is.issue_no}`]);
    fgId = fg.insertId;
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,?)`, [fgId, date, goods, is.issue_no, userId, `Job work receipt${remarks ? `: ${remarks}` : ''}`.slice(0, 255)]);
  }
  // unused covers come back into the material stock
  if (returned > 0) {
    await stock.postTxn(conn, { material_id: is.material_id, direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: returned, txn_date: date,
      purpose: `Job work: covers returned (${is.issue_no})`, reference_type: 'MANUAL', reference_no: is.issue_no, entered_by: userId, remarks });
  }
  const [r] = await conn.query(
    `INSERT INTO jw_receipt (issue_id, receipt_date, goods_qty, damaged_packets, goods_weight, packing_rate_id, unit_cost, amount, covers_returned, covers_damaged, reference_no, remarks, fg_stock_id, user_id)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [issueId, date, goods, damagedPk, weight, rateId, unitCost || null, amount, returned, damaged, refNo, remarks, fgId, userId]);
  const left = r3(balance - incoming);
  if (left <= 0.0005 || closeIt) await conn.query("UPDATE jw_issue SET status = 'CLOSED' WHERE id = ?", [issueId]);
  await audit({ userId, action: 'CREATE', table: 'jw_receipt', recordId: r.insertId, newValues: { issue_no: is.issue_no, goods, damaged_packets: damagedPk, amount, returned, damaged, closed: left <= 0.0005 || closeIt }, ip }, conn);
  return { id: r.insertId, issue_no: is.issue_no, goods_qty: goods, damaged_packets: damagedPk, amount, balance: left <= 0.0005 || closeIt ? 0 : left, closed: left <= 0.0005 || closeIt };
}

async function receiptCreate(body, userId, ip) {
  // new form: one challan, many lines -> lines: [{ issue_id, goods_qty, damaged_packets, unit_cost, covers_returned, packing_rate_id }]
  if (Array.isArray(body.lines)) {
    const base = { receipt_date: body.receipt_date, reference_no: body.reference_no, remarks: body.remarks, close_issue: body.close_issue };
    const closeAll = body.close_issue === true || body.close_issue === 'true';
    const lines = body.lines.filter((l) => closeAll || [l.goods_qty, l.damaged_packets, l.covers_returned, l.covers_damaged].some((x) => Number(x) > 0));
    if (!lines.length) throw new AppError('Enter the packets received');
    const ds = lines.map((l) => readReceipt(l, base));
    return withTransaction(async (conn) => {
      const out = [];
      for (const d of ds) out.push(await receiveLine(conn, d, userId, ip));
      const sum = (k) => out.reduce((t, x) => t + Number(x[k] || 0), 0);
      return { lines: out, goods_qty: sum('goods_qty'), damaged_packets: sum('damaged_packets'), amount: r2(sum('amount')), closed: out.every((x) => x.closed) };
    });
  }
  const d = readReceipt(body);
  return withTransaction((conn) => receiveLine(conn, d, userId, ip));
}

// Object.assign keeps the same exports object, so a file that loads this one in a circular require still gets every function
/* ---------- 4. Tracking + 5. Payments (one row per challan DC-xxxx; an old entry without a challan uses its JW-xxxx) ---------- */
const jobRef = (i) => i.challan_no || i.issue_no;

async function tracking() {
  const [rows] = await pool.query(`${ISSUE_SELECT} WHERE i.process <> 'SEMIYA' ORDER BY i.id DESC LIMIT 1500`);
  const issues = rows.map(withBalance);
  const ids = issues.map((i) => i.id);
  const [recs] = ids.length ? await pool.query(
    `SELECT t.id, t.issue_id, t.receipt_date, t.goods_qty, t.damaged_packets, t.covers_returned, t.covers_damaged, t.unit_cost,
            COALESCE(t.amount, t.goods_qty * COALESCE(t.unit_cost, 0)) AS amount, t.reference_no, u.full_name AS user_name
       FROM jw_receipt t JOIN users u ON u.id = t.user_id WHERE t.issue_id IN (?) ORDER BY t.receipt_date, t.id`, [ids]) : [[]];
  const [pays] = await pool.query(
    `SELECT p.id, p.payment_no, p.job_ref, p.payment_date, p.amount, p.pay_mode, p.reference_no, p.remarks, u.full_name AS user_name
       FROM jw_payment p JOIN users u ON u.id = p.user_id ORDER BY p.payment_date, p.id`);
  const map = new Map();
  for (const i of issues) {
    const ref = jobRef(i);
    if (!map.has(ref)) {
      map.set(ref, { job_ref: ref, challan_no: i.challan_no, issue_date: i.issue_date, vendor_id: i.vendor_id, vendor_name: i.vendor_name, vendor_mobile: i.vendor_mobile,
        transport_mode: i.transport_mode, vehicle_no: i.vehicle_no, driver_name: i.driver_name, lines: [], receipts: [], payments: [] });
    }
    const c = map.get(ref);
    c.lines.push({ id: i.id, issue_no: i.issue_no, material_name: i.material_name, gram_label: i.gram_label, goods_name: i.goods_name, qty: i.qty,
      goods_qty: i.goods_qty, damaged_packets: i.damaged_packets, returned_qty: i.returned_qty, damaged_qty: i.damaged_qty, balance: i.balance, amount: i.amount, status: i.status });
    if (i.issue_date < c.issue_date) c.issue_date = i.issue_date;
  }
  const lineOf = new Map(issues.map((i) => [i.id, i]));
  for (const t of recs) {
    const i = lineOf.get(t.issue_id); if (!i) continue;
    map.get(jobRef(i)).receipts.push({ ...t, issue_no: i.issue_no, item: `${i.material_name}${i.gram_label ? ` ${i.gram_label}` : ''}`, goods_qty: Number(t.goods_qty),
      damaged_packets: Number(t.damaged_packets || 0), covers_returned: Number(t.covers_returned), covers_damaged: Number(t.covers_damaged), amount: r2(t.amount) });
  }
  for (const p of pays) if (map.has(p.job_ref)) map.get(p.job_ref).payments.push({ ...p, amount: r2(p.amount) });
  const items = [...map.values()].map((c) => {
    const sum = (k) => r3(c.lines.reduce((t, l) => t + Number(l[k] || 0), 0));
    const payable = r2(c.lines.reduce((t, l) => t + Number(l.amount || 0), 0));
    const paid = r2(c.payments.reduce((t, p) => t + Number(p.amount), 0));
    const pending = sum('balance');
    return { ...c, sent: sum('qty'), good: sum('goods_qty'), damaged_packets: sum('damaged_packets'), returned: sum('returned_qty'), covers_damaged: sum('damaged_qty'),
      pending, payable, paid, due: r2(Math.max(payable - paid, 0)),
      status: c.lines.every((l) => l.status !== 'OPEN') ? 'CLOSED' : (c.receipts.length ? 'PARTLY' : 'WITH_VENDOR') };
  });
  return { items };
}

const PAY_MODES = ['CASH', 'UPI', 'BANK', 'CHEQUE'];
async function paymentList() {
  const [rows] = await pool.query(
    `SELECT p.id, p.payment_no, p.job_ref, p.payment_date, p.amount, p.pay_mode, p.reference_no, p.remarks, ven.vendor_name, u.full_name AS user_name
       FROM jw_payment p JOIN vendors ven ON ven.id = p.vendor_id JOIN users u ON u.id = p.user_id ORDER BY p.id DESC LIMIT 300`);
  return { items: rows.map((r) => ({ ...r, amount: r2(r.amount) })) };
}

async function paymentCreate(body, userId, ip) {
  const ref = v.reqStr(body.job_ref, 'Challan', 30);
  const date = v.date(body.payment_date, 'Date');
  const amount = v.positive(body.amount, 'Amount', { max: 100000000, decimals: 2 });
  const mode = String(v.clean(body.pay_mode) || 'CASH').toUpperCase();
  if (!PAY_MODES.includes(mode)) throw new AppError('Select the payment mode');
  const refNo = v.optStr(body.reference_no, 'Reference no', 60);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  return withTransaction(async (conn) => {
    const [iss] = await conn.query('SELECT id, vendor_id FROM jw_issue WHERE challan_no = ? OR (challan_no IS NULL AND issue_no = ?) FOR UPDATE', [ref, ref]);
    if (!iss.length) throw new AppError('Challan not found', 404);
    const [[a]] = await conn.query('SELECT COALESCE(SUM(COALESCE(amount, goods_qty * COALESCE(unit_cost, 0))), 0) AS q FROM jw_receipt WHERE issue_id IN (?)', [iss.map((x) => x.id)]);
    const [[b]] = await conn.query('SELECT COALESCE(SUM(amount), 0) AS q FROM jw_payment WHERE job_ref = ?', [ref]);
    const due = r2(Number(a.q) - Number(b.q));
    if (due <= 0) throw new AppError(`Nothing is due for ${ref}. Enter the rate in Receive Goods first`, 409);
    if (amount > due + 0.005) throw new AppError(`Only ₹${due} is due for ${ref}`, 409);
    const [r] = await conn.query(
      'INSERT INTO jw_payment (job_ref, vendor_id, payment_date, amount, pay_mode, reference_no, remarks, user_id) VALUES (?,?,?,?,?,?,?,?)',
      [ref, iss[0].vendor_id, date, amount, mode, refNo, remarks, userId]);
    const payNo = `JWP-${String(r.insertId).padStart(4, '0')}`;
    await conn.query('UPDATE jw_payment SET payment_no = ? WHERE id = ?', [payNo, r.insertId]);
    await audit({ userId, action: 'CREATE', table: 'jw_payment', recordId: r.insertId, newValues: { payment_no: payNo, job_ref: ref, amount, mode }, ip }, conn);
    return { id: r.insertId, payment_no: payNo, job_ref: ref, amount, due: r2(due - amount) };
  });
}

Object.assign(module.exports, { lookups, sealList, sealCreate, issueList, issueCreate, receiptList, receiptCreate, tracking, paymentList, paymentCreate });