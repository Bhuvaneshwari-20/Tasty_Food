import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Platform, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import DateField from '../DateField';
import SelectField from '../SelectField';
import FilterChips from '../FilterChips';
import EmptyView from '../EmptyView';
import LoadingView from '../LoadingView';
import PageToolbar from '../PageToolbar';
import StatCard from '../StatCard';
import Badge from '../Badge';
import DataTable from '../ui/DataTable';
import { downloadXlsx } from '../../xlsx';
import { salesStatusOf } from '../../sales';
import { COLORS, FONT, money } from '../../theme';

// Customer sales report: five tabs (GROUPS), each with one or more views; every view is one tab at the bottom of the Excel file. Both come from buildTabs().
// On the screen the customer / product subtotals are left out (choose or search a customer instead); the Excel file has them.
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const isDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
const dmy = (t) => String(t || '').split('-').reverse().join('-');
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;
const kg = (pcs, grams) => (pcs * grams) / 1000;
const sizeName = (g) => (g >= 1000 ? `${r3(g / 1000)} kg` : `${r3(g)} g`);
const sum = (list, f) => list.reduce((a, x) => a + f(x), 0);
const groupBy = (list, f) => { const m = new Map(); list.forEach((x) => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return [...m.values()]; };

// -> [{ key, label, cols: [{ t: title, k: 'kg' | 'pcs' | 'money' | undefined (text) }], rows: [{ c: [cells], b: total row }] }]
// withFree: the kg table counts sold + free packets, otherwise only the sold ones
export function buildTabs(d, withFree) {
  const C = new Map(d.customers.map((c) => [c.id, c]));
  const name = (id) => (C.get(id) || {}).customer_name || '-';
  const T = (t) => ({ t }); const K = (t) => ({ t, k: 'kg' }); const P = (t) => ({ t, k: 'pcs' }); const M = (t) => ({ t, k: 'money' });
  const count = (r) => r.paid_pcs + (withFree ? r.free_pcs : 0);
  const paidKg = (l) => r3(sum(l, (r) => kg(r.paid_pcs, r.weight_grams)));
  const freeKg = (l) => r3(sum(l, (r) => kg(r.free_pcs, r.weight_grams)));
  const paid = (l) => sum(l, (r) => r.paid_pcs);
  const free = (l) => sum(l, (r) => r.free_pcs);
  const byCust = groupBy(d.rows, (r) => r.customer_id).sort((a, b) => name(a[0].customer_id).localeCompare(name(b[0].customer_id)));
  const invOf = (id) => d.invoices.filter((i) => i.customer_id === id);

  // 1) one row per customer
  const custRow = (label, place, gstin, rows, inv, back) => [label, place, gstin, inv.length, paid(rows), free(rows), paidKg(rows), freeKg(rows), r3(paidKg(rows) + freeKg(rows)),
    r2(sum(inv, (i) => i.sub_total)), r2(sum(inv, (i) => i.total_amount)), back];
  // customers with only a return in this period stay in the list
  const ids = [...new Set([...byCust.map((l) => l[0].customer_id), ...d.customers.filter((c) => c.returned_pcs > 0).map((c) => c.id)])];
  const customers = ids.map((id) => { const c = C.get(id) || {}; return { c: custRow(name(id), c.city || '', c.gstin || 'No GSTIN', d.rows.filter((r) => r.customer_id === id), invOf(id), c.returned_kg || 0) }; });
  if (customers.length) customers.push({ b: 1, c: custRow('Total', '', '', d.rows, d.invoices, r3(sum(ids, (id) => (C.get(id) || {}).returned_kg || 0))) });

  // 2) customer -> product, one column per pack size (kg)
  const sizes = [...new Set(d.rows.map((r) => r.weight_grams))].sort((a, b) => a - b);
  const kgCells = (l) => { const x = sizes.map((g) => r3(sum(l.filter((r) => r.weight_grams === g), (r) => kg(count(r), g)))); return [...x, r3(sum(x, (y) => y))]; };
  const kgRows = [];
  byCust.forEach((l) => {
    groupBy(l, (r) => r.product_name).forEach((p) => kgRows.push({ c: [name(l[0].customer_id), p[0].product_name, ...kgCells(p)] }));
    kgRows.push({ b: 1, c: [`${name(l[0].customer_id)} total`, '', ...kgCells(l)] });
  });
  if (byCust.length) kgRows.push({ b: 1, c: ['Overall total', '', ...kgCells(d.rows)] });

  // 3) customer -> product + pack size (pieces)
  const pcsCells = (l) => [paid(l), free(l), paid(l) + free(l), r3(paidKg(l) + freeKg(l))];
  const pcsRows = [];
  byCust.forEach((l) => {
    l.forEach((r) => pcsRows.push({ c: [name(r.customer_id), r.product_name, sizeName(r.weight_grams), ...pcsCells([r])] }));
    pcsRows.push({ b: 1, c: [`${name(l[0].customer_id)} total`, '', '', ...pcsCells(l)] });
  });
  if (byCust.length) pcsRows.push({ b: 1, c: ['Overall total', '', '', ...pcsCells(d.rows)] });

  // 4) all customers and products together, per pack size ("overall gram")
  const sizeRows = sizes.map((g) => ({ c: [sizeName(g), ...pcsCells(d.rows.filter((r) => r.weight_grams === g))] }));
  if (sizes.length) sizeRows.push({ b: 1, c: ['Total', ...pcsCells(d.rows)] });

  // 5, 6) invoices of customers with / without GSTIN
  const taxCols = [M('Taxable'), M('CGST'), M('SGST'), M('IGST'), M('Bill amount')];
  const tax = (l) => ['sub_total', 'cgst_amount', 'sgst_amount', 'igst_amount', 'total_amount'].map((k) => r2(sum(l, (i) => i[k])));
  const invRows = (b2b) => {
    const l = d.invoices.filter((i) => !!(C.get(i.customer_id) || {}).gstin === b2b);
    const rows = l.map((i) => ({ c: [i.invoice_no, dmy(i.invoice_date), name(i.customer_id), ...(b2b ? [C.get(i.customer_id).gstin] : []), ...tax([i])] }));
    return l.length ? [...rows, { b: 1, c: ['Total', '', `${l.length} invoice${l.length === 1 ? '' : 's'}`, ...(b2b ? [''] : []), ...tax(l)] }] : [];
  };

  // 7) free pieces: which product, to whom
  const given = d.rows.filter((r) => r.free_pcs > 0);
  const freeCells = (l) => [paid(l), free(l), freeKg(l), r2(sum(l, (r) => r.free_value))];
  const freeRows = [];
  groupBy(given, (r) => r.packing_rate_id).forEach((l) => {
    const n = [l[0].product_name, sizeName(l[0].weight_grams)];
    l.forEach((r) => freeRows.push({ c: [...n, name(r.customer_id), ...freeCells([r])] }));
    if (l.length > 1) freeRows.push({ b: 1, c: [...n, 'All customers', ...freeCells(l)] });
  });
  if (given.length) freeRows.push({ b: 1, c: ['Overall total', '', '', ...freeCells(given)] });

  // 8) free pieces per customer, most free first
  const freeCustRows = groupBy(given, (r) => r.customer_id).map((l) => ({ c: [name(l[0].customer_id), ...freeCells(l)] })).sort((a, b) => b.c[2] - a.c[2]);
  if (given.length) freeCustRows.push({ b: 1, c: ['Total', ...freeCells(given)] });

  // 9) SKU report: every pack size sold in the period, highest sales first (sales = taxable, without GST)
  const taxable = (l) => r2(sum(l, (r) => r.taxable));
  const share = (x, all) => (all > 0 ? Math.round((x / all) * 1000) / 10 : 0);
  const allSales = taxable(d.rows);
  const skuRows = groupBy(d.rows, (r) => r.packing_rate_id).sort((a, b) => taxable(b) - taxable(a))
    .map((l, i) => ({ c: [i + 1, l[0].sku_code, l[0].product_name, sizeName(l[0].weight_grams), paid(l), free(l), r3(paidKg(l) + freeKg(l)), new Set(l.map((r) => r.customer_id)).size, taxable(l), share(taxable(l), allSales)] }));
  if (skuRows.length) skuRows.push({ b: 1, c: ['', 'Total', '', '', paid(d.rows), free(d.rows), r3(paidKg(d.rows) + freeKg(d.rows)), byCust.length, allSales, 100] });

  // 10) top customers: highest purchase first
  const billed = (l) => r2(sum(l, (i) => i.sub_total));
  const allBilled = billed(d.invoices);
  const topRows = groupBy(d.invoices, (i) => i.customer_id).sort((a, b) => billed(b) - billed(a)).map((inv, i) => {
    const l = d.rows.filter((r) => r.customer_id === inv[0].customer_id);
    return { c: [i + 1, name(inv[0].customer_id), (C.get(inv[0].customer_id) || {}).city || '', inv.length, paid(l), free(l), r3(paidKg(l) + freeKg(l)), billed(inv), r2(sum(inv, (x) => x.total_amount)), share(billed(inv), allBilled)] };
  });
  if (topRows.length) topRows.push({ b: 1, c: ['', 'Total', '', d.invoices.length, paid(d.rows), free(d.rows), r3(paidKg(d.rows) + freeKg(d.rows)), allBilled, r2(sum(d.invoices, (x) => x.total_amount)), 100] });

  // 11) orders taken (invoiced or not): ordered + free packets of every order, with a total per customer
  const ordered = d.orders || [];
  // a closed order gives nothing more, so nothing of it is still to give
  const toGive = (l) => sum(l, (r) => (r.status === 'CLOSED' ? 0 : Math.max(r.free_pcs - r.free_given, 0)));
  const orderCells = (l) => [paid(l), free(l), paid(l) + free(l), sum(l, (r) => r.free_given), toGive(l)];
  const orderCount = (l) => { const x = new Set(l.map((r) => r.order_id)).size; return `${x} order${x === 1 ? '' : 's'}`; };
  const orderRows = [];
  groupBy(ordered, (r) => r.customer_id).sort((a, b) => name(a[0].customer_id).localeCompare(name(b[0].customer_id))).forEach((l) => {
    l.forEach((r) => orderRows.push({ c: [name(r.customer_id), r.order_no, dmy(r.order_date), r.product_name, sizeName(r.weight_grams), ...orderCells([r]), salesStatusOf('order', r.status).label], tone: salesStatusOf('order', r.status).tone }));
    orderRows.push({ b: 1, c: [`${name(l[0].customer_id)} total`, orderCount(l), '', '', '', ...orderCells(l), ''] });
  });
  if (ordered.length) orderRows.push({ b: 1, c: ['Overall total', orderCount(ordered), '', '', '', ...orderCells(ordered), ''] });

  return [
    { key: 'orders', label: 'Orders + free', rows: orderRows, cols: [T('Customer'), T('Order'), T('Date'), T('Product'), T('Pack'), P('Ordered pcs'), P('Free pcs'), P('Total pcs'), P('Free given'), P('Free to give'), T('Status')] },
    { key: 'cust', label: 'Customer total', rows: customers, cols: [T('Customer'), T('Place'), T('GSTIN'), P('Invoices'), P('Sold pcs'), P('Free pcs'), K('Sold kg'), K('Free kg'), K('Total kg'), M('Taxable'), M('Bill amount'), K('Returned kg')] },
    { key: 'top', label: 'Top customers', rows: topRows, cols: [T('Rank'), T('Customer'), T('Place'), P('Invoices'), P('Sold pcs'), P('Free pcs'), K('Total kg'), M('Taxable'), M('Bill amount'), P('Share %')] },
    { key: 'sku', label: 'SKU report', rows: skuRows, cols: [T('Rank'), T('SKU'), T('Product'), T('Pack'), P('Sold pcs'), P('Free pcs'), K('Total kg'), P('Customers'), M('Taxable'), P('Share %')] },
    { key: 'kg', label: 'Product kg', rows: kgRows, cols: [T('Customer'), T('Product'), ...sizes.map((g) => K(sizeName(g))), K('Total kg')] },
    { key: 'pcs', label: 'Product pcs', rows: pcsRows, cols: [T('Customer'), T('Product'), T('Pack'), P('Sold pcs'), P('Free pcs'), P('Total pcs'), K('Kg')] },
    { key: 'size', label: 'Overall gram', rows: sizeRows, cols: [T('Pack'), P('Sold pcs'), P('Free pcs'), P('Total pcs'), K('Kg')] },
    { key: 'b2b', label: 'B2B', rows: invRows(true), cols: [T('Invoice'), T('Date'), T('Customer'), T('GSTIN'), ...taxCols] },
    { key: 'b2c', label: 'B2C', rows: invRows(false), cols: [T('Invoice'), T('Date'), T('Customer'), ...taxCols] },
    { key: 'free', label: 'Free pcs', rows: freeRows, cols: [T('Product'), T('Pack'), T('Customer'), P('Sold pcs'), P('Free pcs'), K('Free kg'), M('Free value')] },
    { key: 'freecust', label: 'Free by customer', rows: freeCustRows, cols: [T('Customer'), P('Sold pcs'), P('Free pcs'), K('Free kg'), M('Free value')] },
  ];
}

// ---------- the screen ----------
// tab -> its views ([key of buildTabs, name on the chip])
const GROUPS = [
  { key: 'orders', label: 'Orders', icon: 'clipboard-list-outline', views: [['orders', 'Orders']], desc: 'Every order taken in this period, also the ones not invoiced yet. Rejected and cancelled orders are left out.' },
  { key: 'customers', label: 'Customers', icon: 'account-group-outline', views: [['cust', 'All customers'], ['top', 'Top customers']], desc: 'What every customer bought, from the invoices. Returned kg is only shown, it is not taken off the sales.' },
  { key: 'products', label: 'Products', icon: 'package-variant-closed', views: [['sku', 'Product wise'], ['size', 'Pack size wise'], ['pcs', 'Customer wise packets'], ['kg', 'Customer wise kg']], desc: 'Which products and pack sizes were sold, from the invoices.' },
  { key: 'invoices', label: 'Invoices', icon: 'file-document-outline', views: [['b2b', 'With GST number (B2B)'], ['b2c', 'No GST number (B2C)']], desc: 'Every invoice of this period with its GST.' },
  { key: 'free', label: 'Free packets', icon: 'gift-outline', views: [['free', 'Product wise'], ['freecust', 'Customer wise']], desc: 'Free packets given on invoices.' },
];
// names on the screen (the Excel file keeps its own)
const TITLE = { 'Ordered pcs': 'Ordered', 'Sold pcs': 'Sold', 'Free pcs': 'Free', 'Total pcs': 'Total', 'Pack': 'Pack Size', 'Taxable': 'Without GST', 'Share %': 'Share', 'Kg': 'Total kg' };
const NOUN = { orders: 'order line', cust: 'customer', top: 'customer', sku: 'product', size: 'pack size', pcs: 'product', kg: 'product', b2b: 'invoice', b2c: 'invoice', free: 'product', freecust: 'customer' };
const WIDE = { Customer: 1.7, Product: 2, SKU: 1.2, Order: 1.5, Invoice: 1.5, GSTIN: 1.6, Status: 1.4, Place: 1.1 };
const nf = (x) => Number(x || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const colorOf = (t) => (/^Free to give/.test(t) ? COLORS.warn : /^Free/.test(t) ? COLORS.ok : COLORS.text);
const text = (x, c) => (typeof x !== 'number' ? x : c.k === 'money' ? money(x) : c.t === 'Share %' ? `${x}%` : x === 0 ? '-' : c.k === 'kg' ? `${nf(x)} kg` : nf(x));

// the columns of one view as DataTable columns. A row is { c: [cells], b: total row }
function columnsOf(view) {
  const cols = view.cols.map((c, i) => {
    const base = { key: `${i}`, title: TITLE[c.t] || c.t, exportText: (r) => String(r.c[i] ?? ''), sort: (r) => (c.t === 'Date' ? dmy(r.c[i]) : r.c[i]) };
    if (c.k) return { ...base, flex: c.k === 'money' ? 1.15 : 0.9, align: 'right', render: (r) => <Text style={[s.num, { color: r.c[i] ? colorOf(c.t) : COLORS.greyLight }, (r.b || /^(Total|Bill)/.test(c.t)) && s.big]} numberOfLines={1}>{text(r.c[i], c)}</Text> };
    if (c.t === 'Pack') return { ...base, width: 104, align: 'center', sort: false, render: (r) => (r.c[i] ? <View style={!r.b && s.pack}><Text style={r.b ? s.big : s.packT}>{r.c[i]}</Text></View> : ' ') };
    if (c.t === 'Status') return { ...base, flex: WIDE.Status, render: (r) => (r.b ? ' ' : <Badge tone={r.tone} text={r.c[i]} />) };
    if (c.t === 'Rank') return { ...base, width: 64, align: 'center', render: (r) => (r.b ? ' ' : <Text style={s.sno}>{r.c[i]}</Text>) };
    const main = ['Customer', 'Product', 'Order', 'Invoice'].includes(c.t);
    return { ...base, ...(c.t === 'Date' ? { width: 108 } : { flex: WIDE[c.t] || 1 }), render: (r) => (r.c[i] ? <Text style={[main ? s.name : s.soft, r.b && s.big]} numberOfLines={2}>{r.c[i]}</Text> : r.b ? ' ' : '') };
  });
  if (view.cols[0].t === 'Rank') return cols;
  return [{ key: 'sno', title: 'S.No', width: 62, align: 'center', sort: false, render: (r, i) => (r.b ? ' ' : <Text style={s.sno}>{i + 1}</Text>), exportText: (r, i) => (r.b ? '' : String(i + 1)) }, ...cols];
}
// phone: one card per row. First name = title, the other words below it, the last total on the right, the other numbers as lines
function cardOf(view) {
  return (r) => {
    const words = view.cols.map((c, i) => [c, r.c[i]]).filter(([c, x]) => !c.k && x && !['Rank', 'Status'].includes(c.t)).map((x) => x[1]);
    const nums = view.cols.map((c, i) => [c, r.c[i]]).filter(([c]) => c.k);
    const big = nums.find(([c]) => c.t === 'Bill amount') || nums.find(([c]) => c.t === 'Taxable') || nums.find(([c]) => c.t === 'Total pcs' || c.t === 'Total kg') || nums[0];
    const st = view.cols.findIndex((c) => c.t === 'Status');
    return { title: words[0], subtitle: words.slice(1).join(' · '), right: text(big[1], big[0]), rightSub: TITLE[big[0].t] || big[0].t,
      meta: [nums.filter((x) => x !== big && x[1]).map(([c, x]) => `${TITLE[c.t] || c.t} ${text(x, c)}`).join('  ·  ')].filter(Boolean).map((x) => ({ text: x, lines: 4 })), badges: st >= 0 ? [<Badge key="s" tone={r.tone} text={r.c[st]} />] : [] };
  };
}

// the five numbers on top, for the open tab
function cardsOf(group, view, d) {
  const plural = (x, w) => `${nf(x)} ${w}${x === 1 ? '' : 's'}`;
  if (group === 'orders') {
    const l = d.orders; const left = sum(l, (r) => (r.status === 'CLOSED' ? 0 : Math.max(r.free_pcs - r.free_given, 0)));
    return [['clipboard-list-outline', COLORS.info, nf(new Set(l.map((r) => r.order_id)).size), 'Orders', `from ${plural(new Set(l.map((r) => r.customer_id)).size, 'customer')}`],
      ['package-variant-closed', COLORS.primary, nf(sum(l, (r) => r.paid_pcs)), 'Packets ordered', 'without free packets'],
      ['gift-outline', COLORS.ok, nf(sum(l, (r) => r.free_pcs)), 'Free packets', `${nf(sum(l, (r) => r.free_given))} given`],
      ['clock-outline', COLORS.warn, nf(left), 'Free still to give', 'not invoiced yet']];
  }
  const inv = group === 'invoices' ? d.invoices.filter((i) => !!(d.customers.find((c) => c.id === i.customer_id) || {}).gstin === (view === 'b2b')) : d.invoices;
  const without = sum(inv, (i) => i.sub_total); const bill = sum(inv, (i) => i.total_amount);
  if (group === 'invoices') {
    return [['file-document-outline', COLORS.info, nf(inv.length), 'Invoices', `to ${plural(new Set(inv.map((i) => i.customer_id)).size, 'customer')}`], ['cash', COLORS.textSoft, money(without), 'Without GST', 'taxable value'],
      ['percent-outline', COLORS.warn, money(sum(inv, (i) => i.cgst_amount + i.sgst_amount + i.igst_amount)), 'GST', 'CGST + SGST + IGST'], ['cash-check', COLORS.ok, money(bill), 'Bill amount', 'with GST']];
  }
  const l = d.rows; const free = sum(l, (r) => r.free_pcs);
  return [['account-group-outline', COLORS.info, nf(new Set(l.map((r) => r.customer_id)).size), 'Customers', 'bought in this period'], ['package-variant-closed', COLORS.primary, nf(sum(l, (r) => r.paid_pcs)), 'Packets sold', 'without free packets'],
    ['gift-outline', COLORS.ok, nf(free), 'Free packets', `worth ${money(sum(l, (r) => r.free_value))}`], ['scale', COLORS.warn, `${nf(r3(sum(l, (r) => kg(r.paid_pcs + r.free_pcs, r.weight_grams))))} kg`, 'Weight', 'sold + free'],
    group === 'free' ? null : ['cash', COLORS.ok, money(sum(l, (r) => r.taxable)), 'Sales', 'without GST']].filter(Boolean);
}

// search: orders and products look at every name, the customer and invoice lists at the customer (and the invoice number)
function narrow(d, q, group) {
  const orders = d.orders || [];
  const t = q.trim().toLowerCase();
  if (!t) return { ...d, orders };
  const C = new Map(d.customers.map((c) => [c.id, c.customer_name]));
  const hit = (...x) => x.some((y) => String(y || '').toLowerCase().includes(t));
  const byName = group === 'customers' || group === 'invoices';
  return { ...d, customers: d.customers.map((c) => (hit(c.customer_name) ? c : { ...c, returned_pcs: 0, returned_kg: 0 })),
    orders: orders.filter((r) => hit(C.get(r.customer_id), r.order_no, r.product_name, r.sku_code)),
    rows: d.rows.filter((r) => hit(C.get(r.customer_id), ...(byName ? [] : [r.product_name, r.sku_code]))),
    invoices: d.invoices.filter((i) => hit(C.get(i.customer_id), group === 'invoices' && i.invoice_no)) };
}

const periods = () => {
  const x = new Date(); const y = x.getFullYear(); const m = x.getMonth(); const fy = m >= 3 ? y : y - 1;
  return [['Today', ymd(x), ymd(x)], ['This month', ymd(new Date(y, m, 1)), ymd(x)], ['Last month', ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))], ['This year', `${fy}-04-01`, ymd(x)]];   // year = April to March
};

export default function CustomerSalesReport() {
  const { toast } = useUi();
  const { isPhone, isWide, contentWidth, width, pad } = useLayout();
  const roomy = (isWide ? contentWidth : width) >= 1000;
  const quick = periods();
  const [from, setFrom] = useState(quick[1][1]);
  const [to, setTo] = useState(quick[1][2]);
  const [customerId, setCustomerId] = useState('');
  const [group, setGroup] = useState('orders');
  const [picked, setPicked] = useState({});        // open view of every tab
  const [withFree, setWithFree] = useState(false);
  const [search, setSearch] = useState('');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!isDate(from) || !isDate(to)) return undefined;
    let live = true;   // a slow answer of older dates never replaces a newer one
    setLoading(true);
    api.get('/sales/report/customer-sales', { params: { from, to, customer_id: customerId || undefined } })
      .then((r) => { if (live) { setD(r.data.data); setError(''); } })
      .catch((e) => { if (live) { setD(null); setError(errMsg(e)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [from, to, customerId, tick]);

  const G = GROUPS.find((g) => g.key === group);
  const key = picked[group] || G.views[0][0];
  const shown = useMemo(() => (d ? narrow(d, search, group) : null), [d, search, group]);
  const view = useMemo(() => (shown ? buildTabs(shown, withFree).find((t) => t.key === key) : null), [shown, withFree, key]);
  const rows = useMemo(() => (view ? view.rows.filter((r) => !r.b).map((r, i) => ({ ...r, id: i })) : []), [view]);
  const last = view && view.rows[view.rows.length - 1];
  const columns = useMemo(() => (view ? columnsOf(view) : []), [view]);
  const customers = [{ value: '', label: 'All customers' }, ...((d && d.customers) || []).map((c) => ({ value: c.id, label: c.customer_name }))];

  const excel = () => {
    const tabs = d ? buildTabs(d, withFree) : [];
    if (!tabs.some((t) => t.rows.length)) { toast('Nothing to download in this period'); return; }
    downloadXlsx(`Customer sales ${dmy(d.from)} to ${dmy(d.to)}`, tabs.map((t) => ({
      name: t.label, head: t.cols.map((c) => (c.k === 'money' ? `${c.t} (Rs)` : c.t)), rows: t.rows.map((r) => r.c), boldRows: t.rows.map((r) => !!r.b), fit: true,
    })));
  };

  const field = (label, node, w) => <View key={label} style={roomy ? { width: w } : { flexGrow: 1, flexBasis: label === 'Customer' ? '100%' : 130 }}><Text style={s.label}>{label}</Text><View style={s.field}>{node}</View></View>;
  const filters = (
    <View style={s.filters}>
      {field('From', <DateField label="" value={from} onChangeText={setFrom} max={to || undefined} />, 170)}
      {field('To', <DateField label="" value={to} onChangeText={setTo} min={from || undefined} />, 170)}
      {field('Customer', <SelectField label="" value={customerId} options={customers} onChange={setCustomerId} />, 260)}
      <FilterChips style={{ flexShrink: 1, marginBottom: roomy ? 2 : 0 }} value={(quick.find((x) => x[1] === from && x[2] === to) || [])[0]} onChange={(v) => { const x = quick.find((y) => y[0] === v); setFrom(x[1]); setTo(x[2]); }} options={quick.map((x) => ({ value: x[0], label: x[0] }))} />
    </View>
  );
  const header = !shown ? null : (
    <View>
      {isPhone && filters}
      <ScrollView horizontal={!roomy} showsHorizontalScrollIndicator={false} contentContainerStyle={roomy && { flex: 1 }} style={{ flexGrow: 0, marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', gap: 12, flex: roomy ? 1 : undefined }}>
          {cardsOf(group, key, shown).map(([icon, color, value, label, hint]) => <View key={label} style={roomy ? { flex: 1 } : { width: 172 }}><StatCard compact={!roomy} icon={icon} color={color} value={value} label={label} hint={hint} /></View>)}
        </View>
      </ScrollView>
    </View>
  );
  const bar = (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
      {G.views.length > 1 && <FilterChips value={key} onChange={(v) => setPicked((p) => ({ ...p, [group]: v }))} options={G.views.map(([value, label]) => ({ value, label, count: group === 'invoices' && shown ? shown.invoices.filter((i) => !!(shown.customers.find((c) => c.id === i.customer_id) || {}).gstin === (value === 'b2b')).length : undefined }))} />}
      {key === 'kg' && (
        <Pressable onPress={() => setWithFree(!withFree)} accessibilityRole="checkbox" accessibilityState={{ checked: withFree }} style={s.check}>
          <MCI name={withFree ? 'checkbox-marked' : 'checkbox-blank-outline'} size={20} color={withFree ? COLORS.primary : COLORS.grey} /><Text style={s.checkT}>Add free packets</Text>
        </Pressable>
      )}
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="chart-box-outline" title="Customer Sales" desc={G.desc} search={search} onSearch={setSearch} placeholder={group === 'customers' ? 'Search customer' : group === 'invoices' ? 'Search customer / invoice' : 'Search customer / product'}
        actions={Platform.OS === 'web' ? (
          <Pressable onPress={excel} accessibilityRole="button" accessibilityLabel="Download full Excel" style={({ hovered }) => [s.btn, hovered && { opacity: 0.9 }]}>
            <MCI name="file-excel-outline" size={18} color="#fff" /><Text style={s.btnT}>{isPhone ? 'Excel' : 'Full report Excel'}</Text>
          </Pressable>
        ) : null}>
        {!isPhone && <View style={{ marginTop: 16 }}>{filters}</View>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={{ flexGrow: 1 }}>
          {GROUPS.map((g) => {
            const on = g.key === group;
            return (
              <Pressable key={g.key} onPress={() => setGroup(g.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={g.icon} size={17} color={on ? COLORS.primary : COLORS.grey} /><Text style={[s.tabT, on && { color: COLORS.primary }]}>{g.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </PageToolbar>

      {!view && isPhone && <View style={{ paddingHorizontal: pad, paddingTop: 12 }}>{filters}</View>}
      {error ? <EmptyView error={error} onRetry={() => setTick((x) => x + 1)} /> : !view ? <LoadingView /> : (
        <View style={{ flex: 1, opacity: loading ? 0.55 : 1 }}>
          <DataTable key={key} paginate grid pageScroll header={header} barLeft={bar} columns={columns} data={rows} totalRow={last && last.b ? last : null} noun={NOUN[key]} card={cardOf(view)}
            exportTitle={`${G.label} ${dmy(d.from)} to ${dmy(d.to)}`} onRefresh={() => setTick((x) => x + 1)} refreshing={false}
            emptyIcon={G.icon} emptyTitle={search ? 'Nothing found' : group === 'orders' ? 'No orders in this period' : 'No sales in this period'} emptyMessage={search ? 'Try another name.' : 'Choose other dates above.'} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, marginBottom: 4 },
  label: { fontSize: 12.5, fontWeight: '700', color: COLORS.grey, marginBottom: 4 },
  field: { height: 58, overflow: 'hidden', justifyContent: 'flex-start' },
  btn: { height: 40, paddingHorizontal: 15, marginLeft: 10, borderRadius: 10, backgroundColor: COLORS.ok, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontWeight: '800', fontSize: 13.5, marginLeft: 7 },
  tabs: { marginTop: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border, flexGrow: 0 },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, height: 42, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: COLORS.primary },
  tabT: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  soft: { fontSize: 13.5, fontWeight: '600', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
  sno: { fontSize: 13.5, fontWeight: '600', color: COLORS.grey, fontVariant: ['tabular-nums'] },
  num: { fontSize: 14.5, fontWeight: '700', textAlign: 'right', fontVariant: ['tabular-nums'] },
  big: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  pack: { backgroundColor: COLORS.greyBg, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 4 },
  packT: { fontSize: 12.5, fontWeight: '800', color: COLORS.textSoft },
  check: { flexDirection: 'row', alignItems: 'center', height: 34, marginLeft: 6 },
  checkT: { marginLeft: 6, fontSize: 13, fontWeight: '700', color: COLORS.textSoft },
});
