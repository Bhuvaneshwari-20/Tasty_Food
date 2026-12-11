// Profit helpers shared by Stall Reports, Sales Dashboard and Business Report (monthly sales & profit).
//
// RULE: the backend is the only source of sales / cost / profit / margin. Nothing here adds, subtracts or divides money.
// A figure the API did not send stays `null` and is shown as "—" (never as 0, never worked out on the phone).
//
// Field names of the backend (stallService.js / salesReportService.js):
//   GET /stalls/reports/summary   totals{} -> total_sales_amount, total_sales_cost, total_sales_profit, profit_margin, total_paid_amount, total_balance_amount
//                                 daily[] / monthly[] / product_wise_sales[] / stall_wise_sales[] rows -> sales_cost, sales_profit, profit_margin
//   GET /sales/dashboard          combined_sales{} -> normal_* / stall_* (sales, cost, profit, margin), total_sales / total_cost / total_profit / profit_margin,
//                                 stall_access, daily_trend[] { date, normal_sales, stall_sales, combined_sales }
//   GET /sales/report             profit{} (normal), stall{ access, net_sales, cost, profit, margin_percent }, combined{ same as dashboard },
//                                 trend[] months -> profit, stall_profit, combined_profit

// -> number, or null when the value is missing / not numeric
export const num = (x) => {
  if (x === null || x === undefined || x === '') return null;
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
};

const first = (o, keys) => {
  if (!o) return null;
  for (const k of keys) { const v = num(o[k]); if (v !== null) return v; }
  return null;
};
const firstObj = (o, keys) => {
  if (!o) return null;
  for (const k of keys) if (o[k] && typeof o[k] === 'object' && !Array.isArray(o[k])) return o[k];
  return null;
};

// accepted field names, first match wins
export const KEYS = {
  revenue: ['net_sales', 'total_sales_amount', 'sales_amount', 'sales'],
  cost: ['sales_cost', 'total_sales_cost', 'cost', 'cost_of_goods'],
  profit: ['sales_profit', 'total_sales_profit', 'profit'],
  margin: ['profit_margin', 'margin_percent'],
};

// any object holding sales / cost / profit / margin -> { revenue, cost, profit, margin } (each number | null), or null for no object
export const figuresOf = (o) => (o ? {
  revenue: first(o, KEYS.revenue), cost: first(o, KEYS.cost), profit: first(o, KEYS.profit), margin: first(o, KEYS.margin),
} : null);

// true when the server sent at least one of cost / profit / margin
export const hasProfit = (f) => !!f && (f.cost !== null || f.profit !== null || f.margin !== null);
// true when the server sent figures but all of them are zero (nothing sold in the period)
export const isBlank = (f) => !!f && [f.revenue, f.cost, f.profit].every((v) => v === null || v === 0);

// combined_sales{} / combined{} -> one section: prefix 'normal' | 'stall' | 'total'
const fromPrefix = (o, p) => (o ? {
  revenue: num(o[`${p}_sales`]), cost: num(o[`${p}_cost`]), profit: num(o[`${p}_profit`]),
  margin: num(p === 'total' ? o.profit_margin : o[`${p}_margin`]),
} : null);

// normal / stall / combined of GET /sales/dashboard (combined_sales) and GET /sales/report (profit, stall, combined)
// stall.noAccess = the user has no Stall Report right, so the server left the stall side out (its figures are 0, not "no sales")
const withAccess = (f, o) => (f ? { ...f, noAccess: !!o && o.stall_access === false } : f);
export const dashboardSections = (d) => {
  const c = d && d.combined_sales;
  return { normal: fromPrefix(c, 'normal'), stall: withAccess(fromPrefix(c, 'stall'), c), combined: fromPrefix(c, 'total') };
};
export const reportSections = (d) => {
  const c = d && d.combined;
  const st = firstObj(d, ['stall']);
  return {
    normal: figuresOf(firstObj(d, ['profit'])) || fromPrefix(c, 'normal'),
    stall: st ? { ...figuresOf(st), noAccess: st.access === false } : null,
    combined: fromPrefix(c, 'total'),
  };
};

// daily trend of the dashboard: normal / stall / combined sales per day (combined_sales.daily_trend[])
export const trendOf = (d) => {
  const rows = d && d.combined_sales && Array.isArray(d.combined_sales.daily_trend) ? d.combined_sales.daily_trend : [];
  return rows.map((r) => ({ date: r.date, normal: num(r.normal_sales), stall: num(r.stall_sales), combined: num(r.combined_sales) }));
};

// month rows of GET /sales/report trend[]: the three profits of that month
export const monthProfitOf = (m) => ({
  normal: first(m, ['normal_profit', 'profit']),
  stall: first(m, ['stall_profit']),
  combined: first(m, ['combined_profit']),
});

// ---- display ----
export const moneyOrDash = (money, v) => (v === null || v === undefined ? '—' : money(v));
export const pctOrDash = (v) => (v === null || v === undefined ? '—' : `${Number(v.toFixed(1))}%`);
