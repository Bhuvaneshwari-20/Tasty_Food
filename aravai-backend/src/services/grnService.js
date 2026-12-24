// Goods Receipt Note: what actually arrived against an APPROVED purchase order. A PO can have many GRNs (part deliveries).
//   received = accepted + rejected.  pending (per PO line) = ordered - accepted so far.  Rejected goods go back to the vendor.
// Raw Material POs: the ACCEPTED quantity is added to Material Stock (Material Card) through stockService.postTxn, with the GRN / PO reference.
//   Materials configured as "test before stock": the GRN is saved, stock waits for Sample -> Moisture test -> approval -> Final QC (qcDecide).
// Machine / Other POs: recorded only, no stock.
// Cost: each posted line saves its unit cost (PO taxable value per unit, excl. GST) on the stock transaction; postTxn blends it into
//   materials.avg_cost. grn_details.unit_cost / line_value stay the invoice rate (incl. GST) used by the GRN value and vendor payment.
// Cancel GRN: the stock is taken back out (refused when that stock was already used) and the same value is taken back out of the average.
// Pack COVER materials (material_type = 'COVER', stocked in KG): the GRN line also carries the number of covers (cover_pcs).
//   materials.cover_pcs keeps the piece balance next to the kg balance; cover_pcs_ledger keeps every piece IN / OUT.
const { pool, withTransaction } = require('../config/db');
const { nextNumber } = require('../utils/numbering');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const P = require('../utils/purchaseCommon');
const stock = require('./stockService');
const orders = require('./purchaseOrderService');
const purchaseAlerts = require('./purchaseNotifyService');
const lab = require('./labTestService');
const lots = require('./stockLotService');
const directFg = require('../utils/directFg');
const jobWork = require('./jobWorkProcessService');
const { coverIds } = require('../utils/materialKind');
// QC result of a GRN: everything accepted / part rejected / everything rejected
const QC = ['ACCEPTED', 'PARTIAL', 'REJECTED'];
const QTY = `(SELECT COALESCE(SUM(d.received_qty), 0) FROM grn_details d WHERE d.grn_id = g.id) AS received_qty,
         (SELECT COALESCE(SUM(d.accepted_qty), 0) FROM grn_details d WHERE d.grn_id = g.id) AS accepted_qty,
         (SELECT COALESCE(SUM(d.rejected_qty), 0) FROM grn_details d WHERE d.grn_id = g.id) AS rejected_qty`;
const QC_SQL = `(CASE WHEN NOT EXISTS (SELECT 1 FROM grn_details d WHERE d.grn_id = g.id AND d.rejected_qty > 0) THEN 'ACCEPTED'
                      WHEN NOT EXISTS (SELECT 1 FROM grn_details d WHERE d.grn_id = g.id AND d.accepted_qty > 0) THEN 'REJECTED'
                      ELSE 'PARTIAL' END)`;
const qcOf = (accepted, rejected) => (rejected <= P.EPS ? 'ACCEPTED' : accepted <= P.EPS ? 'REJECTED' : 'PARTIAL');

const HEAD_SELECT = `
  SELECT g.*, p.po_number, p.po_date, p.purchase_type, i.indent_no, i.indent_type, vn.vendor_code, vn.vendor_name,
         u.full_name AS created_by_name, cu.full_name AS cancelled_by_name,
         (SELECT COUNT(*) FROM grn_details d WHERE d.grn_id = g.id) AS item_count,(SELECT COUNT(*) FROM grn_details d WHERE d.grn_id = g.id AND d.raw_qc_status = 'PENDING') AS raw_qc_pending,
         ${QTY}, ${QC_SQL} AS qc_status
    FROM grn_master g
    JOIN purchase_order_master p ON p.id = g.po_id
    JOIN indent_master i ON i.id = p.indent_id
    JOIN vendors vn ON vn.id = g.vendor_id
    JOIN users u ON u.id = g.created_by
    LEFT JOIN users cu ON cu.id = g.cancelled_by`;

const shapeHead = (r) => ({
  ...r, grn_date: String(r.grn_date).slice(0, 10), po_date: String(r.po_date).slice(0, 10),
  invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : null, grn_value: Number(r.grn_value), item_count: Number(r.item_count),
  received_qty: P.r3(r.received_qty), accepted_qty: P.r3(r.accepted_qty), rejected_qty: P.r3(r.rejected_qty),
});

async function getById(idRaw, db = pool) {
  const id = v.toId(idRaw, 'GRN id');
  const [rows] = await db.query(`${HEAD_SELECT} WHERE g.id = ?`, [id]);
  if (!rows.length) throw new AppError('GRN not found', 404);
  const [lines] = await db.query(
   `SELECT d.*, pd.material_description, pd.unit, pd.ordered_qty, m.material_code, lt.test_no AS lab_test_no, lt.moisture_pct
   FROM grn_details d JOIN purchase_order_details pd ON pd.id = d.po_detail_id LEFT JOIN materials m ON m.id = d.material_id
   LEFT JOIN lab_tests lt ON lt.id = d.lab_test_id WHERE d.grn_id = ? ORDER BY d.id`, [id]);
  const num = ['received_qty', 'accepted_qty', 'rejected_qty', 'unit_cost', 'line_value', 'ordered_qty'];
  return { ...shapeHead(rows[0]), lines: lines.map((l) => { const o = { ...l, stocked: !!l.stock_txn_id }; num.forEach((k) => { o[k] = Number(l[k]); }); return o; }) };
}

async function list(q) {
  const { page, limit, offset } = v.paging(q);
  const where = [];
  const args = [];
  const search = v.clean(q.search);
  if (search) {
    const like = `%${search}%`;
    where.push('(g.grn_no LIKE ? OR p.po_number LIKE ? OR g.invoice_no LIKE ? OR g.challan_no LIKE ? OR vn.vendor_name LIKE ?)');
    args.push(like, like, like, like, like);
  }
  if (q.po_id) { where.push('g.po_id = ?'); args.push(v.toId(q.po_id, 'PO id')); }
  if (q.vendor_id) { where.push('g.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  if (q.status) { where.push('g.status = ?'); args.push(P.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status')); }
  if (q.qc) { where.push(`${QC_SQL} = ?`); args.push(P.enumOf(q.qc, QC, 'QC status')); }
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await pool.query(
    `SELECT COUNT(*) AS total FROM grn_master g JOIN purchase_order_master p ON p.id = g.po_id JOIN vendors vn ON vn.id = g.vendor_id ${w}`, args);
  const [rows] = await pool.query(`${HEAD_SELECT} ${w} ORDER BY g.id DESC LIMIT ? OFFSET ?`, [...args, limit, offset]);
  const [counts] = await pool.query('SELECT status, COUNT(*) AS n FROM grn_master GROUP BY status');
  // QC counts (posted GRNs) and the quantities of the listed filter
  const [qcRows] = await pool.query(`SELECT ${QC_SQL} AS qc, COUNT(*) AS n FROM grn_master g WHERE g.status = 'POSTED' GROUP BY qc`);
  const [[tot]] = await pool.query(
    `SELECT COALESCE(SUM(d.received_qty), 0) AS received, COALESCE(SUM(d.accepted_qty), 0) AS accepted, COALESCE(SUM(d.rejected_qty), 0) AS rejected,
            COALESCE(SUM(d.line_value), 0) AS value
       FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN purchase_order_master p ON p.id = g.po_id JOIN vendors vn ON vn.id = g.vendor_id
      ${w ? `${w} AND` : 'WHERE'} g.status = 'POSTED'`, args);
  const qc = Object.fromEntries(QC.map((k) => [k, Number((qcRows.find((r) => r.qc === k) || {}).n || 0)]));
  return {
    items: rows.map(shapeHead), page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
    // QC_* keys sit next to the status counts (the list screen excludes them from "All")
    summary: { ...Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])), QC_ACCEPTED: qc.ACCEPTED, QC_PARTIAL: qc.PARTIAL, QC_REJECTED: qc.REJECTED },
    qc_summary: qc,
    totals: { received_qty: P.r3(tot.received), accepted_qty: P.r3(tot.accepted), rejected_qty: P.r3(tot.rejected), accepted_value: P.r2(tot.value) },
  };
}

/* ---------- GRN register: one row per received item of every GRN (read only) ---------- */
async function report(q = {}) {
  const where = [];
  const args = [];
  const s = v.clean(q.search);
  if (s) {
    const like = `%${s}%`;
    where.push('(g.grn_no LIKE ? OR g.invoice_no LIKE ? OR g.challan_no LIKE ? OR p.po_number LIKE ? OR vn.vendor_name LIKE ? OR i.indent_no LIKE ? OR pd.material_description LIKE ?)');
    args.push(like, like, like, like, like, like, like);
  }
  if (v.clean(q.from)) { where.push('g.grn_date >= ?'); args.push(v.date(q.from, 'From date', { allowFuture: true })); }
  if (v.clean(q.to)) { where.push('g.grn_date <= ?'); args.push(v.date(q.to, 'To date', { allowFuture: true })); }
  if (q.vendor_id) { where.push('g.vendor_id = ?'); args.push(v.toId(q.vendor_id, 'vendor id')); }
  where.push('g.status = ?'); args.push(P.enumOf(q.status, ['POSTED', 'CANCELLED'], 'Status', 'POSTED'));
  const [rows] = await pool.query(
    `SELECT d.id, g.id AS grn_id, g.grn_no, g.grn_date, g.invoice_no, g.invoice_date, g.challan_no, g.vehicle_no, g.status,
            p.id AS po_id, p.po_number, i.indent_no, vn.vendor_name, pd.material_description, pd.unit, pd.ordered_qty,
                      d.received_qty, d.accepted_qty, d.rejected_qty, d.unit_cost, d.line_value, d.stock_txn_id, d.remarks, lt.moisture_pct 
       FROM grn_details d
       JOIN grn_master g ON g.id = d.grn_id
       JOIN purchase_order_details pd ON pd.id = d.po_detail_id
       JOIN purchase_order_master p ON p.id = g.po_id
       JOIN indent_master i ON i.id = p.indent_id
           JOIN vendors vn ON vn.id = g.vendor_id
       LEFT JOIN lab_tests lt ON lt.id = d.lab_test_id
      WHERE ${where.join(' AND ')}
      ORDER BY g.grn_date DESC, g.id DESC, d.id LIMIT 1000`, args);
  const items = rows.map((r) => {
    const o = { ...r, grn_date: String(r.grn_date).slice(0, 10), invoice_date: r.invoice_date ? String(r.invoice_date).slice(0, 10) : null, stocked: !!r.stock_txn_id };
    ['ordered_qty', 'received_qty', 'accepted_qty', 'rejected_qty', 'unit_cost', 'line_value'].forEach((k) => { o[k] = Number(r[k]); });
    o.qc_status = qcOf(o.accepted_qty, o.rejected_qty);
    return o;
  });
  const sum = (k, f = P.r3) => f(items.reduce((a, x) => a + x[k], 0));
  return {
    items,
    summary: { rows: items.length, grns: new Set(items.map((x) => x.grn_id)).size, received_qty: sum('received_qty'), accepted_qty: sum('accepted_qty'),
      rejected_qty: sum('rejected_qty'), value: sum('line_value', P.r2), rejected_rows: items.filter((x) => x.rejected_qty > P.EPS).length },
  };
}

async function create(body, userId, ip) {
  const poId = v.toId(body.po_id, 'purchase order');
  const grnDate = v.date(body.grn_date, 'Receipt date');
  const invoiceNo = v.optStr(body.invoice_no, 'Invoice number', 50);
  const challanNo = v.optStr(body.challan_no, 'Challan number', 50);
  if (!invoiceNo && !challanNo) throw new AppError('Enter the invoice number or the delivery challan number');
  const invoiceDate = v.clean(body.invoice_date) ? v.date(body.invoice_date, 'Invoice date') : null;
  const vehicleNo = v.optStr(body.vehicle_no, 'Vehicle number', 30);
  const remarks = v.optStr(body.remarks, 'Remarks', 255);

  const out = await withTransaction(async (conn) => {
    const [[po]] = await conn.query(
      `SELECT p.*, i.indent_type, vn.vendor_name FROM purchase_order_master p JOIN indent_master i ON i.id = p.indent_id JOIN vendors vn ON vn.id = p.vendor_id
        WHERE p.id = ? FOR UPDATE`, [poId]);
    if (!po) throw new AppError('Purchase order not found', 404);
    if (!P.PO_RECEIVABLE.includes(po.status)) {
      throw new AppError(`PO ${po.po_number} is ${po.status.toLowerCase().replace(/_/g, ' ')}. Goods can be received only against an approved PO that is not completed`);
    }
    if (grnDate < String(po.po_date).slice(0, 10)) throw new AppError('Receipt date cannot be before the PO date');
    if (invoiceNo) {
      const [[dup]] = await conn.query("SELECT grn_no FROM grn_master WHERE po_id = ? AND invoice_no = ? AND status = 'POSTED' LIMIT 1", [poId, invoiceNo]);
      if (dup) throw new AppError(`Invoice ${invoiceNo} is already received in ${dup.grn_no}`, 409);
    }

    const poLines = await orders.loadLines(conn, poId);
    const byId = new Map(poLines.map((l) => [l.id, l]));
    const seen = new Set();
    const lines = P.cleanLines(body.lines, 'item').map((l, i) => {
      const pl = byId.get(v.toId(l.po_detail_id, `Item ${i + 1}: PO item`));
      if (!pl) throw new AppError(`Item ${i + 1} is not an item of PO ${po.po_number}`);
      if (seen.has(pl.id)) throw new AppError(`${pl.material_description} is added twice`);
      seen.add(pl.id);
      const name = pl.material_description;
      const received = v.num(l.received_qty, `${name}: received quantity`);
      const accepted = v.num(l.accepted_qty === undefined || l.accepted_qty === '' ? received : l.accepted_qty, `${name}: accepted quantity`);
      if (accepted > received + P.EPS) throw new AppError(`${name}: accepted quantity cannot be more than the received quantity`);
      if (received > pl.pending_qty + P.EPS) throw new AppError(`${name}: only ${pl.pending_qty} ${pl.unit || ''} is pending on this PO, you cannot receive ${received}`);
      const rejected = P.r3(received - accepted);
      if (l.rejected_qty !== undefined && l.rejected_qty !== '' && Math.abs(v.num(l.rejected_qty, `${name}: rejected quantity`) - rejected) > P.EPS) {
        throw new AppError(`${name}: received (${received}) must be accepted + rejected`);
      }
      if (accepted > pl.pending_qty + P.EPS) throw new AppError(`${name}: only ${pl.pending_qty} ${pl.unit || ''} is pending on this PO (accepted ${accepted})`);
      const count = (val, label) => (val === undefined || val === null || val === '' ? null : v.intRange(val, `${name}: ${label}`, 1, 1000000, null));
      const coverPcs = count(l.cover_pcs, 'cover pieces');   // pack covers: pieces in the accepted quantity (must stay AFTER the count helper above)
      return { pl, received, accepted, rejected, boxes: count(l.box_count, 'boxes'), perBox: count(l.pcs_per_box, 'pcs per box'), coverPcs, remarks: v.optStr(l.remarks, `${name}: remarks`, 255) };
    }).filter((l) => l.received > 0);
    if (!lines.length) throw new AppError('Enter the received quantity of at least one item');
    // same for a delivery challan (no invoice yet): one challan cannot bring the same material in twice
    if (!invoiceNo && challanNo) {
      for (const l of lines) {
        if (!l.pl.material_id) continue;
        const [[dupChallan]] = await conn.query(
          `SELECT g.grn_no FROM grn_master g JOIN grn_details d ON d.grn_id = g.id
            WHERE g.vendor_id = ? AND g.challan_no = ? AND g.status = 'POSTED' AND d.material_id = ? LIMIT 1`, [po.vendor_id, challanNo, l.pl.material_id]);
        if (dupChallan) throw new AppError(`${l.pl.material_description}: challan ${challanNo} of this vendor was already received in ${dupChallan.grn_no}`, 409);
      }
    }
    // the same vendor invoice cannot bring the same material in twice, even on another PO
    if (invoiceNo) {
      for (const l of lines) {
        if (!l.pl.material_id) continue;
        const [[dupItem]] = await conn.query(
          `SELECT g.grn_no, p.po_number FROM grn_master g JOIN grn_details d ON d.grn_id = g.id JOIN purchase_order_master p ON p.id = g.po_id
            WHERE g.vendor_id = ? AND g.invoice_no = ? AND g.status = 'POSTED' AND d.material_id = ? LIMIT 1`, [po.vendor_id, invoiceNo, l.pl.material_id]);
        if (dupItem) throw new AppError(`${l.pl.material_description}: invoice ${invoiceNo} of this vendor was already received in ${dupItem.grn_no} (PO ${dupItem.po_number})`, 409);
      }
    }
    // Raw material PO: a lab test is raised for every line when the PO is approved. Goods can be received (stock added) only for the
    // quantity that PASSED that test. A line needs one PASS test whose free quantity covers the accepted quantity.
    const free = await directFg.labFree(conn, lines.map((l) => l.pl.material_id));
        const covers = await coverIds(conn, lines.map((l) => l.pl.material_id));
    const links = await directFg.packLinks(conn, lines.map((l) => l.pl.material_id));
    for (const l of lines) {
      l.lab = null; l.test = null;
      l.link = links.get(l.pl.material_id) || null;
      if (l.link && l.accepted > 0) {
        // PO in boxes: pcs in one box (as typed on this GRN). PO in pcs / other: the saved "packs in 1 unit".
        const per = directFg.isBoxUnit(l.pl.unit) && l.perBox ? l.perBox : l.link.packs_per_unit;
        l.packs = Math.floor(l.accepted * per + 0.001);
        l.per = per;
        if (l.packs <= 0) throw new AppError(`${l.pl.material_description}: the accepted quantity is less than one packet`);
      }
      if (po.indent_type !== 'RAW_MATERIAL' || !l.pl.material_id || l.accepted <= 0 || free.has(l.pl.material_id) || covers.has(l.pl.material_id)) continue;
         if (!(await lab.requiresRawTest(conn, l.pl.material_id))) continue;   // no purchase test configured for this material (e.g. Salt): stock posts as before
      // PASS is not approval. A test in the approval workflow counts only after the Quality Engineer APPROVED it, and only for the
      // approved quantity (qc_approved_qty). Tests made before the workflow (submit_state NULL) keep the old rule: PASS, tested quantity.
      const [tests] = await conn.query(
        `SELECT id, test_no, submit_state, approved_at,
                (CASE WHEN submit_state IS NULL THEN tested_qty ELSE COALESCE(qc_approved_qty, 0) END) - consumed_qty AS free
           FROM lab_tests
          WHERE po_detail_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1 AND result = 'PASS'
            AND (submit_state IS NULL OR (approved_at IS NOT NULL AND qc_approved_qty > 0))
          ORDER BY id FOR UPDATE`, [l.pl.id]);
      const t = tests.find((x) => Number(x.free) + P.EPS >= l.accepted);
      if (!t) {
        const best = tests.reduce((m, x) => Math.max(m, Number(x.free)), 0);
        const [[w]] = await conn.query(
          `SELECT COUNT(*) AS n FROM lab_tests WHERE po_detail_id = ? AND stage = 'RAW_MATERIAL' AND is_current = 1 AND submit_state IS NOT NULL
              AND approved_at IS NULL AND result = 'PASS'`, [l.pl.id]);
        throw new AppError(`${l.pl.material_description}: the lab test must be APPROVED by the Quality Engineer before GRN${Number(w.n) ? ' (PASS, waiting for approval)' : ''}. `
          + `Approved quantity available ${P.r3(best)} ${l.pl.unit || ''}, accepted ${l.accepted}`, 409);
      }
      l.test = t;
      await lab.assertPurchaseTestsPassed(conn, t.id);
    }
    const no = await nextNumber(conn, 'GRN');
    const value = P.r2(lines.reduce((s, l) => s + l.accepted * l.pl.unit_cost, 0));
    const [r] = await conn.query(
      `INSERT INTO grn_master (grn_no, grn_date, po_id, vendor_id, invoice_no, invoice_date, challan_no, vehicle_no, grn_value, status, remarks, created_by)
       VALUES (?,?,?,?,?,?,?,?,?, 'POSTED', ?, ?)`,
      [no, grnDate, poId, po.vendor_id, invoiceNo, invoiceDate, challanNo, vehicleNo, value, remarks, userId]);

    const toStock = po.indent_type === 'RAW_MATERIAL';
    const alerts = [];
    for (const l of lines) {
      let txnId = null;

      if (toStock && l.pl.material_id && l.accepted > 0 && !l.lab && !l.link) {
        const [[m]] = await conn.query('SELECT id, material_name, unit, material_type FROM materials WHERE id = ? FOR UPDATE', [l.pl.material_id]);
        const unit = String(m.unit || '').trim();

        if (!unit) {
          if (!l.pl.unit) throw new AppError(`${m.material_name} has no unit. Set its unit in Material Master first`);
          await conn.query('UPDATE materials SET unit = ? WHERE id = ?', [l.pl.unit, m.id]);
        } else if (l.pl.unit && unit.toUpperCase() !== String(l.pl.unit).toUpperCase()) {
          throw new AppError(`${m.material_name} is stocked in ${unit} but the PO is in ${l.pl.unit}`);
        }

        // Pack cover: the number of covers is compulsory (kg alone cannot be packed against later)
        if (m.material_type === 'COVER' && !(l.coverPcs > 0)) {
          throw new AppError(`${m.material_name}: enter the number of covers (pcs) received`);
        }

        const ref = invoiceNo || challanNo;
        const [dupStock] = await conn.query(
          `SELECT id FROM material_stock_transactions
            WHERE txn_type = 'INWARD' AND reference_type = 'MANUAL' AND vendor_id = ? AND reference_no = ? AND material_id = ? LIMIT 1`,
          [po.vendor_id, ref, m.id]);
        if (dupStock.length) {
          throw new AppError(`${m.material_name}: invoice / challan ${ref} was already entered by hand in Material Stock`, 409);
        }

        // Taxable unit cost excludes GST.
        const taxableUnit = l.pl.ordered_qty > 0
          ? (Number(l.pl.line_total) - Number(l.pl.gst_amount || 0)) / Number(l.pl.ordered_qty)
          : 0;

        const res = await stock.postTxn(conn, {
          material_id: m.id, direction: 'IN', txn_type: 'INWARD', qty: l.accepted, txn_date: v.date(null),
          vendor_id: po.vendor_id, agency_supplier: po.vendor_name,
          purpose: `GRN ${no} received against PO ${po.po_number}`,
          reference_type: 'PO', reference_no: ref, po_id: poId, indent_id: po.indent_id, grn_no: no,
          entered_by: userId, remarks, unit_cost: Math.max(taxableUnit, 0), skip_lot_sync: true,
        });
        txnId = res.txn_id;
        if (res.low_stock_alert) alerts.push(res.low_stock_alert);

        // Pack cover: add the pieces next to the kg
        if (m.material_type === 'COVER') {
          l.coverMaterialId = m.id;
          l.coverKg = l.accepted * ({ KG: 1, GRAM: 0.001 }[unit.toUpperCase()] || 1);
          await conn.query('UPDATE materials SET cover_pcs = COALESCE(cover_pcs, 0) + ? WHERE id = ?', [l.coverPcs, m.id]);
        }
      }

      const [gd] = await conn.query(
        `INSERT INTO grn_details (grn_id, po_detail_id, material_id, received_qty, accepted_qty, rejected_qty, unit_cost, line_value, stock_txn_id, remarks)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [r.insertId, l.pl.id, l.pl.material_id, l.received, l.accepted, l.rejected, l.pl.unit_cost, P.r2(l.accepted * l.pl.unit_cost), txnId, l.remarks]);

      if (l.coverMaterialId) {
        await conn.query('UPDATE grn_details SET cover_pcs = ? WHERE id = ?', [l.coverPcs, gd.insertId]);
        await conn.query(
          `INSERT INTO cover_pcs_ledger (material_id, txn_date, direction, pcs, kg, reference_no, grn_detail_id, stock_txn_id, remarks, created_by)
           VALUES (?,?,'IN',?,?,?,?,?,?,?)`,
          [l.coverMaterialId, grnDate, l.coverPcs, l.coverKg, no, gd.insertId, txnId, `GRN ${no} (PO ${po.po_number})`, userId]);
      }

      if (l.packs) {
        // Semiya / Asafoetida: straight into Finished Goods (not into Material Stock)
        const taxable = l.pl.ordered_qty > 0 ? (Number(l.pl.line_total) - Number(l.pl.gst_amount || 0)) / Number(l.pl.ordered_qty) : 0;
        const unitCost = Math.round((Math.max(taxable, 0) / l.per) * 10000) / 10000;
        const fgId = await jobWork.postFinishedGoods(conn, { rateId: l.link.packing_rate_id, qty: l.packs, date: grnDate, reference: no, userId,
          remarks: `GRN ${no} (PO ${po.po_number})`, unitCost: unitCost || null });
        await conn.query('UPDATE grn_details SET fg_stock_id = ?, fg_qty = ? WHERE id = ?', [fgId, l.packs, gd.insertId]);
      }
      if (l.boxes || l.perBox) await conn.query('UPDATE grn_details SET box_count = ?, pcs_per_box = ? WHERE id = ?', [l.boxes, l.perBox, gd.insertId]);

      if (l.lab) {
        // Stock is posted later, at QC approval (after the moisture test)
        await conn.query(`UPDATE grn_details SET raw_qc_status = 'PENDING' WHERE id = ?`, [gd.insertId]);
      }
      if (l.test) {
        // tested before GRN: link the passed test, use up its quantity
        await conn.query(`UPDATE grn_details SET lab_test_id = ?, raw_qc_status = 'APPROVED', qc_approved_qty = ? WHERE id = ?`, [l.test.id, l.accepted, gd.insertId]);
        await conn.query('UPDATE lab_tests SET consumed_qty = consumed_qty + ? WHERE id = ?', [l.accepted, l.test.id]);
      }
      if (txnId) {
        await lots.createGrnLot(conn, {
          material_id: l.pl.material_id, grn_detail_id: gd.insertId, lot_no: `${no}-${gd.insertId}`, qty: l.accepted,
          lab_test_id: l.test ? l.test.id : null, po_approved: l.test ? 1 : 0,
        });
      }
    }
    const poStatus = await orders.refreshReceipt(conn, poId);
    await audit({ userId, action: 'CREATE', table: 'grn_master', recordId: r.insertId,
      newValues: { grn_no: no, po_id: poId, invoice_no: invoiceNo, value, lines: lines.map((l) => ({ po_detail_id: l.pl.id, received: l.received, accepted: l.accepted, cover_pcs: l.coverPcs || null })) }, ip }, conn);
    const grn = await getById(r.insertId, conn);
    return { ...grn, po_status: poStatus, stock_updated: toStock && lines.some((l) => !l.lab && !l.link && l.accepted > 0),
      fg_added: lines.reduce((s, l) => s + (l.packs || 0), 0), qc_pending: lines.some((l) => l.lab), low_stock_alerts: alerts, po_created_by: po.created_by };
  });
  purchaseAlerts.grnPosted(out, out.po_created_by, userId);
  return out;
}

async function cancel(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'GRN id');
  const reason = v.reqStr(body.reason, 'Reason', 255);
  return withTransaction(async (conn) => {
    const [[g]] = await conn.query('SELECT * FROM grn_master WHERE id = ? FOR UPDATE', [id]);
    if (!g) throw new AppError('GRN not found', 404);
    if (g.status !== 'POSTED') throw new AppError(`GRN ${g.grn_no} is already cancelled`);
    const [[po]] = await conn.query('SELECT id, po_number, status, indent_id FROM purchase_order_master WHERE id = ? FOR UPDATE', [g.po_id]);
    if (po.status === 'CLOSED') throw new AppError(`PO ${po.po_number} is closed. A GRN of a closed PO cannot be cancelled`);
    const [lines] = await conn.query('SELECT * FROM grn_details WHERE grn_id = ?', [id]);
    for (const l of lines) {
      if (l.lab_test_id) {
        await conn.query('UPDATE lab_tests SET consumed_qty = GREATEST(consumed_qty - ?, 0) WHERE id = ?', [Number(l.accepted_qty), l.lab_test_id]);
      }

      // Direct-to-Finished-Goods line: take the packets back, only while none of them has moved
      if (l.fg_stock_id) {
        const [[fg]] = await conn.query('SELECT available_qty, stock_inward FROM finished_goods_stock WHERE id = ? FOR UPDATE', [l.fg_stock_id]);
        const [[t]] = await conn.query('SELECT COUNT(*) AS n FROM finished_goods_transactions WHERE fg_stock_id = ?', [l.fg_stock_id]);
        if (fg && (Number(t.n) > 1 || Number(fg.available_qty) !== Number(fg.stock_inward))) {
          throw new AppError(`Cannot cancel ${g.grn_no}: some of its packets already left Finished Goods`);
        }
        await conn.query('DELETE FROM finished_goods_transactions WHERE fg_stock_id = ?', [l.fg_stock_id]);
        await conn.query('UPDATE grn_details SET fg_stock_id = NULL WHERE id = ?', [l.id]);
        await conn.query('DELETE FROM finished_goods_stock WHERE id = ?', [l.fg_stock_id]);
      }

      // Machine/Other PO, QC pending or QC rejected: no stock was posted, nothing to take back
      if (!l.stock_txn_id) continue;

      const [[inTxn]] = await conn.query('SELECT unit_cost, qty FROM material_stock_transactions WHERE id = ?', [l.stock_txn_id]);
      const postedQty = Number(inTxn.qty); // actual stocked qty (accepted minus lab sample)

      const lot = await lots.lotOfGrnLine(conn, l.id);
      if (lot && Number(lot.remaining_qty) < postedQty - 0.0005) {
        throw new AppError(`Cannot cancel ${g.grn_no}: part of its stock was already used in a batch`);
      }

      // Pack cover: the pieces must still be in stock (checked BEFORE the kg is taken out)
      if (l.cover_pcs) {
        const [[cm]] = await conn.query('SELECT cover_pcs FROM materials WHERE id = ? FOR UPDATE', [l.material_id]);
        if (Number(cm.cover_pcs) < Number(l.cover_pcs)) {
          throw new AppError(`Cannot cancel ${g.grn_no}: some of its covers were already used in packing`);
        }
      }

      try {
        await stock.postTxn(conn, {
          material_id: l.material_id, direction: 'OUT', txn_type: 'ADJUSTMENT_OUT', qty: postedQty, txn_date: v.date(null), vendor_id: g.vendor_id,
          purpose: `GRN ${g.grn_no} cancelled: ${reason}`, reference_type: 'PO', reference_no: g.invoice_no || g.challan_no,
          po_id: g.po_id, indent_id: po.indent_id, grn_no: g.grn_no, grn_detail_id: l.id, entered_by: userId, remarks: reason,
          unit_cost: inTxn.unit_cost != null ? Number(inTxn.unit_cost) : undefined, reverse_cost: true, // takes the same value back out of the average
        });
      } catch (e) {
        if (e.status === 400) throw new AppError(`Cannot cancel ${g.grn_no}: ${e.message}. That stock was already used`);
        throw e;
      }

      // Pack cover: take the pieces back and write the ledger line
      if (l.cover_pcs) {
        await conn.query('UPDATE materials SET cover_pcs = GREATEST(COALESCE(cover_pcs, 0) - ?, 0) WHERE id = ?', [l.cover_pcs, l.material_id]);
        await conn.query(
          `INSERT INTO cover_pcs_ledger (material_id, txn_date, direction, pcs, kg, reference_no, grn_detail_id, remarks, created_by)
           VALUES (?,CURDATE(),'OUT',?,?,?,?,?,?)`,
          [l.material_id, l.cover_pcs, Number(l.accepted_qty), g.grn_no, l.id, `GRN ${g.grn_no} cancelled: ${reason}`, userId]);
      }
    }
    await conn.query("UPDATE grn_master SET status = 'CANCELLED', cancel_reason = ?, cancelled_by = ?, cancelled_at = NOW() WHERE id = ?", [reason, userId, id]);
    await orders.refreshReceipt(conn, g.po_id);
    await audit({ userId, action: 'CANCEL', table: 'grn_master', recordId: id, oldValues: { status: 'POSTED' }, newValues: { status: 'CANCELLED', reason }, ip }, conn);
    return getById(id, conn);
  });
}

/* ---------- Final QC of raw material GRN lines (tested materials): stock is posted HERE, approved qty only ---------- */
async function qcList(q = {}) {
  const st = P.enumOf(q.status, ['PENDING', 'APPROVED', 'PARTIAL', 'REJECTED'], 'QC status', 'PENDING');
  const [rows] = await pool.query(
    `SELECT d.id, d.grn_id, g.grn_no, g.grn_date, p.po_number, vn.vendor_name, m.material_name, pd.unit, d.received_qty, d.accepted_qty,
            d.qc_approved_qty, d.raw_qc_status, d.lab_test_id, t.test_no, d.qc_remarks
       FROM grn_details d JOIN grn_master g ON g.id = d.grn_id JOIN purchase_order_master p ON p.id = g.po_id
       JOIN vendors vn ON vn.id = g.vendor_id JOIN purchase_order_details pd ON pd.id = d.po_detail_id
       LEFT JOIN materials m ON m.id = d.material_id LEFT JOIN lab_tests t ON t.id = d.lab_test_id
      WHERE g.status = 'POSTED' AND d.raw_qc_status = ? ORDER BY d.id DESC LIMIT 200`, [st]);
  return { items: rows.map((r) => ({ ...r, grn_date: String(r.grn_date).slice(0, 10), received_qty: Number(r.received_qty), accepted_qty: Number(r.accepted_qty),
    qc_approved_qty: r.qc_approved_qty == null ? null : Number(r.qc_approved_qty) })) };
}

async function qcDecide(lineIdRaw, body, userId, ip, approve) {
  const lineId = v.toId(lineIdRaw, 'GRN item');
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  if (!approve && !remarks) throw new AppError('Give the reason for rejecting');
  return withTransaction(async (conn) => {
    const [[l]] = await conn.query(
      `SELECT d.*, g.grn_no, g.status AS grn_status, g.po_id, g.vendor_id, g.invoice_no, g.challan_no
         FROM grn_details d JOIN grn_master g ON g.id = d.grn_id WHERE d.id = ? FOR UPDATE`, [lineId]);
    if (!l) throw new AppError('GRN item not found', 404);
    if (l.grn_status !== 'POSTED') throw new AppError(`GRN ${l.grn_no} is cancelled`);
    if (l.raw_qc_status !== 'PENDING' || l.stock_txn_id) throw new AppError('This item is not waiting for QC approval', 409); // also stops a second stock posting
    const [[po]] = await conn.query('SELECT id, po_number, status, indent_id FROM purchase_order_master WHERE id = ? FOR UPDATE', [l.po_id]);
    if (po.status === 'CLOSED') throw new AppError(`PO ${po.po_number} is closed`);
    const before = Number(l.accepted_qty);
    const qty = approve ? P.r3(body.approved_qty === undefined || body.approved_qty === '' ? before : v.num(body.approved_qty, 'Approved quantity', { max: 99999999 })) : 0;
    if (approve && !(qty > 0)) throw new AppError('Approved quantity must be more than zero. Use Reject to refuse the goods');
    if (qty > before + P.EPS) throw new AppError(`Approved quantity cannot be more than the GRN accepted quantity (${before})`);

    // Gate: stock is posted only after a purchase sample's moisture test is PASS and approved by the lab
    if (approve) {
      const [[mt]] = await conn.query(
        `SELECT t.id, t.result, t.approved_at, t.qc_approved_qty FROM lab_tests t JOIN lab_samples s ON s.id = t.sample_id
          WHERE s.grn_detail_id = ? AND s.stage = 'PURCHASE' AND t.test_type = 'MOISTURE' AND t.is_current = 1
          ORDER BY t.id DESC LIMIT 1`, [lineId]);
      if (!mt) throw new AppError('Collect a sample and complete the moisture test before QC approval', 409);
      if (mt.result !== 'PASS' || !mt.approved_at || !(Number(mt.qc_approved_qty) > 0)) {
        throw new AppError('The moisture test must be PASS and approved by the lab before QC approval', 409);
      }
      await conn.query('UPDATE grn_details SET lab_test_id = ? WHERE id = ?', [mt.id, lineId]);
      l.lab_test_id = mt.id;
    }

    const alerts = [];
    let txnId = null;
    let stockQty = 0;
    // sample that was taken while the goods were not in stock yet: it is taken off here, so stock never goes negative
    const [[net]] = await conn.query(
      "SELECT COALESCE(SUM(qty_kg), 0) AS k FROM lab_sample_consumption WHERE grn_detail_id = ? AND status = 'NETTED'", [lineId]);

    if (qty > 0) {
      const [[m]] = await conn.query('SELECT id, material_name, unit FROM materials WHERE id = ? FOR UPDATE', [l.material_id]);
      const [[pd]] = await conn.query('SELECT unit, ordered_qty, line_total, gst_amount FROM purchase_order_details WHERE id = ?', [l.po_detail_id]);
      const [[vn]] = await conn.query('SELECT vendor_name FROM vendors WHERE id = ?', [l.vendor_id]);
      const unit = String(m.unit || '').trim();
      if (!unit) {
        if (!pd.unit) throw new AppError(`${m.material_name} has no unit. Set its unit in Material Master first`);
        await conn.query('UPDATE materials SET unit = ? WHERE id = ?', [pd.unit, m.id]);
      } else if (pd.unit && unit.toUpperCase() !== String(pd.unit).toUpperCase()) {
        throw new AppError(`${m.material_name} is stocked in ${unit} but the PO is in ${pd.unit}`);
      }
      const ordered = Number(pd.ordered_qty);
      const taxableUnit = ordered > 0 ? (Number(pd.line_total) - Number(pd.gst_amount || 0)) / ordered : 0;
      const f = { KG: 1, GRAM: 1000 }[String(m.unit || pd.unit).toUpperCase()] || 1;
      const sampleStock = Math.round(Number(net.k) * f * 1e6) / 1e6;
      stockQty = Math.max(Math.round((qty - sampleStock) * 1e6) / 1e6, 0);

      if (stockQty > 0) {
        const res = await stock.postTxn(conn, {
          material_id: m.id, direction: 'IN', txn_type: 'INWARD', qty: stockQty, txn_date: v.date(null),
          vendor_id: l.vendor_id, agency_supplier: vn.vendor_name,
          purpose: `GRN ${l.grn_no} QC approved (PO ${po.po_number}) net of lab sample ${net.k} kg`,
          reference_type: 'PO', reference_no: l.invoice_no || l.challan_no,
          po_id: l.po_id, indent_id: po.indent_id, grn_no: l.grn_no, entered_by: userId, remarks,
          unit_cost: Math.max(taxableUnit, 0), skip_lot_sync: true,
        });
        txnId = res.txn_id;
        if (res.low_stock_alert) alerts.push(res.low_stock_alert);
      }
    }
    // what QC did not approve counts as rejected (goes back to the vendor), so PO pending stays correct
    const status = qty <= 0 ? 'REJECTED' : qty >= before - P.EPS ? 'APPROVED' : 'PARTIAL';
    await conn.query(
      `UPDATE grn_details SET accepted_qty = ?, rejected_qty = ?, line_value = ?, stock_txn_id = ?, raw_qc_status = ?,
              qc_approved_qty = ?, qc_by = ?, qc_at = NOW(), qc_remarks = ? WHERE id = ?`,
      [qty, P.r3(Number(l.received_qty) - qty), P.r2(qty * Number(l.unit_cost)), txnId, status, qty, userId, remarks, lineId]);
    if (txnId) {
      await lots.createGrnLot(conn, {
        material_id: l.material_id, grn_detail_id: lineId, lot_no: `${l.grn_no}-${lineId}`,
        qty: stockQty, lab_test_id: l.lab_test_id, po_approved: 1,
      });
    }
    await conn.query('UPDATE grn_master SET grn_value = (SELECT COALESCE(SUM(line_value), 0) FROM grn_details WHERE grn_id = ?) WHERE id = ?', [l.grn_id, l.grn_id]);
    await orders.refreshReceipt(conn, l.po_id);
    await audit({ userId, action: approve ? 'APPROVE' : 'REJECT', table: 'grn_details', recordId: lineId,
      oldValues: { raw_qc_status: 'PENDING', accepted_qty: before }, newValues: { raw_qc_status: status, approved_qty: qty, stock_txn_id: txnId, remarks }, ip }, conn);
    const grn = await getById(l.grn_id, conn);
    return { ...grn, low_stock_alerts: alerts };
  });
}

module.exports = { list, getById, create, cancel, report, qcList, qcDecide };