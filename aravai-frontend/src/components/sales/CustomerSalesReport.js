import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Platform, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import DateField from '../DateField';
import SelectField from '../SelectField';
import FilterChips from '../FilterChips';
import EmptyView from '../EmptyView';
import OrdersFreeView from './OrdersFreeView';
import { downloadXlsx } from '../../xlsx';
import { salesStatusOf } from '../../sales';
import { COLORS, FONT, money } from '../../theme';

// Customer-wise sales (posted invoices). Every tab on the screen is one tab at the bottom of the Excel file: both come from buildTabs().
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
    l.forEach((r) => orderRows.push({ c: [name(r.customer_id), r.order_no, dmy(r.order_date), r.product_name, sizeName(r.weight_grams), ...orderCells([r]), salesStatusOf('order', r.status).label] }));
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

const show = (v, k) => (typeof v !== 'number' ? v : k === 'money' ? money(v) : v === 0 ? '-' : v.toLocaleString('en-IN', { maximumFractionDigits: 3 }));
const widthOf = (c) => (c.k ? (c.k === 'money' ? 126 : 96) : { Customer: 210, Product: 180, GSTIN: 164, Invoice: 140, SKU: 150, Rank: 64, Order: 150, Status: 140 }[c.t] || 104);

function Table({ tab }) {
  const cell = (c, i, v, head, bold) => (
    <View key={i} style={{ width: widthOf(c), flexGrow: c.k ? 0 : 1, paddingHorizontal: 10, justifyContent: 'center' }}>
      <Text style={[head ? s.th : s.td, bold && s.bold, { textAlign: c.k ? 'right' : 'left' }]} numberOfLines={2}>{v}</Text>
    </View>
  );
  return (
    <ScrollView horizontal style={s.table} contentContainerStyle={{ flexGrow: 1 }}>
      <View style={{ flexGrow: 1, minWidth: tab.cols.reduce((a, c) => a + widthOf(c), 0) }}>
        <View style={[s.tr, s.head]}>{tab.cols.map((c, i) => cell(c, i, c.t, true))}</View>
        {tab.rows.map((r, j) => (
          <View key={j} style={[s.tr, j % 2 === 1 && s.alt, r.b && s.total]}>{tab.cols.map((c, i) => cell(c, i, show(r.c[i], c.k), false, r.b))}</View>
        ))}
        {!tab.rows.length && <Text style={s.none}>Nothing in this period</Text>}
      </View>
    </ScrollView>
  );
}

export default function CustomerSalesReport() {
  const { toast } = useUi();
  const { pad, isWide } = useLayout();
  const now = new Date();
  const [from, setFrom] = useState(ymd(new Date(now.getFullYear(), now.getMonth(), 1)));
  const [to, setTo] = useState(ymd(now));
  const [customerId, setCustomerId] = useState('');
  const [tab, setTab] = useState('orders');
  const [withFree, setWithFree] = useState(false);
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

  const tabs = useMemo(() => (d ? buildTabs(d, withFree) : []), [d, withFree]);
  const now2 = tabs.find((t) => t.key === tab);
  const customers = [{ value: '', label: 'All customers' }, ...((d && d.customers) || []).map((c) => ({ value: c.id, label: c.customer_name }))];
  const web = Platform.OS === 'web';

  const excel = () => {
    if (!d || !tabs.some((t) => t.rows.length)) { toast('Nothing to download in this period'); return; }
    downloadXlsx(`Customer sales ${dmy(d.from)} to ${dmy(d.to)}`, tabs.map((t) => ({
      name: t.label, head: t.cols.map((c) => (c.k === 'money' ? `${c.t} (Rs)` : c.t)), rows: t.rows.map((r) => r.c), boldRows: t.rows.map((r) => !!r.b), fit: true,
    })));
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: COLORS.bg }} contentContainerStyle={{ padding: pad, paddingBottom: 48 }}>
      <View style={[s.filters, isWide && { flexDirection: 'row', alignItems: 'flex-start' }]}>
        <View style={isWide ? s.f1 : null}><DateField floating label="From" value={from} onChangeText={setFrom} /></View>
        <View style={isWide ? s.f1 : null}><DateField floating label="To" value={to} onChangeText={setTo} min={from || undefined} /></View>
        <View style={isWide ? [s.f1, { flex: 1.8 }] : null}><SelectField label="Customer" value={customerId} options={customers} onChange={setCustomerId} /></View>
        {web && (
          <Pressable onPress={excel} accessibilityRole="button" accessibilityLabel="Download Excel" style={({ hovered }) => [s.btn, hovered && { opacity: 0.9 }]}>
            <MCI name="file-excel-outline" size={20} color="#fff" /><Text style={s.btnT}>Excel (all tabs)</Text>
          </Pressable>
        )}
      </View>
      <FilterChips value={tab} onChange={setTab} options={(tabs.length ? tabs : [{ key: 'orders', label: 'Orders + free' }]).map((t) => ({ value: t.key, label: t.label }))} />
      {tab === 'kg' && (
        <FilterChips value={withFree} onChange={setWithFree} options={[{ value: false, label: 'Sold only' }, { value: true, label: 'Sold + free' }]} />
      )}
      {loading && <ActivityIndicator color={COLORS.primary} style={{ margin: 12 }} />}
      {error ? <EmptyView error={error} onRetry={() => setTick((x) => x + 1)} /> : now2 && tab === 'orders' ? <OrdersFreeView orders={d.orders || []} customers={d.customers} /> : now2 ? <Table tab={now2} /> : null}
      {!!d && <Text style={s.note}>{tab === 'orders' ? 'By order date, also orders not invoiced yet. Rejected and cancelled orders are left out. Free given = already invoiced.' : tab === 'b2b' ? 'Customers with a GSTIN.' : tab === 'b2c' ? 'Customers without a GSTIN.' : tab === 'cust' ? 'From posted invoices. Returned kg is shown separately and is not taken off the sales.' : 'From posted invoices. Stall sales are in Stall Reports.'}</Text>}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  filters: { backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 14, marginBottom: 8 },
  f1: { flex: 1, marginRight: 12, fontFamily: FONT.body },
  btn: { height: 50, marginTop: 6, paddingHorizontal: 18, borderRadius: 10, backgroundColor: COLORS.ok, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnT: { color: '#fff', fontWeight: '800', marginLeft: 8 },
  table: { marginTop: 8, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: COLORS.surface, flexGrow: 0 },
  tr: { flexDirection: 'row', minHeight: 42, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  head: { backgroundColor: COLORS.ink2 },
  alt: { backgroundColor: COLORS.surface2 },
  total: { backgroundColor: COLORS.primarySoft },
  th: { color: COLORS.inkText, fontWeight: '700', fontSize: 12.5 },
  td: { color: COLORS.text, fontWeight: '600', fontSize: 13.5, fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '800' },
  none: { padding: 24, textAlign: 'center', color: COLORS.grey, fontWeight: '600' },
  note: { marginTop: 10, fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
});
