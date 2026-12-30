// Stall module helpers (same role as sales.js / purchase.js): status look, number helpers, date ranges, KPI mapping.
//
// Backend contract used by the Stall screens (all under the shared src/api.js instance):
//   GET  /stalls                  ?search &status &from &to &page &limit  -> { items, page, total_pages, total, summary }
//   POST /stalls                  { name, location, stall_date, responsible_person, contact_number, remarks }
//   GET  /stalls/:id              -> stall + totals + items[] + issues[] + sales[] + returns[]
//   PUT  /stalls/:id              same body as POST
//   POST /stalls/:id/issue        { issue_date, remarks, items: [{ packing_rate_id, fg_stock_id, batch_no, quantity, selling_price }] }
//   POST /stalls/:id/sales        { sale_date, remarks, items: [{ item_id, quantity }] }
//   POST /stalls/:id/payments     { payment_date, payment_mode, amount, reference_no, received_by, remarks }  (sales body may also carry payment: { amount, payment_mode, reference_no })
//   POST /stalls/:id/return       { return_date, remarks, items: [{ item_id, quantity }] }
//   POST /stalls/:id/close        { remarks }
//   GET  /stalls/reports/summary  ?from &to -> { totals, daily[], monthly[], product_wise_sales[], stall_wise_sales[] }
import { DATE_RE, todayStr } from './productionUtils';

export const n = (x) => { const v = Number(x); return Number.isFinite(v) ? v : 0; };

export const STALL_STATUS = {
  ACTIVE: { label: 'Active', tone: 'ok' },
  OPEN: { label: 'Active', tone: 'ok' },
  PARTIALLY_RETURNED: { label: 'Partly Returned', tone: 'warn' },
  CLOSED: { label: 'Closed', tone: 'grey' },
  CANCELLED: { label: 'Cancelled', tone: 'danger' },
};
export const stallStatus = (s) => STALL_STATUS[String(s || '').toUpperCase()] || { label: s || '–', tone: 'grey' };
export const isActive = (stall) => ['ACTIVE', 'OPEN', 'PARTIALLY_RETURNED'].includes(String(stall?.status || '').toUpperCase());

// nothing left at the stall, but money is still to be received: the stall stays open till the balance is 0
export const moneyDue = (s) => isActive(s) && n(s.issued) > 0 && n(s.pending) === 0 && n(s.balance_amount) > 0.004;
export const stallState = (s) => (moneyDue(s) ? { label: 'Payment Pending', tone: 'warn' } : stallStatus(s?.status));

// packets still lying at the stall: issued - sold - returned (server value wins when it sends one)
export const pendingOf = (it) => (it.pending !== undefined && it.pending !== null ? n(it.pending) : Math.max(0, n(it.issued) - n(it.sold) - n(it.returned)));

const pick = (o, ...keys) => { for (const k of keys) if (o && o[k] !== undefined && o[k] !== null) return n(o[k]); return 0; };
// list summary (from GET /stalls) -> the 7 dashboard KPIs
export const kpiOf = (s) => ({
  total: pick(s, 'total_stalls', 'total', 'count'),
  active: pick(s, 'active_stalls', 'active', 'ACTIVE'),
  issued: pick(s, 'total_issued_packets', 'issued_packets', 'total_issued', 'issued'),
  sold: pick(s, 'total_sold_packets', 'sold_packets', 'total_sold', 'sold'),
  returned: pick(s, 'total_returned_packets', 'returned_packets', 'total_returned', 'returned'),
  amount: pick(s, 'total_sales_amount', 'sales_amount', 'total_sales', 'sales'),
  pending: pick(s, 'pending_return_packets', 'pending_returns', 'pending_packets', 'pending'),
});

export const STATUS_FILTERS = [{ value: '', label: 'All' }, { value: 'ACTIVE', label: 'Active' }, { value: 'CLOSED', label: 'Closed' }];

export const DATE_PRESETS = [
  { value: '', label: 'All time' }, { value: 'today', label: 'Today' }, { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'This month' }, { value: 'custom', label: 'Custom' },
];
export const REPORT_PRESETS = [
  { value: 'month', label: 'This month' }, { value: 'last30', label: 'Last 30 days' }, { value: 'last90', label: 'Last 90 days' },
  { value: 'year', label: 'This year' }, { value: '', label: 'All time' }, { value: 'custom', label: 'Custom' },
];

const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const daysAgo = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return ymd(d); };

// preset -> { from, to } (undefined = no limit). `custom` = { from, to } typed by the user (only valid dates are used)
export const rangeFor = (preset, custom = {}) => {
  const today = todayStr();
  switch (preset) {
    case 'today': return { from: today, to: today };
    case 'week': return { from: daysAgo(6), to: today };
    case 'last30': return { from: daysAgo(29), to: today };
    case 'last90': return { from: daysAgo(89), to: today };
    case 'month': return { from: `${today.slice(0, 8)}01`, to: today };
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today };
    case 'custom': return { from: DATE_RE.test(custom.from || '') ? custom.from : undefined, to: DATE_RE.test(custom.to || '') ? custom.to : undefined };
    default: return { from: undefined, to: undefined };
  }
};

export const ymdOnly = (d) => (d ? String(d).slice(0, 10) : '');

// ---- backend (stallService) -> the shape the screens use ----
// the API sends stall_name / issued_qty / sold_qty / returned_qty / pending_qty; the screens read name / issued / sold / returned / pending
const normItem = (i) => ({ ...i, issued: n(i.issued_qty), sold: n(i.sold_qty), returned: n(i.returned_qty), pending: n(i.pending_qty) });
export const normStall = (r) => {
  if (!r) return r;
  const issued = n(r.issued_qty), sold = n(r.sold_qty), returned = n(r.returned_qty);
  return { ...r, name: r.stall_name, issued, sold, returned, pending: n(r.pending_qty), sales_amount: n(r.sales_amount),
    paid_amount: n(r.paid_amount), balance_amount: n(r.balance_amount), pending_payment: n(r.pending_payment),   // pending = entered, waiting for the 3 approvals
    totals: { issued, sold, returned, pending: n(r.pending_qty), sales_amount: n(r.sales_amount), paid_amount: n(r.paid_amount), balance_amount: n(r.balance_amount) } };
};
// GET /stalls/:id -> header + items + flat issue / sales / return history rows
export const normDetail = (d) => {
  const base = normStall(d);
  const items = (d.items || []).map(normItem);
  const byItem = new Map(items.map((i) => [i.id, i]));
  const issueById = new Map((d.issues || []).map((x) => [x.id, x]));
  // one issue row per (issue, product): quantities come from the stock lots that issue took
  const issueRows = [];
  const seen = new Map();
  items.forEach((it) => (it.lots || []).forEach((l) => {
    const h = issueById.get(l.issue_id) || {};
    const k = `${l.issue_id}-${it.id}-${l.batch_id || 0}`;
    if (seen.has(k)) { seen.get(k).quantity += n(l.issued_qty); return; }
    const row = { id: k, issue_id: l.issue_id, stall_item_id: it.id, issue_date: h.issue_date, product_name: it.product_name, packing_size_label: it.packing_size_label, batch_no: l.batch_no, quantity: n(l.issued_qty),
      selling_price: it.selling_price, created_by_name: h.created_by_name };
    seen.set(k, row); issueRows.push(row);
  }));
  issueRows.sort((a, b) => String(b.issue_date).localeCompare(String(a.issue_date)));
  const sales = (d.sales || []).map((x) => ({ ...x, sale_date: x.sales_date, quantity: n(x.sold_qty), discount: n(x.discount_amount), amount: n(x.total_amount) }));
  const returns = [];
  (d.returns || []).forEach((t) => (t.items || []).forEach((x, j) => {
    const it = byItem.get(x.stall_item_id) || {};
    returns.push({ id: `${t.id}-${j}`, return_date: t.return_date, product_name: x.product_name, packing_size_label: it.packing_size_label, batch_no: x.batch_no,
      quantity: n(x.return_qty), remarks: t.remarks, created_by_name: t.created_by_name, status: t.status });
  }));
  const payments = (d.payments || []).map((x) => ({ ...x, amount: n(x.amount) }));
  return { ...base, items, issues: issueRows, sales, payments, returns, raw_issues: d.issues || [], raw_returns: d.returns || [] };
};