// Runs the REAL services/stockService.js postTxn against an in-memory fake connection (no database needed).
const Module = require('module');
const path = require('path');
const SRC = '/home/claude/work/src';
const assert = require('assert');

const mat = { id: 1, material_code: 'M1', material_name: 'Chilli', unit: 'KG', current_stock: 0, avg_cost: 0, purchase_rate: 0, minimum_stock: 0, is_active: 1 };
const txns = [];
const fake = {
  async query(sql, p = []) {
    sql = sql.replace(/\s+/g, ' ');
    if (/FROM materials WHERE id = \? FOR UPDATE/.test(sql)) return [[{ ...mat }]];
    if (/SELECT SUM\(despatch_qty \* unit_cost\)/.test(sql)) {
      const r = txns.filter((t) => t.batch_id === p[0] && t.material_id === p[1] && t.txn_type === 'ISSUE' && t.unit_cost != null);
      const q = r.reduce((a, t) => a + t.despatch_qty, 0);
      return [[{ c: q ? r.reduce((a, t) => a + t.despatch_qty * t.unit_cost, 0) / q : null }]];
    }
    if (/SELECT 1 FROM material_stock_transactions WHERE material_id = \? AND txn_type = 'INWARD'/.test(sql)) {
      return [txns.filter((t) => t.txn_type === 'INWARD' && t.unit_cost != null && t.txn_date > p[1])];
    }
    if (/^UPDATE materials SET current_stock/.test(sql)) {
      mat.current_stock = p[0]; mat.avg_cost = p[1]; if (p[2] != null) mat.purchase_rate = p[2]; return [{}];
    }
    if (/^INSERT INTO material_stock_transactions/.test(sql)) {
      const cols = sql.match(/\(([^)]*)\) VALUES/)[1].split(',').map((c) => c.trim());
      const row = Object.fromEntries(cols.map((c, i) => [c, p[i]]));
      row.id = txns.length + 1; txns.push(row); return [{ insertId: row.id }];
    }
    throw new Error('unexpected SQL: ' + sql.slice(0, 90));
  },
};
const stub = (rel, exp) => { const f = path.join(SRC, rel); require.cache[f] = { id: f, filename: f, loaded: true, exports: exp }; };
stub('config/db.js', { pool: {}, withTransaction: (fn) => fn(fake) });
stub('utils/audit.js', { audit: async () => {} });
stub('utils/lowStock.js', { lowLevelSql: () => '0', lowLevelOf: async () => 0 });
stub('services/stockLotService.js', { onStockMove: async () => {} });
const svc = require(path.join(SRC, 'services/stockService.js'));

const T = { ISSUE: { direction: 'OUT', txn_type: 'ISSUE' }, IN: { direction: 'IN', txn_type: 'INWARD' } };
const post = (o) => svc.postTxn(fake, { entered_by: 1, material_id: 1, ...o });
const near = (a, b, m) => assert.ok(Math.abs(a - b) < 5e-5, `${m}: got ${a}, expected ${b}`);
let n = 0; const ok = (m) => console.log(`  ✔ ${++n}. ${m}`);

(async () => {
  // ---- the example in the brief ----
  let r = await post({ ...T.IN, qty: 100, unit_cost: 100, txn_date: '2026-12-05', vendor_id: 9, reference_no: 'INV1' });
  near(r.avg_cost, 100, 'avg after 1st'); near(mat.purchase_rate, 100, 'purchase_rate'); ok('05-12: 100 KG @100 -> avg 100 (zero stock handled)');

  r = await post({ ...T.IN, qty: 100, unit_cost: 200, txn_date: '2026-12-10', vendor_id: 9, reference_no: 'INV2' });
  near(r.avg_cost, 150, 'avg'); near(mat.current_stock, 200, 'stock'); near(mat.purchase_rate, 200, 'purchase_rate');
  ok('10-12: 100 KG @200 -> stock 200, weighted avg 150');

  r = await post({ ...T.ISSUE, qty: 50, txn_date: '2026-12-11', issue_type: 'PRODUCTION', batch_id: 7, reference_type: 'BATCH', reference_no: 'B-1' });
  near(r.unit_cost, 150, 'issue cost'); near(mat.current_stock, 150, 'stock'); near(mat.avg_cost, 150, 'avg unchanged by issue');
  near(txns[2].unit_cost, 150, 'saved on txn'); assert.equal(txns[2].batch_id, 7); assert.equal(txns[2].reference_no, 'B-1');
  ok('Issue 50 KG -> ISSUE row saved at 150 (cost BEFORE deduction), batch reference kept, avg unchanged');

  const snapshot = JSON.stringify(txns.map((t) => [t.id, t.unit_cost, t.inward_qty, t.despatch_qty, t.closing_stock]));
  r = await post({ ...T.IN, qty: 100, unit_cost: 250, txn_date: '2026-12-12', vendor_id: 9, reference_no: 'INV3' });
  near(r.avg_cost, (150 * 150 + 100 * 250) / 250, 'avg'); near(r.avg_cost, 190, 'avg=190');
  assert.equal(JSON.stringify(txns.slice(0, 3).map((t) => [t.id, t.unit_cost, t.inward_qty, t.despatch_qty, t.closing_stock])), snapshot);
  near(txns[2].unit_cost, 150, 'historic issue cost'); near(txns[0].unit_cost, 100, 'p1'); near(txns[1].unit_cost, 200, 'p2');
  ok('Purchase 100 KG @250 -> avg 190; earlier purchases and the earlier issue cost (150) are untouched');

  r = await post({ ...T.ISSUE, qty: 10, txn_date: '2026-12-13', issue_type: 'PRODUCTION', batch_id: 8, reference_type: 'BATCH', reference_no: 'B-2' });
  near(r.unit_cost, 190, 'next issue uses new avg'); near(txns[2].unit_cost, 150, 'old still 150'); ok('Next issue costs 190; batch B-1 still 150');

  // ---- batch return is valued at what the batch paid ----
  const before = { s: mat.current_stock, a: mat.avg_cost };
  r = await post({ direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: 20, txn_date: '2026-12-13', batch_id: 7, reference_type: 'BATCH', reference_no: 'B-1' });
  near(r.unit_cost, 150, 'return cost'); near(mat.avg_cost, (before.s * before.a + 20 * 150) / (before.s + 20), 'avg re-blended');
  ok('Material returned from batch B-1 comes back at 150 (its issue cost) and is re-averaged');

  // ---- manual correction-in uses current average -> average does not move ----
  const a0 = mat.avg_cost;
  r = await post({ direction: 'IN', txn_type: 'ADJUSTMENT_IN', qty: 5, txn_date: '2026-12-13', reference_type: 'ADJUSTMENT' });
  near(r.unit_cost, a0, 'cost=avg'); near(mat.avg_cost, a0, 'avg unchanged'); ok('Stock correction IN at current average leaves the average unchanged');

  // ---- GRN cancel: reverse the 250 purchase (stock is sufficient) ----
  const s1 = mat.current_stock, a1 = mat.avg_cost;
  r = await post({ direction: 'OUT', txn_type: 'ADJUSTMENT_OUT', qty: 100, unit_cost: 250, reverse_cost: true, txn_date: '2026-12-14' });
  near(r.unit_cost, 250, 'reversal cost saved'); near(mat.avg_cost, (s1 * a1 - 100 * 250) / (s1 - 100), 'avg reversed');
  ok('GRN cancel (reverse_cost) takes 100 x 250 back out of the average');

  // ---- not enough stock: no change at all ----
  const snap = { s: mat.current_stock, a: mat.avg_cost, n: txns.length };
  await assert.rejects(() => post({ ...T.ISSUE, qty: 99999, txn_date: '2026-12-14' }), /Insufficient stock/);
  assert.deepEqual({ s: mat.current_stock, a: mat.avg_cost, n: txns.length }, snap); ok('Issue above stock is rejected, nothing written (non-negative stock)');
  await assert.rejects(() => post({ ...T.IN, qty: 0, unit_cost: 1, txn_date: '2026-12-14' }), /greater than 0/);
  await assert.rejects(() => post({ ...T.IN, qty: -5, unit_cost: 1, txn_date: '2026-12-14' }), /greater than 0/);
  await assert.rejects(() => post({ ...T.IN, qty: 5, unit_cost: -1, txn_date: '2026-12-14' }), /negative/); ok('Zero / negative quantity and negative cost are rejected');

  // ---- stock to zero then fresh purchase ----
  await post({ ...T.ISSUE, qty: mat.current_stock, txn_date: '2026-12-15' });
  near(mat.current_stock, 0, 'zero'); const keep = mat.avg_cost;
  r = await post({ ...T.IN, qty: 40, unit_cost: 321.5, txn_date: '2026-12-16' });
  near(r.avg_cost, 321.5, 'avg resets to new rate'); assert.ok(keep > 0); ok('After stock hits zero, the next purchase sets the average to its own rate (no divide-by-zero)');

  // ---- legacy stock with no avg: valued at purchase_rate ----
  Object.assign(mat, { current_stock: 100, avg_cost: 0, purchase_rate: 80 }); txns.length = 0;
  r = await post({ ...T.ISSUE, qty: 10, txn_date: '2026-12-16' }); near(r.unit_cost, 80, 'fallback'); near(mat.avg_cost, 0, 'avg untouched by issue');
  r = await post({ ...T.IN, qty: 100, unit_cost: 120, txn_date: '2026-12-16' }); near(r.avg_cost, (90 * 80 + 100 * 120) / 190, 'blend with legacy');
  ok('Older stock without an average is valued at purchase_rate (80) and blended correctly with the first costed purchase');

  // ---- back-dated purchase does not become the "latest" purchase_rate ----
  Object.assign(mat, { current_stock: 10, avg_cost: 50, purchase_rate: 0 }); txns.length = 0;
  await post({ ...T.IN, qty: 1, unit_cost: 60, txn_date: '2026-12-20' }); assert.equal(mat.purchase_rate, 60);
  await post({ ...T.IN, qty: 1, unit_cost: 55, txn_date: '2026-12-01' }); assert.equal(mat.purchase_rate, 60); ok('Back-dated purchase does not overwrite the latest purchase rate');

  // ---- precision ----
  Object.assign(mat, { current_stock: 3, avg_cost: 33.3333, purchase_rate: 0 }); txns.length = 0;
  r = await post({ ...T.IN, qty: 0.333, unit_cost: 12.3456, txn_date: '2026-12-20' });
  assert.equal(r.avg_cost, Math.round(r.avg_cost * 1e4) / 1e4); assert.equal(r.closing_stock, 3.333); ok('Average kept to 4 decimals, stock to 3 decimals');

  // ---- API-level validation (before any DB call) ----
  await assert.rejects(() => svc.receipt({ material_id: 1, vendor_id: 1, reference_no: 'X', inward_qty: 5, txn_date: '2026-12-01' }, 1, ''), /Unit cost \(purchase rate\) is required/);
  await assert.rejects(() => svc.receipt({ material_id: 1, vendor_id: 1, reference_no: 'X', inward_qty: 5, unit_cost: 0, txn_date: '2026-12-01' }, 1, ''), /Unit cost must be greater than 0/);
  await assert.rejects(() => svc.receipt({ material_id: 1, vendor_id: 1, reference_no: 'X', inward_qty: 0, unit_cost: 5, txn_date: '2026-12-01' }, 1, ''), /Inward quantity must be greater than 0/);
  await assert.rejects(() => svc.receipt({ material_id: 1, vendor_id: 1, reference_no: 'X', inward_qty: 5, unit_cost: 5, txn_date: '2999-01-01' }, 1, ''), /future/);
  ok('Manual inward API validates quantity, unit cost and purchase date (no future dates)');
  console.log(`\nAll ${n} checks passed`);
})().catch((e) => { console.error('\nFAILED:', e.message); process.exit(1); });
