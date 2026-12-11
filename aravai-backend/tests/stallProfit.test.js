// Run:  node tests/stallProfit.test.js     (no database needed: the SQL layer is replaced by an in-memory fake, the calculation code is the real one)
const Module = require('module');
const path = require('path');
const assert = require('assert');
const SRC = path.resolve(__dirname, '../src');

// ---- fake data store + fake pool that answers the exact queries stallService / salesReportService send ----
const DB = { stalls: [], entries: [], picks: [], payments: [], issues: [], returns: [], returnItems: [], items: [] };
const reset = () => Object.keys(DB).forEach((k) => { DB[k] = []; });
const live = () => DB.stalls.filter((s) => s.status !== 'CANCELLED');
const fake = {
  async query(sql, params = []) {
    const q = sql.replace(/\s+/g, ' ');
    if (/^SELECT id FROM stalls WHERE company_id <=> \? AND status <> 'CANCELLED'/.test(q)) return [live().map((s) => ({ id: s.id }))];
    if (/FROM stall_sales_entries e JOIN stall_items i/.test(q) && /e\.stall_id IN/.test(q)) {
      const ids = params[0];
      return [DB.entries.filter((e) => ids.includes(e.stall_id)).map((e) => ({ id: e.id, stall_id: e.stall_id, stall_item_id: e.stall_item_id, d: e.d, sold_qty: e.sold_qty, total_amount: e.total_amount, product_id: e.product_id, rate_id: e.rate_id }))];
    }
    if (/FROM stall_stock_picks k JOIN stall_items i/.test(q)) {
      const ids = params[0];
      const item = new Map(DB.items.map((i) => [i.id, i]));
      return [DB.picks.filter((k) => ids.includes(item.get(k.stall_item_id).stall_id))];
    }
    throw new Error('unexpected query in test: ' + q.slice(0, 90));
  },
};
const real = Module._load;
Module._load = function (req, parent, ...rest) {
  if (/config\/db$/.test(req)) return { pool: fake, withTransaction: async (f) => f(fake) };
  if (/utils\/audit$/.test(req)) return { audit: async () => {} };
  if (/utils\/numbering$/.test(req)) return { nextNumber: async () => 'X' };
  if (/finishedGoodsService$/.test(req)) return {};
  if (/services\/costService$|purchaseCommon$|salesDispatchService$|productionRequestService$/.test(req) && /salesReportService/.test(parent && parent.filename || '')) return real.call(this, req, parent, ...rest);
  return real.call(this, req, parent, ...rest);
};
const stall = require(path.join(SRC, 'services/stallService.js'));
const { allocateFifo, finish } = stall._internal;
const user = { id: 1, company_id: null };

let id = 0;
const addStall = (status = 'OPEN') => { const s = { id: ++id, status }; DB.stalls.push(s); return s; };
const addItem = (s, rate = 1) => { const i = { id: ++id, stall_id: s.id, rate_id: rate, product_id: 100 + rate }; DB.items.push(i); return i; };
const addPick = (i, issued, cost, returned = 0) => { const k = { id: ++id, stall_item_id: i.id, issued_qty: issued, returned_qty: returned, unit_cost: cost }; DB.picks.push(k); return k; };
const addSale = (s, i, d, qty, price) => { const e = { id: ++id, stall_id: s.id, stall_item_id: i.id, d, sold_qty: qty, total_amount: Math.round(qty * price * 100) / 100, product_id: i.product_id, rate_id: i.rate_id }; DB.entries.push(e); return e; };

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('2. stall only: revenue, FIFO cost, profit, margin', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 100, 30); addSale(s, i, '2026-12-05', 100, 50);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.deepStrictEqual([r.sales_amount, r.cost, r.profit, r.profit_margin], [5000, 3000, 2000, 40]);
});
test('4. several production batches with different unit costs (FIFO, oldest pick first)', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 50, 10); addPick(i, 50, 12); addSale(s, i, '2026-12-05', 60, 20);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.cost, 50 * 10 + 10 * 12);                       // 620
  assert.strictEqual(r.profit, 1200 - 620);
});
test('4b. 4-decimal unit costs do not drift', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 3, 0.1234); addSale(s, i, '2026-12-05', 3, 1);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.cost, 0.37);                                    // 3 x 0.1234 = 0.3702
});
test('5. unsold packets returned to stock are never costed', async () => {
  reset(); const s = addStall(); const i = addItem(s);
  addPick(i, 50, 10, 20); addPick(i, 50, 12, 0);                       // 20 of the first lot went back unsold
  addSale(s, i, '2026-12-05', 30, 20);                                 // sold 30: capacity left is 30 @10, then 50 @12
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.cost, 300);
  assert.strictEqual(r.sold_packets, 30);
});
test('5b. packets still lying at the stall (issued, unsold) are not costed', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 100, 30); addSale(s, i, '2026-12-05', 10, 50);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.cost, 300);
});
test('6. refunds: stall module has none -> refund 0, net = sales (reported, not invented)', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 10, 5); addSale(s, i, '2026-12-05', 10, 9);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.deepStrictEqual([r.refund_amount, r.net_sales, r.sales_amount], [0, 90, 90]);
});
test('8. date filter: FIFO uses all history, only the range is reported', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 10, 10); addPick(i, 10, 20);
  addSale(s, i, '2026-11-30', 10, 30);                                 // outside the range, uses the cheap lot
  addSale(s, i, '2026-12-02', 10, 30);                                 // inside: must be costed from the second lot
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.deepStrictEqual([r.sales_amount, r.cost, r.profit], [300, 200, 100]);
  assert.deepStrictEqual(r.daily.map((x) => x.date), ['2026-12-02']);
  const all = await stall.salesProfit({ from: '2026-11-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(all.cost, 300);                                   // the two ranges add up: 100 + 200
});
test('9. cancelled stalls are left out', async () => {
  reset(); const a = addStall(); const b = addStall('CANCELLED');
  const ia = addItem(a), ib = addItem(b); addPick(ia, 10, 5); addPick(ib, 10, 5);
  addSale(a, ia, '2026-12-05', 10, 9); addSale(b, ib, '2026-12-05', 10, 9);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.sales_amount, 90);
});
test('product filter limits the figures to one product', async () => {
  reset(); const s = addStall(); const i1 = addItem(s, 1), i2 = addItem(s, 2); addPick(i1, 10, 5); addPick(i2, 10, 7);
  addSale(s, i1, '2026-12-05', 10, 9); addSale(s, i2, '2026-12-05', 10, 11);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, { productId: 101 }, fake);
  assert.deepStrictEqual([r.sales_amount, r.cost], [90, 50]);
});
test('zero revenue is safe (margin 0, no NaN)', async () => {
  reset(); addStall();
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.deepStrictEqual([r.sales_amount, r.cost, r.profit, r.profit_margin], [0, 0, 0, 0]);
  assert.strictEqual(finish(null).margin, 0);
});
test('10. no double count: day and month roll-ups add up to the total; a sale entry is costed once', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 40, 7.3333); addPick(i, 60, 9.1);
  for (let k = 1; k <= 9; k += 1) addSale(s, i, `2026-12-0${k}`, 7, 13.5);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  const sum = (a, k) => Math.round(a.reduce((t, x) => t + x[k], 0) * 100) / 100;
  assert.strictEqual(sum(r.daily, 'sales'), r.sales_amount); assert.ok(Math.abs(sum(r.daily, 'cost') - r.cost) < 0.1);
  assert.strictEqual(sum(r.monthly, 'sales'), r.sales_amount); assert.strictEqual(sum(r.by_rate, 'sales'), r.sales_amount);
  assert.strictEqual(r.sold_packets, 63);
  assert.strictEqual(r.data_warnings.unallocated_packets, 0);
});
test('data that does not add up is reported, not hidden (sold more than picks)', async () => {
  reset(); const s = addStall(); const i = addItem(s); addPick(i, 5, 10); addSale(s, i, '2026-12-05', 8, 20);
  const r = await stall.salesProfit({ from: '2026-12-01', to: '2026-12-31' }, user, {}, fake);
  assert.strictEqual(r.data_warnings.unallocated_packets, 3);
});

// ---- combined (salesReportService.combine) ----
const { combine } = require(path.join(SRC, 'services/salesReportService.js'));
const stallOf = (sales, cost) => ({ access: true, net_sales: sales, cost, profit: sales - cost, sold_packets: 0, data_warnings: null });
test('1. normal sales only', async () => {
  const c = combine({ sales: 10000, cost: 6000, profit: 4000 }, stallOf(0, 0));
  assert.deepStrictEqual([c.total_sales, c.total_cost, c.total_profit, c.profit_margin, c.stall_margin], [10000, 6000, 4000, 40, 0]);
});
test('2c. stall sales only', async () => {
  const c = combine({ sales: 0, cost: 0, profit: 0 }, stallOf(5000, 3000));
  assert.deepStrictEqual([c.normal_margin, c.total_sales, c.total_profit, c.profit_margin], [0, 5000, 2000, 40]);
});
test('3. both (the example in the brief)', async () => {
  const c = combine({ sales: 10000, cost: 6000, profit: 4000 }, stallOf(5000, 3000));
  assert.deepStrictEqual([c.total_sales, c.total_cost, c.total_profit, c.profit_margin], [15000, 9000, 6000, 40]);
  assert.strictEqual(c.total_profit, c.normal_profit + c.stall_profit);
});
test('combined keeps a normal loss and a stall profit apart', async () => {
  const c = combine({ sales: 1000, cost: 1500, profit: -500 }, stallOf(500, 200));
  assert.deepStrictEqual([c.normal_profit, c.stall_profit, c.total_profit], [-500, 300, -200]);
});
test('no stall right -> stall side is zero and flagged', async () => {
  const c = combine({ sales: 100, cost: 60, profit: 40 }, { access: false, net_sales: 0, cost: 0, profit: 0, sold_packets: 0, data_warnings: null });
  assert.deepStrictEqual([c.stall_access, c.total_sales], [false, 100]);
});

// ---- summary(): stall-wise / product-wise / daily / monthly profit + partial payments ----
test('7. summary: partial payment is a collection, not revenue; profit blocks present', async () => {
  reset(); const s = addStall('CLOSED'); s.stall_no = 'S1'; const i = addItem(s); addPick(i, 100, 30); addSale(s, i, '2026-12-05', 100, 50);
  const origQuery = fake.query;
  const pool = {
    async query(sql, params) {
      const q = sql.replace(/\s+/g, ' ');
      if (/COUNT\(\*\) AS total_stalls/.test(q)) return [[{ total_stalls: 1, active_stalls: 0, closed_stalls: 1, cancelled_stalls: 0 }]];
      if (/AS issued, COALESCE\(\(SELECT SUM\(e\.sold_qty\)/.test(q)) return [[{ id: s.id, stall_no: 'S1', stall_name: 'A', stall_date: '2026-12-05', status: 'CLOSED', issued: 100, sold: 100, returned: 0, amount: 5000, paid: 4000 }]];
      if (/FROM stall_items i JOIN stalls s/.test(q)) return [[{ product_id: 101, product_name: 'P', packing_rate_id: 1, sku_code: 'P-1', packing_size_label: '100g', issued: 100, sold: 100, returned: 0, amount: 5000, stalls: 1 }]];
      if (/GROUP BY day/.test(q)) return [[{ day: '2026-12-05', issued: 100, sold: 100, returned: 0, amount: 5000 }]];
      if (/GROUP BY month/.test(q)) return [[{ month: '2026-12', issued: 100, sold: 100, returned: 0, amount: 5000 }]];
      return origQuery.call(fake, sql, params);
    },
  };
  // stallService.summary uses its own `pool`; swap the fake's behaviour for this test
  const orig = fake.query; fake.query = pool.query;
  try {
    const r = await stall.summary({ from: '2026-12-01', to: '2026-12-31' }, user);
    assert.deepStrictEqual([r.total_sales_amount, r.total_sales_cost, r.total_sales_profit, r.profit_margin, r.total_paid_amount, r.total_balance_amount], [5000, 3000, 2000, 40, 4000, 1000]);
    assert.strictEqual(r.totals.total_sales_profit, 2000);
    assert.deepStrictEqual([r.stall_wise_sales[0].sales_cost, r.stall_wise_sales[0].sales_profit, r.stall_wise_sales[0].balance], [3000, 2000, 1000]);
    assert.deepStrictEqual([r.product_wise_sales[0].sales_profit, r.daily[0].sales_profit, r.monthly[0].profit_margin], [2000, 2000, 40]);
  } finally { fake.query = orig; }
});

(async () => {
  let bad = 0;
  for (const [name, fn] of tests) {
    try { await fn(); console.log('PASS', name); } catch (e) { bad += 1; console.log('FAIL', name, '\n   ', e.message); }
  }
  console.log(`\n${tests.length - bad}/${tests.length} passed`);
  process.exit(bad ? 1 : 0);
})();
