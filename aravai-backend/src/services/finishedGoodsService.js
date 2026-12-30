// Finished goods stock (packets per pack size). Packing adds to it (packingService); an Invoice takes it out (oldest batch first).
// Opening stock (packets already in the godown before this system) can be entered by hand with its cost per packet.
const { pool, withTransaction } = require('../config/db');
const { audit } = require('../utils/audit');
const AppError = require('../utils/AppError');
const { codeSql } = require('../utils/batchCode');
const v = require('../utils/validate');
const S = require('../utils/salesCommon');
const cost = require('./costService');
// stock rows that may be sold: opening stock (no batch) or a batch whose finished-product QC is approved
const QC_FG = `(fg.batch_id IS NULL OR EXISTS (SELECT 1 FROM batch_master qb WHERE qb.id = fg.batch_id
                 AND qb.fp_qc_status IN ('APPROVED','PARTIAL','LEGACY_APPROVED')))`;
// packets that went to stalls and have not come back, per stock row. They left stock (stock_outward) but they are not invoice sales.
const STALL_NET = `(SELECT t.fg_stock_id, SUM(CASE WHEN t.stall_txn_type = 'STALL_ISSUE' THEN t.quantity ELSE -t.quantity END) AS net
                      FROM finished_goods_transactions t WHERE t.stall_txn_type IN ('STALL_ISSUE','STALL_RETURN') GROUP BY t.fg_stock_id)`;

// packets of one stock row that can be sold: available minus what is still loose (packed - bundled - gone to stalls).
// Stalls take the loose packets first, so those are no longer waiting to be bundled.
// Opening stock has no batch, so all of it can be sold.
const SELLABLE = `(CASE WHEN fg.batch_id IS NULL THEN fg.available_qty
  ELSE GREATEST(CAST(fg.available_qty AS SIGNED) - GREATEST(
    COALESCE((SELECT SUM(pd.accepted_bag_count) FROM packing_details pd
               WHERE pd.batch_id = fg.batch_id AND pd.packing_rate_id = fg.packing_rate_id AND pd.status <> 'CANCELLED'), 0)
    - COALESCE((SELECT SUM(bn.total_pcs) FROM bundling_details bn
                 WHERE bn.batch_id = fg.batch_id AND bn.packing_rate_id = fg.packing_rate_id AND bn.status <> 'CANCELLED'), 0)
    - COALESCE((SELECT SUM(CASE WHEN st.stall_txn_type = 'STALL_ISSUE' THEN st.quantity ELSE -st.quantity END)
                  FROM finished_goods_transactions st
                 WHERE st.fg_stock_id = fg.id AND st.stall_txn_type IN ('STALL_ISSUE','STALL_RETURN')), 0)
  , 0), 0) END)`;

                      // packets available per pack size: Map(packing_rate_id -> qty)
async function availableByRate(db, rateIds) {
  const out = new Map();
  const ids = [...new Set(rateIds.filter(Boolean))];
  if (!ids.length) return out;
  const [rows] = await db.query(
    `SELECT fg.packing_rate_id, SUM(${SELLABLE}) AS q FROM finished_goods_stock fg
          WHERE fg.packing_rate_id IN (?) AND ${QC_FG} GROUP BY fg.packing_rate_id`, [ids]);
  rows.forEach((r) => out.set(r.packing_rate_id, Number(r.q)));
  return out;
}

// every packet in the godown per pack size, bundled or still to be bundled: Map(packing_rate_id -> qty). Decides if something has to be MADE;
// availableByRate (bundled only) decides what can be INVOICED now.
async function godownByRate(db, rateIds) {
  const out = new Map();
  const ids = [...new Set(rateIds.filter(Boolean))];
  if (!ids.length) return out;
  const [rows] = await db.query(`SELECT fg.packing_rate_id, SUM(fg.available_qty) AS q FROM finished_goods_stock fg WHERE fg.packing_rate_id IN (?) AND ${QC_FG} GROUP BY fg.packing_rate_id`, [ids]);
  rows.forEach((r) => out.set(r.packing_rate_id, Number(r.q)));
  return out;
}

// pending quantity of accepted orders per pack size (what customers are still waiting for): Map(rate -> qty)
async function demandByRate(db, rateIds, excludeOrderId = 0) {
  const out = new Map();
  const ids = [...new Set(rateIds.filter(Boolean))];
  if (!ids.length) return out;
  const [rows] = await db.query(
    `SELECT d.packing_rate_id, SUM(GREATEST(d.quantity + d.free_qty - COALESCE(x.q, 0), 0)) AS pending
       FROM sales_order_details d JOIN sales_orders o ON o.id = d.order_id
       LEFT JOIN (SELECT id2.order_detail_id, SUM(id2.quantity + id2.free_qty) AS q FROM sales_invoice_details id2
                    JOIN sales_invoices i ON i.id = id2.invoice_id AND i.status = 'POSTED' GROUP BY id2.order_detail_id) x ON x.order_detail_id = d.id
      WHERE d.packing_rate_id IN (?) AND o.status IN (?) AND o.id <> ? GROUP BY d.packing_rate_id`, [ids, S.ORDER_OPEN, excludeOrderId]);
  rows.forEach((r) => out.set(r.packing_rate_id, Number(r.pending)));
  return out;
}

/* ---------- remaining masala (kg) with its canteen sales ---------- */
async function looseStock(search) {
  const args = [];
  let w = '';
  if (search) { w = 'WHERE (p.product_name LIKE ? OR b.batch_no LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [rows] = await pool.query(
    `SELECT lm.id, lm.batch_id, b.batch_no, lm.product_id, p.product_name, lm.quantity_kg,
            DATE_FORMAT(lm.created_at, '%Y-%m-%d') AS received_on,
            COALESCE(s.sold_kg, 0) AS sold_kg, COALESCE(s.amount, 0) AS sold_amount, COALESCE(s.pending, 0) AS pending_amount
       FROM loose_masala lm
       JOIN batch_master b ON b.id = lm.batch_id
       JOIN product_master p ON p.id = lm.product_id
       LEFT JOIN (SELECT loose_masala_id, SUM(quantity_kg) AS sold_kg, SUM(amount) AS amount,
                         SUM(CASE WHEN payment_status = 'PENDING' THEN amount ELSE 0 END) AS pending
                    FROM loose_masala_sales GROUP BY loose_masala_id) s ON s.loose_masala_id = lm.id
       ${w} ORDER BY lm.id DESC`, args);
  let sales = [];
  if (rows.length) {
    [sales] = await pool.query(
      `SELECT id, loose_masala_id, DATE_FORMAT(sale_date, '%Y-%m-%d') AS sale_date, quantity_kg, rate_per_kg, amount, payment_status,
              DATE_FORMAT(paid_on, '%Y-%m-%d') AS paid_on, remarks, given_to, given_contact
         FROM loose_masala_sales WHERE loose_masala_id IN (?) ORDER BY id DESC`, [rows.map((r) => r.id)]);
  }
  const items = rows.map((r) => {
    const qty = Number(r.quantity_kg);
    const sold = Number(r.sold_kg);
    return {
      id: r.id, batch_id: r.batch_id, batch_no: r.batch_no, product_id: r.product_id, product_name: r.product_name, received_on: r.received_on,
      quantity_kg: qty, sold_kg: sold, balance_kg: Math.max(S.r3(qty - sold), 0),
      sold_amount: Number(r.sold_amount), pending_amount: Number(r.pending_amount),
      sales: sales.filter((x) => x.loose_masala_id === r.id).map((x) => ({
        ...x, quantity_kg: Number(x.quantity_kg), rate_per_kg: Number(x.rate_per_kg), amount: Number(x.amount),
      })),
    };
  });
  return {
    items,
    totals: {
      balance_kg: S.r3(items.reduce((a, i) => a + i.balance_kg, 0)),
      sold_amount: S.r2(items.reduce((a, i) => a + i.sold_amount, 0)),
      pending_amount: S.r2(items.reduce((a, i) => a + i.pending_amount, 0)),
    },
  };
}

/* ---------- bundled stock per pack size (bags made from packed packets) ---------- */
async function bundledStock(search) {
  const args = [];
  let w = 'WHERE r.is_active = 1';
  if (search) { w += ' AND (p.product_name LIKE ? OR r.sku_code LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [rows] = await pool.query(
    `SELECT r.id AS packing_rate_id, r.sku_code, r.packing_size_label, r.weight_grams, r.pcs_per_bundle, r.bag_kg,
            p.id AS product_id, p.product_name,
            COALESCE(pk.packed, 0) AS packed_pcs,
            COALESCE(bd.bags, 0) AS bags, COALESCE(bd.pcs, 0) AS bundled_pcs, bd.last_date,
            COALESCE(bw.kg, 0) AS bundled_kg
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
       LEFT JOIN (SELECT packing_rate_id, SUM(accepted_bag_count) AS packed
                    FROM packing_details WHERE status <> 'CANCELLED' GROUP BY packing_rate_id) pk ON pk.packing_rate_id = r.id
       LEFT JOIN (SELECT packing_rate_id, SUM(bundle_count) AS bags, SUM(total_pcs) AS pcs, DATE_FORMAT(MAX(bundle_date), '%Y-%m-%d') AS last_date
                    FROM bundling_details WHERE status <> 'CANCELLED' GROUP BY packing_rate_id) bd ON bd.packing_rate_id = r.id
       LEFT JOIN (SELECT d.packing_rate_id, SUM(w.weight_kg) AS kg
                    FROM bundling_bag_weights w JOIN bundling_details d ON d.id = w.bundling_id
                   WHERE d.status <> 'CANCELLED' GROUP BY d.packing_rate_id) bw ON bw.packing_rate_id = r.id
       ${w} AND (pk.packed IS NOT NULL OR bd.bags IS NOT NULL)
      ORDER BY p.product_name, r.weight_grams`, args);
        let ents = [];
// replace the whole `if (rows.length) { [ents] = ... }` block with:
if (rows.length) {
  [ents] = await pool.query(
    `SELECT d.id, d.packing_rate_id, d.batch_id, ${codeSql('d.batch_id', 'd.packing_rate_id')} AS batch_no, DATE_FORMAT(d.bundle_date, '%Y-%m-%d') AS bundle_date, d.bundle_count, d.pcs_per_bundle, d.total_pcs,
            d.expected_weight_kg, d.difference_kg, d.fill_status, u.full_name AS operator_name,
            (SELECT GROUP_CONCAT(w.weight_kg ORDER BY w.bag_no SEPARATOR ', ') FROM bundling_bag_weights w WHERE w.bundling_id = d.id) AS bag_weights
       FROM bundling_details d JOIN batch_master b ON b.id = d.batch_id LEFT JOIN users u ON u.id = d.operator_id
      WHERE d.status <> 'CANCELLED' AND d.packing_rate_id IN (?) ORDER BY d.id DESC`, [rows.map((r) => r.packing_rate_id)]);
}


  let batchRows = [];
  if (rows.length) {
    [batchRows] = await pool.query(
      `SELECT pk.packing_rate_id, pk.batch_id, ${codeSql('pk.batch_id', 'pk.packing_rate_id')} AS batch_no, pk.packed,
              COALESCE(bd.bags, 0) AS bags, COALESCE(bd.pcs, 0) AS bundled,
              COALESCE((SELECT SUM(CASE WHEN t.stall_txn_type = 'STALL_ISSUE' THEN t.quantity ELSE -t.quantity END)
                          FROM finished_goods_transactions t JOIN finished_goods_stock f ON f.id = t.fg_stock_id
                         WHERE f.batch_id = pk.batch_id AND f.packing_rate_id = pk.packing_rate_id
                           AND t.stall_txn_type IN ('STALL_ISSUE','STALL_RETURN')), 0) AS stall
         FROM (SELECT packing_rate_id, batch_id, SUM(accepted_bag_count) AS packed
                 FROM packing_details
                WHERE status <> 'CANCELLED' AND packing_rate_id IN (?)
                GROUP BY packing_rate_id, batch_id) pk
         JOIN batch_master b ON b.id = pk.batch_id AND b.status <> 'CANCELLED'
         LEFT JOIN (SELECT packing_rate_id, batch_id, SUM(bundle_count) AS bags, SUM(total_pcs) AS pcs
                      FROM bundling_details WHERE status <> 'CANCELLED'
                     GROUP BY packing_rate_id, batch_id) bd
                ON bd.packing_rate_id = pk.packing_rate_id AND bd.batch_id = pk.batch_id
        ORDER BY pk.batch_id DESC`, [rows.map((r) => r.packing_rate_id)]);
  }
  let soldRows = [];
  if (rows.length) {
    [soldRows] = await pool.query(
      `SELECT fg.packing_rate_id, fg.batch_id, i.id AS invoice_id, i.invoice_no,
              DATE_FORMAT(i.invoice_date, '%Y-%m-%d') AS invoice_date,
              o.order_no, c.customer_name, SUM(t.quantity) AS qty
         FROM finished_goods_transactions t
         JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
         JOIN sales_invoices i ON i.id = t.invoice_id AND i.status = 'POSTED'
         LEFT JOIN sales_orders o ON o.id = i.order_id
         LEFT JOIN customers c ON c.id = o.customer_id
        WHERE t.txn_type = 'OUTWARD' AND t.credit_note_id IS NULL
          AND fg.batch_id IS NOT NULL AND fg.packing_rate_id IN (?)
        GROUP BY fg.packing_rate_id, fg.batch_id, i.id, i.invoice_no, i.invoice_date, o.order_no, c.customer_name
        ORDER BY i.id DESC`, [rows.map((r) => r.packing_rate_id)]);
  }
  const items = rows.map((r) => {
    const packed = Number(r.packed_pcs);
    const bundled = Number(r.bundled_pcs);
    const per = r.pcs_per_bundle == null ? null : Number(r.pcs_per_bundle);
    const mine = batchRows.filter((x) => x.packing_rate_id === r.packing_rate_id);
    const stallPcs = mine.reduce((a, x) => a + Number(x.stall), 0);
    const left = mine.reduce((a, x) => a + Math.max(Number(x.packed) - Number(x.bundled) - Number(x.stall), 0), 0);
    const maxBundles = per ? Math.floor(left / per) : 0;
    return {
      packing_rate_id: r.packing_rate_id, sku_code: r.sku_code, packing_size_label: r.packing_size_label, product_id: r.product_id, product_name: r.product_name,
      weight_grams: Number(r.weight_grams), pcs_per_bundle: per, bag_kg: r.bag_kg == null ? null : Number(r.bag_kg),
      packed_pcs: packed, bags: Number(r.bags), bundled_pcs: bundled, stall_pcs: stallPcs, left_pcs: left, max_bundles: maxBundles,
      bundled_kg: S.r3(Number(r.bundled_kg)), last_date: r.last_date || null,

      batches: batchRows.filter((x) => x.packing_rate_id === r.packing_rate_id).map((x) => {
        const bPacked = Number(x.packed);
        const bDone = Number(x.bundled);
        const bStall = Number(x.stall);
        const bLeft = Math.max(bPacked - bDone - bStall, 0);
        const sales = soldRows
          .filter((z) => z.packing_rate_id === r.packing_rate_id && z.batch_id === x.batch_id)
          .map((z) => ({ ...z, qty: Number(z.qty) }));
        return {
          sales,
          sold_pcs: sales.reduce((a, z) => a + z.qty, 0),
          batch_id: x.batch_id, batch_no: x.batch_no, packed_pcs: bPacked, bundled_pcs: bDone, stall_pcs: bStall, left_pcs: bLeft, bags: Number(x.bags),
          status: bLeft === 0 ? 'BUNDLED' : Number(x.bags) === 0 ? 'READY' : 'BUNDLING',
        };
            }),
      entries: ents.filter((e) => e.packing_rate_id === r.packing_rate_id)
        .map((e) => ({ ...e, bundle_count: Number(e.bundle_count), pcs_per_bundle: Number(e.pcs_per_bundle), total_pcs: Number(e.total_pcs),
          expected_weight_kg: Number(e.expected_weight_kg), difference_kg: Number(e.difference_kg) })),
      status: left === 0 ? 'BUNDLED' : Number(r.bags) === 0 ? 'READY' : 'BUNDLING',
    };
  });
  return {
    items,
    totals: {
      bags: items.reduce((a, i) => a + i.bags, 0),
      bundled_pcs: items.reduce((a, i) => a + i.bundled_pcs, 0),
      left_pcs: items.reduce((a, i) => a + i.left_pcs, 0),
      bundled_kg: S.r3(items.reduce((a, i) => a + i.bundled_kg, 0)),
    },
  };
}

/* ---------- stock screen ---------- */
async function list(q = {}) {
  const search = v.clean(q.search);
  const args = [];
  let w = 'WHERE r.is_active = 1';
  if (search) { w += ' AND (p.product_name LIKE ? OR r.sku_code LIKE ?)'; args.push(`%${search}%`, `%${search}%`); }
  const [skus] = await pool.query(
    `SELECT r.id AS packing_rate_id, r.sku_code, r.packing_size_label, r.weight_grams, r.mrp, r.pcs_per_bundle, p.id AS product_id, p.product_name, p.product_code,
            (p.product_type = 'BOUGHT_OUT' OR r.id IN (SELECT packing_rate_id FROM jw_asa_material UNION SELECT packing_rate_id FROM jw_asa_receipt)) AS is_asafoetida,
            p.product_type = 'JOB_WORK' AS is_semiya,
            COALESCE(SUM(fg.available_qty), 0) AS available, COALESCE(SUM(fg.stock_inward), 0) AS produced,
            COALESCE(SUM(fg.stock_outward - COALESCE(sx.net, 0)), 0) AS sold, COALESCE(SUM(sx.net), 0) AS at_stalls
       FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id
            LEFT JOIN finished_goods_stock fg ON fg.packing_rate_id = r.id AND ${QC_FG}
            LEFT JOIN ${STALL_NET} sx ON sx.fg_stock_id = fg.id
       ${w} GROUP BY r.id ORDER BY p.product_name, r.weight_grams`, args);
  const [rows] = await pool.query(
    `SELECT ${cost.FG_COST_SELECT}, fg.available_qty, ${SELLABLE} AS sellable_qty, fg.stock_inward, fg.remarks, ${codeSql('fg.batch_id', 'fg.packing_rate_id')} AS batch_no, b.production_date, b.status AS batch_status,
            DATE_FORMAT(fg.updated_at, '%Y-%m-%d') AS updated_on,
            (SELECT COUNT(*) FROM finished_goods_transactions xt WHERE xt.fg_stock_id = fg.id AND NOT (xt.txn_type = 'ADJUSTMENT' AND xt.reference_no = 'OPENING')) AS used_txns,
            (SELECT CASE WHEN ft.txn_type = 'INWARD' THEN ft.reference_no END FROM finished_goods_transactions ft WHERE ft.fg_stock_id = fg.id ORDER BY ft.id LIMIT 1) AS received_ref
       FROM finished_goods_stock fg JOIN product_packing_rates pr ON pr.id = fg.packing_rate_id LEFT JOIN batch_master b ON b.id = fg.batch_id
       WHERE fg.available_qty > 0 AND ${QC_FG} ORDER BY (fg.batch_id IS NOT NULL), b.production_date, fg.id`);
  // packets the stalls have already sold: they left the godown at issue time and are not at the stall any more
  const [stallSoldRows] = await pool.query(
    `SELECT i.rate_id, SUM(i.sold_qty) AS q FROM stall_items i JOIN stalls st ON st.id = i.stall_id WHERE st.status <> 'CANCELLED' GROUP BY i.rate_id`);
  const stallSold = new Map(stallSoldRows.map((x) => [x.rate_id, Number(x.q)]));
  const unit = await cost.fgUnitCosts(pool, rows);
  const demand = await demandByRate(pool, skus.map((s) => s.packing_rate_id));
  const items = skus.map((s) => {
    const lots = rows.filter((r) => r.packing_rate_id === s.packing_rate_id).map((r) => ({
      fg_stock_id: r.id, batch_id: r.batch_id, batch_no: r.batch_no || r.received_ref || 'Opening stock', production_date: r.production_date ? String(r.production_date).slice(0, 10) : r.updated_on,
      available: Number(r.available_qty), unit_cost: unit.get(r.id) || 0, remarks: r.remarks,
      deletable: !r.batch_id && Number(r.used_txns) === 0 && Number(r.available_qty) === Number(r.stock_inward),
    }));
    const value = S.r2(lots.reduce((a, l) => a + l.available * l.unit_cost, 0));
    const available = Number(s.available);
    const need = demand.get(s.packing_rate_id) || 0;
    // bundled = ready to sell; loose = still waiting in Bundling (a stall can take both)
    const bundledPkts = rows.filter((r) => r.packing_rate_id === s.packing_rate_id).reduce((a, r) => a + Number(r.sellable_qty), 0);
    // the same packets seen as bags: full bags + packets over (null = bag size not set)
    const per = Number(s.pcs_per_bundle) || null;
    const asBags = S.splitBags(bundledPkts, per);
    return { ...s, pcs_per_bundle: per, full_bags: asBags.bags, odd_pkts: asBags.loose_pkts, sellable_kg: S.r3(bundledPkts * S.packKg(s.weight_grams)), bundled_available: bundledPkts, loose_pkts: Math.max(available - bundledPkts, 0), is_asafoetida: !!Number(s.is_asafoetida), is_semiya: !!Number(s.is_semiya), weight_grams: Number(s.weight_grams), mrp: Number(s.mrp), available, produced: Number(s.produced),
      sold: Number(s.sold) + (stallSold.get(s.packing_rate_id) || 0),                         // invoices + sold at stalls
      at_stalls: Math.max(Number(s.at_stalls) - (stallSold.get(s.packing_rate_id) || 0), 0),   // still with the stalls (issued - returned - sold)
      available_kg: S.r3(available * S.packKg(s.weight_grams)), stock_value: value, order_demand: need, shortage: Math.max(need - available, 0), lots };   // short = has to be made; packed packets only need bundling
  });
    const loose = await looseStock(search);
     const bundled = await bundledStock(search);
  return {
    items,
    totals: {
      packets: items.reduce((a, i) => a + i.available, 0), value: S.r2(items.reduce((a, i) => a + i.stock_value, 0)),
      short_skus: items.filter((i) => i.shortage > 0).length,
       loose_kg: loose.totals.balance_kg,

    },
    loose,
        bundled,
  };
}
// stock card of one remaining-masala batch: received, then every canteen handover, with running balance (kg)
async function looseLedger(idRaw) {
  const id = v.toId(idRaw, 'remaining masala');
  const [[lm]] = await pool.query(
    `SELECT lm.id, lm.quantity_kg, DATE_FORMAT(lm.created_at, '%Y-%m-%d') AS received_on, b.batch_no, p.product_name
       FROM loose_masala lm JOIN batch_master b ON b.id = lm.batch_id JOIN product_master p ON p.id = lm.product_id WHERE lm.id = ?`, [id]);
  if (!lm) throw new AppError('Remaining masala not found', 404);
  const [sales] = await pool.query(
    `SELECT s.id, DATE_FORMAT(s.sale_date, '%Y-%m-%d') AS txn_date, s.quantity_kg, s.rate_per_kg, s.amount, s.payment_status, s.remarks, s.given_to, s.given_contact, u.full_name AS entered_by_name
       FROM loose_masala_sales s LEFT JOIN users u ON u.id = s.created_by
      WHERE s.loose_masala_id = ? ORDER BY s.sale_date, s.id`, [id]);
  let bal = 0;
  const items = [{ key: 'in', type: 'IN', purpose: 'Received after packing', txn_date: lm.received_on, issue_qty: 0, received_qty: Number(lm.quantity_kg) }]
    .concat(sales.map((x) => ({
      key: `s${x.id}`, type: 'OUT', purpose: `Given to ${x.given_to || 'canteen'}`, txn_date: x.txn_date, issue_qty: Number(x.quantity_kg), received_qty: 0,
      rate_per_kg: Number(x.rate_per_kg), amount: Number(x.amount), payment_status: x.payment_status, remarks: x.remarks, given_to: x.given_to, given_contact: x.given_contact, entered_by_name: x.entered_by_name,
    })))
    .map((x, i) => { bal = S.r3(bal + x.received_qty - x.issue_qty); return { ...x, sl: i + 1, balance: bal }; });
  const received = S.r3(items.reduce((a, x) => a + x.received_qty, 0));
  const issued = S.r3(items.reduce((a, x) => a + x.issue_qty, 0));
  return { batch_no: lm.batch_no, product_name: lm.product_name, opening: 0, received, issued, closing: S.r3(received - issued), items };
}
/* ---------- give remaining masala to the canteen for an amount ---------- */
async function sellLoose(idRaw, body, userId, ip) {
  const id = v.toId(idRaw, 'remaining masala');
  const qty = v.num(body.quantity_kg, 'Quantity (kg)', { max: 1000000, decimals: 3 });
  if (!(qty > 0)) throw new AppError('Enter the kg given');
  const rate = v.num(body.rate_per_kg, 'Rate per kg', { max: 1000000, decimals: 2 });
  if (!(rate > 0)) throw new AppError('Enter the rate per kg');
  const date = v.date(body.sale_date, 'Date');
  const paid = body.payment_status === 'PAID';
  const remarks = v.optStr(body.remarks, 'Remarks', 255);
  const givenTo = v.optStr(body.given_to, 'Given to', 100);
  if (!givenTo) throw new AppError('Enter who the masala is given to');
  const givenContact = v.optStr(body.given_contact, 'Contact / details', 100);
  return withTransaction(async (conn) => {
    const [[lm]] = await conn.query(
      `SELECT lm.id, lm.quantity_kg, b.batch_no,
              COALESCE((SELECT SUM(x.quantity_kg) FROM loose_masala_sales x WHERE x.loose_masala_id = lm.id), 0) AS sold
         FROM loose_masala lm JOIN batch_master b ON b.id = lm.batch_id WHERE lm.id = ? FOR UPDATE`, [id]);
    if (!lm) throw new AppError('Remaining masala not found', 404);
    const balance = S.r3(Number(lm.quantity_kg) - Number(lm.sold));
    if (qty > balance + 0.0005) throw new AppError(`Only ${balance} kg is left of batch ${lm.batch_no}`);
    const amount = S.r2(qty * rate);
    const [r] = await conn.query(
      `INSERT INTO loose_masala_sales (loose_masala_id, sale_date, quantity_kg, rate_per_kg, amount, payment_status, paid_on, remarks, given_to, given_contact, created_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [id, date, qty, rate, amount, paid ? 'PAID' : 'PENDING', paid ? date : null, remarks, givenTo, givenContact, userId]);
    const result = { id: r.insertId, batch_no: lm.batch_no, quantity_kg: qty, rate_per_kg: rate, amount, payment_status: paid ? 'PAID' : 'PENDING', given_to: givenTo };
    await audit({ userId, action: 'CREATE', table: 'loose_masala_sales', recordId: r.insertId, newValues: result, ip }, conn);
    return result;
  });
}

// canteen paid a "pay later" sale
async function markLoosePaid(idRaw, userId, ip) {
  const id = v.toId(idRaw, 'sale');
  return withTransaction(async (conn) => {
    const [r] = await conn.query(
      "UPDATE loose_masala_sales SET payment_status = 'PAID', paid_on = CURDATE() WHERE id = ? AND payment_status = 'PENDING'", [id]);
    if (!r.affectedRows) throw new AppError('This sale is already paid or does not exist', 409);
    await audit({ userId, action: 'UPDATE', table: 'loose_masala_sales', recordId: id, newValues: { payment_status: 'PAID' }, ip }, conn);
    return { id, payment_status: 'PAID' };
  });
}


// what a stock movement was for (stock card "Purpose" column)
function purposeOf(t) {
  if (t.txn_type === 'ADJUSTMENT') return t.reference_no === 'OPENING' ? 'Opening stock' : 'Stock adjustment';
  if (t.packing_id) return 'Production (packing)';
  if (t.stall_txn_type === 'STALL_ISSUE') return 'Issued to stall';
  if (t.stall_txn_type === 'STALL_RETURN') return /^Stall cancelled/i.test(t.remarks || '') ? 'Stall cancelled' : 'Stall return';
  if (t.credit_note_id) {
    if (t.txn_type === 'INWARD') return 'Sales return';
    return /^Replacement/i.test(t.remarks || '') ? 'Replacement sent' : 'Return cancelled';
  }
  if (t.invoice_id) return t.txn_type === 'OUTWARD' ? 'Sales invoice' : 'Invoice cancelled';
  return t.txn_type === 'INWARD' ? 'Received' : 'Issued';
}

/**
 * Stock card of one pack size: every movement with a running balance (oldest first).
 *   #, date, purpose + reference, issue, received, balance.  ?from / ?to only hide rows: the balance always counts from the first movement.
 */
async function ledger(rateIdRaw, q = {}) {
  const rateId = v.toId(rateIdRaw, 'pack size');
  const page = Math.max(parseInt(q.page, 10) || 1, 1);
  const limit = Math.min(Math.max(parseInt(q.limit, 10) || 100, 1), 500);
  const offset = (page - 1) * limit;
  const from = v.clean(q.from) ? v.date(q.from, 'From', { allowFuture: true }) : null;
  const to = v.clean(q.to) ? v.date(q.to, 'To', { allowFuture: true }) : null;
  const [[sku]] = await pool.query(
    `SELECT r.id, r.sku_code, r.packing_size_label, r.weight_grams, p.product_name FROM product_packing_rates r JOIN product_master p ON p.id = r.product_id WHERE r.id = ?`, [rateId]);
  if (!sku) throw new AppError('Pack size not found', 404);
  const SIGNED = "CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END";
  const card = `
    SELECT t.id, t.txn_date, t.txn_type, t.quantity, CASE WHEN t.packing_id IS NULL OR fg.batch_id IS NULL THEN t.reference_no END AS reference_no, t.remarks, t.invoice_id, t.credit_note_id, t.packing_id, t.stall_id, t.stall_txn_type, t.stall_return_id,
           ${codeSql('fg.batch_id', 'fg.packing_rate_id')} AS batch_no, u.full_name AS entered_by_name,
           CASE WHEN t.txn_type = 'OUTWARD' THEN t.quantity WHEN t.quantity < 0 THEN -t.quantity ELSE 0 END AS issue_qty,
           CASE WHEN t.txn_type = 'OUTWARD' THEN 0 WHEN t.quantity > 0 THEN t.quantity ELSE 0 END AS received_qty,
           SUM(${SIGNED}) OVER (ORDER BY t.txn_date, t.id) AS balance,
           ROW_NUMBER() OVER (ORDER BY t.txn_date, t.id) AS sl
      FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      LEFT JOIN batch_master b ON b.id = fg.batch_id LEFT JOIN users u ON u.id = t.entered_by
     WHERE fg.packing_rate_id = ?`;
  const w = 'WHERE (? IS NULL OR x.txn_date >= ?) AND (? IS NULL OR x.txn_date <= ?)';
  const wArgs = [from, from, to, to];
  const [[cnt]] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(x.issue_qty), 0) AS issued, COALESCE(SUM(x.received_qty), 0) AS received FROM (${card}) x ${w}`, [rateId, ...wArgs]);
  const [rows] = await pool.query(`SELECT x.* FROM (${card}) x ${w} ORDER BY x.sl LIMIT ? OFFSET ?`, [rateId, ...wArgs, limit, offset]);
  const [[ob]] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END), 0) AS opening
       FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      WHERE fg.packing_rate_id = ? AND (? IS NOT NULL AND t.txn_date < ?)`, [rateId, from, from]);
  const [[cb]] = await pool.query(
    `SELECT COALESCE(SUM(CASE WHEN t.txn_type = 'OUTWARD' THEN -t.quantity ELSE t.quantity END), 0) AS closing
       FROM finished_goods_transactions t JOIN finished_goods_stock fg ON fg.id = t.fg_stock_id
      WHERE fg.packing_rate_id = ? AND (? IS NULL OR t.txn_date <= ?)`, [rateId, to, to]);
  const total = Number(cnt.total);
  return {
    sku: { ...sku, weight_grams: Number(sku.weight_grams) }, from, to,
    opening: Number(ob.opening), received: Number(cnt.received), issued: Number(cnt.issued), closing: Number(cb.closing),
    items: rows.map((r) => ({ ...r, txn_date: String(r.txn_date).slice(0, 10), sl: Number(r.sl), issue_qty: Number(r.issue_qty), received_qty: Number(r.received_qty),
      balance: Number(r.balance), purpose: purposeOf(r) })),
    page, limit, total, total_pages: Math.max(Math.ceil(total / limit), 1),
  };
}

/**
 * Take `qty` packets of one pack size out of stock, oldest first (opening stock, then batches by production date).
 * Inside the invoice transaction. Returns [{ fg_stock_id, batch_id, quantity, unit_cost }].
 */
async function pick(conn, { rateId, qty, label, txnDate, reference, invoiceId, userId, creditNoteId = null, remarks = 'Sales invoice', what = 'invoice' }) {
  const [rows] = await conn.query(
    `SELECT ${cost.FG_COST_SELECT}, fg.available_qty, ${SELLABLE} AS sellable_qty FROM finished_goods_stock fg
       JOIN product_packing_rates pr ON pr.id = fg.packing_rate_id LEFT JOIN batch_master b ON b.id = fg.batch_id
       WHERE fg.packing_rate_id = ? AND fg.available_qty > 0 AND ${QC_FG} ORDER BY (fg.batch_id IS NOT NULL), b.production_date, fg.id FOR UPDATE`, [rateId]);
  const have = rows.reduce((a, r) => a + Number(r.sellable_qty), 0);
  if (have < qty) throw new AppError(`Only ${have} bundled packets of ${label} are in QC-approved stock (${what} needs ${qty}). Bundle more packets or make the rest through a production request`);
  const unit = await cost.fgUnitCosts(conn, rows);
  const picks = [];
  let left = qty;
  for (const r of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(r.sellable_qty));
    if (take <= 0) continue;
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = stock_outward + ?, available_qty = available_qty - ?, closing_stock = closing_stock - ? WHERE id = ?',
      [take, take, take, r.id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'OUTWARD',?,?,?,?,?,?)`, [r.id, txnDate, take, reference, invoiceId, creditNoteId, userId, String(remarks).slice(0, 255)]);
    picks.push({ fg_stock_id: r.id, batch_id: r.batch_id, quantity: take, unit_cost: unit.get(r.id) || 0 });
    left -= take;
  }
  return picks;
}
// Sales return: resaleable packets go back to the lots they were sold from. rows = [{ fg_stock_id, quantity }]
async function restock(conn, rows, { txnDate, reference, invoiceId, creditNoteId, userId, remarks }) {
  for (const p of rows) {
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = GREATEST(stock_outward - ?, 0), available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, creditNoteId, userId, String(remarks || 'Sales return').slice(0, 255)]);
  }
}

// Credit note cancelled: the packets put back by the return leave those lots again (only if they are still there)
async function unRestock(conn, rows, { txnDate, reference, invoiceId, creditNoteId, userId, remarks }) {
  for (const p of rows) {
    const [[fg]] = await conn.query('SELECT available_qty FROM finished_goods_stock WHERE id = ? FOR UPDATE', [p.fg_stock_id]);
    if (!fg || Number(fg.available_qty) < p.quantity) {
      throw new AppError(`${p.label || 'Returned packets'}: only ${fg ? fg.available_qty : 0} of the ${p.quantity} returned packets are still in stock (${p.batch_no || 'lot'}). The return cannot be cancelled`, 409);
    }
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = stock_outward + ?, available_qty = available_qty - ?, closing_stock = closing_stock - ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, credit_note_id, entered_by, remarks)
       VALUES (?,?,'OUTWARD',?,?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, creditNoteId, userId, String(remarks || 'Return cancelled').slice(0, 255)]);
  }
}

// Invoice cancelled: the packets go back to the same stock rows.
async function giveBack(conn, picks, { txnDate, reference, invoiceId, userId, reason }) {
  for (const p of picks) {
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = GREATEST(stock_outward - ?, 0), available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, invoice_id, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, reference, invoiceId, userId, `Invoice cancelled: ${reason}`.slice(0, 255)]);
  }
}

/**
 * Stall issue: take `qty` packets of one pack size out of stock for a stall (inside the stall transaction).
 * Same rules as an invoice (QC-approved lots only, oldest first, rows locked) - optionally only from one batch (batchId).
 * Returns [{ fg_stock_id, batch_id, quantity, unit_cost }]. The ledger row is OUTWARD with stall_txn_type STALL_ISSUE and the stall number as reference.
 */
async function issueToStall(conn, { rateId, qty, batchId = null, stockLotId = null, label, txnDate, stallId, stallNo, userId, remarks = 'Issued to stall' }) {
  const args = [rateId];
  let batchCond = '';
  if (batchId) { batchCond = 'AND fg.batch_id = ?'; args.push(batchId); }
  if (stockLotId) { batchCond += ' AND fg.id = ?'; args.push(stockLotId); }   // the exact stock lot chosen on the form (two opening-stock lots have no batch to tell them apart)
  const [rows] = await conn.query(
    `SELECT ${cost.FG_COST_SELECT}, fg.available_qty FROM finished_goods_stock fg
       JOIN product_packing_rates pr ON pr.id = fg.packing_rate_id LEFT JOIN batch_master b ON b.id = fg.batch_id
       WHERE fg.packing_rate_id = ? ${batchCond} AND fg.available_qty > 0 AND ${QC_FG} ORDER BY (fg.batch_id IS NOT NULL), b.production_date, fg.id FOR UPDATE`, args);
  const have = rows.reduce((a, r) => a + Number(r.available_qty), 0);
  if (have < qty) {
    throw new AppError(`Only ${have} packets of ${label}${batchId ? ' in the chosen batch' : ''} are in QC-approved finished goods stock (stall needs ${qty}). Batches that are pending, on hold or rejected in QC cannot be issued`);
  }
  const unit = await cost.fgUnitCosts(conn, rows);
  const picks = [];
  let left = qty;
  for (const r of rows) {
    if (left <= 0) break;
    const take = Math.min(left, Number(r.available_qty));
    const [up] = await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = stock_outward + ?, available_qty = available_qty - ?, closing_stock = closing_stock - ? WHERE id = ? AND available_qty >= ?',
      [take, take, take, r.id, take]);
    if (!up.affectedRows) throw new AppError(`Stock of ${label} changed while issuing. Please try again`, 409);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, stall_id, stall_txn_type, entered_by, remarks)
       VALUES (?,?,'OUTWARD',?,?,?,'STALL_ISSUE',?,?)`, [r.id, txnDate, take, stallNo, stallId, userId, String(remarks).slice(0, 255)]);
    picks.push({ fg_stock_id: r.id, batch_id: r.batch_id, quantity: take, unit_cost: unit.get(r.id) || 0 });
    left -= take;
  }
  return picks;
}

// Stall return (or a cancelled stall): packets go back to the exact lots they were issued from. rows = [{ fg_stock_id, quantity }]
async function returnFromStall(conn, rows, { txnDate, stallId, stallNo, returnId = null, userId, remarks }) {
  for (const p of rows) {
    const [[fg]] = await conn.query('SELECT id FROM finished_goods_stock WHERE id = ? FOR UPDATE', [p.fg_stock_id]);
    if (!fg) throw new AppError('The stock lot these packets were issued from no longer exists', 409);
    await conn.query(
      'UPDATE finished_goods_stock SET stock_outward = GREATEST(stock_outward - ?, 0), available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
      [p.quantity, p.quantity, p.quantity, p.fg_stock_id]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, stall_id, stall_txn_type, stall_return_id, entered_by, remarks)
       VALUES (?,?,'INWARD',?,?,?,'STALL_RETURN',?,?,?)`, [p.fg_stock_id, txnDate, p.quantity, stallNo, stallId, returnId, userId, String(remarks || 'Stall return').slice(0, 255)]);
  }
}

// Delete an opening-stock lot that was never used (no invoice, stall issue, return or adjustment on it). Packing lots cannot be deleted.
async function deleteOpening(idRaw, userId, ip) {
  const id = v.toId(idRaw, 'opening stock');
  return withTransaction(async (conn) => {
    const [[fg]] = await conn.query('SELECT id, batch_id, packing_rate_id, stock_inward, available_qty FROM finished_goods_stock WHERE id = ? FOR UPDATE', [id]);
    if (!fg) throw new AppError('Opening stock not found', 404);
    if (fg.batch_id) throw new AppError('Stock made through packing cannot be deleted here', 409);
    const [[u]] = await conn.query(
      "SELECT COUNT(*) AS n FROM finished_goods_transactions WHERE fg_stock_id = ? AND NOT (txn_type = 'ADJUSTMENT' AND reference_no = 'OPENING')", [id]);
    if (Number(u.n) > 0 || Number(fg.available_qty) !== Number(fg.stock_inward)) {
      throw new AppError('This opening stock was already sold or sent to a stall, so it cannot be deleted', 409);
    }
    await conn.query('DELETE FROM finished_goods_transactions WHERE fg_stock_id = ?', [id]);
    await conn.query('DELETE FROM finished_goods_stock WHERE id = ?', [id]);
    const result = { fg_stock_id: id, packing_rate_id: fg.packing_rate_id, quantity: Number(fg.stock_inward) };
    await audit({ userId, action: 'DELETE', table: 'finished_goods_stock', recordId: id, oldValues: result, ip }, conn);
    return result;
  });
}

/**
 * Packing -> Finished Goods. Every packing entry (not cancelled) whose accepted packets are not in finished goods yet is posted now,
 * the same way packing does it at save time. Safe to call any number of times: an entry that already has a stock movement is skipped.
 */
async function syncPacking(userId) {
  return withTransaction(async (conn) => {
    const [[lk]] = await conn.query("SELECT GET_LOCK('fg_sync_packing', 10) AS ok");
    if (!Number(lk.ok)) return { entries: 0, packets: 0 };
    try {
      const [rows] = await conn.query(
        `SELECT pd.id, pd.batch_id, pd.product_id, pd.packing_rate_id, pd.accepted_bag_count, DATE_FORMAT(pd.packing_date, '%Y-%m-%d') AS packing_date, b.batch_no
           FROM packing_details pd JOIN batch_master b ON b.id = pd.batch_id
          WHERE pd.status <> 'CANCELLED' AND pd.accepted_bag_count > 0
            AND NOT EXISTS (SELECT 1 FROM finished_goods_transactions t WHERE t.packing_id = pd.id)
          ORDER BY pd.id`);
      let packets = 0;
      for (const r of rows) {
        const qty = Number(r.accepted_bag_count);
        const [[fg]] = await conn.query('SELECT id FROM finished_goods_stock WHERE batch_id = ? AND packing_rate_id = ? FOR UPDATE', [r.batch_id, r.packing_rate_id]);
        let fgId;
        if (fg) {
          fgId = fg.id;
          await conn.query(
            'UPDATE finished_goods_stock SET produced_qty = produced_qty + ?, stock_inward = stock_inward + ?, available_qty = available_qty + ?, closing_stock = closing_stock + ? WHERE id = ?',
            [qty, qty, qty, qty, fgId]);
        } else {
          const [ins] = await conn.query(
            `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock)
             VALUES (?,?,?,?,?,?,?)`, [r.product_id, r.packing_rate_id, r.batch_id, qty, qty, qty, qty]);
          fgId = ins.insertId;
        }
        await conn.query(
          `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, packing_id, entered_by, remarks)
           VALUES (?,?,'INWARD',?,?,?,?,'From packing')`, [fgId, r.packing_date, qty, r.batch_no, r.id, userId]);
        packets += qty;
      }
      return { entries: rows.length, packets };
    } finally {
      await conn.query("SELECT RELEASE_LOCK('fg_sync_packing')");
    }
  });
}

/* ---------- opening stock (packets made before this system was used) ---------- */
async function addOpening(body, userId, ip) {
  const rateId = v.toId(body.packing_rate_id, 'pack size');
  const qty = v.intRange(body.quantity, 'Packets', 1, 100000000);
  if (qty === undefined) throw new AppError('Enter the number of packets');
  const unitCost = v.num(body.unit_cost, 'Cost per packet', { max: 1000000, decimals: 4 });
  const date = v.date(body.txn_date, 'Date');
  const remarks = v.optStr(body.remarks, 'Remarks', 255) || 'Opening stock';
  return withTransaction(async (conn) => {
    const [[rate]] = await conn.query('SELECT id, product_id, sku_code, is_active FROM product_packing_rates WHERE id = ?', [rateId]);
    if (!rate) throw new AppError('Pack size not found', 404);
    if (!rate.is_active) throw new AppError(`${rate.sku_code} is inactive`);
    const [r] = await conn.query(
      `INSERT INTO finished_goods_stock (product_id, packing_rate_id, batch_id, produced_qty, stock_inward, available_qty, closing_stock, unit_cost, remarks)
       VALUES (?,?,NULL,0,?,?,?,?,?)`, [rate.product_id, rateId, qty, qty, qty, unitCost, remarks]);
    await conn.query(
      `INSERT INTO finished_goods_transactions (fg_stock_id, txn_date, txn_type, quantity, reference_no, entered_by, remarks)
       VALUES (?,?,'ADJUSTMENT',?,'OPENING',?,?)`, [r.insertId, date, qty, userId, remarks]);
    await audit({ userId, action: 'CREATE', table: 'finished_goods_stock', recordId: r.insertId, newValues: { packing_rate_id: rateId, qty, unit_cost: unitCost, remarks }, ip }, conn);
    return { fg_stock_id: r.insertId, sku_code: rate.sku_code, quantity: qty };
  });
}

module.exports = { list, ledger, availableByRate, godownByRate, demandByRate, pick, giveBack, restock, unRestock, issueToStall, returnFromStall, addOpening, deleteOpening, syncPacking, sellLoose, markLoosePaid, looseLedger };
