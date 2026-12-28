import React, { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import FormRow from '../../components/FormRow';
import StatCard from '../../components/StatCard';
import DateField from '../../components/DateField';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { rangeFor, n } from '../../stall';
import { COLORS, SHADOW, fmt, money } from '../../theme';
import { figuresOf, hasProfit, moneyOrDash, pctOrDash } from '../../profit';
import LocationAnalytics from '../../components/stall/LocationAnalytics';
import { ActionBtn } from '../../components/DetailLayout';
import { downloadXlsx } from '../../xlsx';
import { useUi } from '../../ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d) => { const x = String(d || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? `${Number(x.slice(8))} ${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(d || ''); };
const monthLabel = (m) => { const x = String(m || '').slice(0, 7); return /^\d{4}-\d{2}$/.test(x) ? `${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(m || ''); };
// profit columns of one row: as the API sent them (null = not sent, shown as —)
const profitOfRow = (r) => { const f = figuresOf(r); return { p_cost: f.cost, p_profit: f.profit, p_margin: f.margin }; };
const pct = (a, b) => (n(b) > 0 ? Math.round((n(a) / n(b)) * 100) : 0);

const TABS = [
  // { value: 'daily', label: 'Daily' },
  // { value: 'monthly', label: 'Monthly' },
  { value: 'products', label: 'Product-wise' },
  { value: 'stalls', label: 'Stall-wise' },
  { value: 'stallprod', label: 'Stall · Product' },
  { value: 'locations', label: 'Location-wise' },
  { value: 'locprod', label: 'Location · Product' },
];

// Excel with every report as its own tab at the bottom
function stallSheets(d) {
  const day = (x) => String(x || '').slice(0, 10).split('-').reverse().join('-');
  const nums = (r) => [n(r.issued), n(r.sold), n(r.returned), Math.max(0, n(r.issued) - n(r.sold) - n(r.returned)), pct(r.sold, r.issued), n(r.sales_amount ?? r.amount)];
  const H = ['Taken pcs', 'Sold pcs', 'Returned pcs', 'At stall pcs', 'Sold %', 'Sales (Rs)'];
  const best = (l) => [...l].sort((a, b) => n(b.sold) - n(a.sold));
  const total = (l, blanks) => ['Total', ...Array(blanks).fill(''), ...nums(l.reduce((a, r) => ({ issued: a.issued + n(r.issued), sold: a.sold + n(r.sold), returned: a.returned + n(r.returned), amount: a.amount + n(r.sales_amount ?? r.amount) }), { issued: 0, sold: 0, returned: 0, amount: 0 }))];
  const sheet = (name, list, first, f) => ({ name, fit: true, head: [...first, ...H], rows: [...list.map((r, i) => [...f(r, i), ...nums(r)]), total(list, first.length - 1)], boldRows: [...list.map(() => false), true] });
  return [
    sheet('Best place', best(d.location_wise_sales || []), ['Rank', 'Place', 'Stalls'], (r, i) => [i + 1, r.location, n(r.stalls)]),
    sheet('Best product', best(d.product_wise_sales || []), ['Rank', 'Product', 'Pack'], (r, i) => [i + 1, r.product_name, r.packing_size_label]),
    sheet('Place - Product', d.location_product_wise || [], ['Place', 'Product', 'Pack'], (r) => [r.location, r.product_name, r.packing_size_label]),
    sheet('Stall', d.stall_wise_sales || [], ['Stall no', 'Stall', 'Company', 'Place', 'Date'], (r) => [r.stall_no, r.stall_name, r.company_name, r.location, day(r.stall_date)]),
    sheet('Stall - Product', d.stall_product_wise || [], ['Stall no', 'Stall', 'Place', 'Date', 'Product', 'Pack'], (r) => [r.stall_no, r.stall_name, r.location, day(r.stall_date), r.product_name, r.packing_size_label]),
  ];
}

/* ---------- top: "where did the packets go?" ---------- */
function PacketsCard({ t }) {
  const parts = [
    { label: 'Sold', value: t.sold, color: COLORS.green, icon: 'cart-arrow-up' },
    { label: 'Returned', value: t.returned, color: COLORS.accent, icon: 'keyboard-return' },
    { label: 'Still at stalls', value: t.left, color: COLORS.info, icon: 'storefront-outline' },
  ];
  const base = Math.max(t.issued, t.sold + t.returned + t.left, 1);
  return (
    <View style={[s.card, SHADOW.sm]}>
      <Text style={s.cardK}>PACKETS</Text>
      <View style={s.bigLine}>
        <Text style={s.big}>{fmt(t.issued)}</Text>
        <Text style={s.bigSub}>packets issued to stalls</Text>
      </View>
      <View style={s.split}>
        {parts.map((p) => (p.value > 0 ? <View key={p.label} style={{ width: `${(p.value / base) * 100}%`, backgroundColor: p.color }} /> : null))}
      </View>
      <View style={s.parts}>
        {parts.map((p) => (
          <View key={p.label} style={s.part}>
            <View style={[s.partIcon, { backgroundColor: `${p.color}18` }]}><MCI name={p.icon} size={16} color={p.color} /></View>
            <View>
              <Text style={s.partV}>{fmt(p.value)} <Text style={s.partP}>{`${pct(p.value, t.issued)}%`}</Text></Text>
              <Text style={s.partL}>{p.label}</Text>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

/* ---------- top: money ---------- */
function MoneyCard({ sales, paid, balance }) {
  const got = pct(paid, sales);
  return (
    <View style={[s.card, SHADOW.sm]}>
      <Text style={s.cardK}>MONEY</Text>
      <View style={s.bigLine}>
        <Text style={s.big}>{money(sales)}</Text>
        <Text style={s.bigSub}>sales at stalls</Text>
      </View>
      <View style={s.split}><View style={{ width: `${Math.min(100, got)}%`, backgroundColor: COLORS.ok }} /></View>
      <View style={s.parts}>
        <View style={s.part}>
          <View style={[s.partIcon, { backgroundColor: COLORS.okBg }]}><MCI name="cash-check" size={16} color={COLORS.ok} /></View>
          <View><Text style={s.partV}>{money(paid)} <Text style={s.partP}>{`${got}%`}</Text></Text><Text style={s.partL}>Received</Text></View>
        </View>
        <View style={s.part}>
          <View style={[s.partIcon, { backgroundColor: balance > 0 ? COLORS.dangerBg : COLORS.okBg }]}><MCI name="cash-clock" size={16} color={balance > 0 ? COLORS.danger : COLORS.ok} /></View>
          <View><Text style={[s.partV, balance > 0 && { color: COLORS.danger }]}>{money(balance)}</Text><Text style={s.partL}>Balance to collect</Text></View>
        </View>
      </View>
    </View>
  );
}

/* ---------- top: stall money & profit (every figure comes from the API; nothing is worked out here) ---------- */
function ProfitSummary({ fig, paid, balance, wide }) {
  const loss = fig.profit !== null && fig.profit < 0;
  const tone = fig.profit === null ? COLORS.grey : loss ? COLORS.danger : COLORS.ok;
  const tiles = [
    { icon: 'storefront-outline', color: COLORS.primary, label: 'Stall Sales Revenue', value: moneyOrDash(money, fig.revenue) },
    { icon: 'package-variant-closed', color: COLORS.accentDeep, label: 'Stall Product Cost', value: moneyOrDash(money, fig.cost) },
    { icon: loss ? 'trending-down' : 'finance', color: tone, label: loss ? 'Stall Loss' : 'Stall Profit', value: moneyOrDash(money, fig.profit) },
    { icon: 'percent-outline', color: tone, label: 'Profit Margin', value: pctOrDash(fig.margin) },
    { icon: 'cash-check', color: COLORS.ok, label: 'Amount Received', value: money(paid) },
    { icon: 'cash-clock', color: balance > 0 ? COLORS.danger : COLORS.ok, label: 'Balance to Collect', value: money(balance) },
  ];
  return (
    <View style={s.profitWrap}>
      <View style={s.profitHead}>
        <View style={s.profitIcon}><MCI name="storefront-outline" size={17} color={COLORS.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.profitTitle}>Stall Money & Profit</Text>
          <Text style={s.profitSub}>Sales, product cost and profit of the packets sold at stalls</Text>
        </View>
      </View>
      {!hasProfit(fig) && (
        <View style={s.profitNote}>
          <MCI name="information-outline" size={16} color={COLORS.info} />
          <Text style={s.profitNoteT}>Cost and profit were not returned by the server for this period.</Text>
        </View>
      )}
      <View style={s.tiles}>
        {tiles.map((t) => (
          <View key={t.label} style={{ width: wide ? '33.33%' : '50%', padding: 6 }}>
            <StatCard compact={!wide} icon={t.icon} color={t.color} label={t.label} value={t.value} />
          </View>
        ))}
      </View>
    </View>
  );
}

/* ---------- table cell: sold % with a small bar ---------- */
function SoldPct({ sold, issued }) {
  if (!n(issued)) return <Text style={s.dim}>—</Text>;
  const p = pct(sold, issued);
  const color = p >= 75 ? COLORS.ok : p >= 40 ? COLORS.accentDeep : COLORS.danger;
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <Text style={[s.pctT, { color }]}>{`${p}%`}</Text>
      <View style={s.mini}><View style={{ width: `${Math.min(100, p)}%`, height: 4, backgroundColor: color, borderRadius: 2 }} /></View>
    </View>
  );
}

// Stall reports: two summary cards (packets, money) and one table for the chosen view (day / month / product / stall).
export default function StallReportsScreen({ navigation }) {
  const { isWide, contentWidth, width, pad } = useLayout();
  const [tab, setTab] = useState('products');
  const [custom, setCustom] = useState(() => rangeFor('month')); // opens on the current month
  const [d, setD] = useState(null);
  const { toast } = useUi();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const range = useMemo(() => rangeFor('custom', custom), [custom]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setD((await api.get('/stalls/reports/summary', { params: { from: range.from, to: range.to } })).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, [range.from, range.to]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const isLoc = tab === 'locations' || tab === 'locprod';
  const perItem = tab === 'products' || tab === 'stalls' || tab === 'stallprod' || isLoc;   // "still at stall" only makes sense per product / stall / location
  const rows = useMemo(() => {
    if (!d) return [];
    const left = (r) => (perItem ? Math.max(0, n(r.issued) - n(r.sold) - n(r.returned)) : 0);
    const src = tab === 'products' ? d.product_wise_sales : tab === 'stalls' ? d.stall_wise_sales : tab === 'stallprod' ? d.stall_product_wise : tab === 'locations' ? d.location_wise_sales : tab === 'locprod' ? d.location_product_wise : d[tab];
    return (src || []).map((r, i) => ({ ...r, _k: `${tab}-${r.date || r.month || ''}${r.location || ''}-${r.packing_rate_id || r.id || i}-${i}`, sales: n(r.sales_amount ?? r.amount), left: left(r), ...profitOfRow(r) }));
  }, [d, tab, perItem]);

  const T = d?.totals || {};
  const t = { issued: n(T.total_issued_packets), sold: n(T.total_sold_packets), returned: n(T.total_returned_packets) };
  t.left = Math.max(0, t.issued - t.sold - t.returned);
  const sales = n(T.total_sales_amount);
  const paid = n(T.total_paid_amount);
  const balance = n(T.total_balance_amount);
  const fig = figuresOf(T);
  if (fig.revenue === null) fig.revenue = sales;   // revenue is the existing total_sales_amount

  const name = {
    daily: { title: 'Date', render: (r) => <CellMain title={dayLabel(r.date)} icon="calendar-today" />, sort: (r) => String(r.date) },
    monthly: { title: 'Month', render: (r) => <CellMain title={monthLabel(r.month)} icon="calendar-month-outline" />, sort: (r) => String(r.month) },
    products: { title: 'Product · Pack', render: (r) => <CellMain title={r.product_name} sub={r.packing_size_label} letter={String(r.product_name || '?').trim().charAt(0).toUpperCase()} />, sort: (r) => r.product_name },
    locations: { title: 'Location', render: (r) => <CellMain title={r.location} sub={`${n(r.stalls)} stall${n(r.stalls) === 1 ? '' : 's'}`} icon="map-marker-outline" />, sort: (r) => String(r.location) },
    locprod: { title: 'Location · Product', render: (r) => <CellMain title={`${r.product_name} ${r.packing_size_label || ''}`.trim()} sub={r.location} icon="map-marker-outline" />, sort: (r) => `${r.location} ${r.product_name}` },
    stallprod: { title: 'Stall · Product', render: (r) => <CellMain title={`${r.product_name} ${r.packing_size_label || ''}`.trim()} sub={[r.stall_name || r.stall_no, r.location, r.stall_date && dayLabel(r.stall_date)].filter(Boolean).join(' · ')} icon="storefront-outline" />, sort: (r) => `${r.stall_no} ${r.product_name}` },
    stalls: { title: 'Stall', render: (r) => <CellMain title={r.stall_name || r.stall_no} sub={[r.stall_no, r.stall_date && dayLabel(r.stall_date)].filter(Boolean).join(' · ')} icon="storefront-outline" />, sort: (r) => String(r.stall_date || '') },
  }[tab];
  const num = (key, title, color, extra = {}) => ({ key, title, flex: 0.8, align: 'right', mono: true, render: (r) => fmt(r[key]), sort: (r) => n(r[key]), color: color ? () => color : undefined, ...extra });
  const columns = [
    { key: 'name', flex: 2, ...name },
    ...(isLoc ? [num('stalls', 'Stalls')] : []),
    num('issued', 'Issued', null, { strong: true }),
    num('sold', 'Sold', COLORS.green),
    num('returned', 'Returned', COLORS.accentDeep),
    ...(perItem ? [num('left', 'At stall', COLORS.info)] : []),
    { key: 'pct', title: 'Sold %', flex: 0.8, align: 'right', render: (r) => <SoldPct sold={r.sold} issued={r.issued} />, sort: (r) => pct(r.sold, r.issued) },
    { key: 'sales', title: 'Sales', flex: 1, align: 'right', strong: true, mono: true, render: (r) => money(r.sales), sort: (r) => r.sales },
    { key: 'p_cost', title: 'Cost', flex: 1, align: 'right', mono: true, optional: true, render: (r) => (r.p_cost === null ? null : money(r.p_cost)), sort: (r) => n(r.p_cost) },
    { key: 'p_profit', title: 'Profit', flex: 1, align: 'right', strong: true, mono: true, render: (r) => (r.p_profit === null ? null : money(r.p_profit)), sort: (r) => n(r.p_profit), color: (r) => (r.p_profit < 0 ? COLORS.danger : COLORS.ok) },
    { key: 'p_margin', title: 'Margin', flex: 0.7, align: 'right', mono: true, optional: true, render: (r) => (r.p_margin === null ? null : pctOrDash(r.p_margin)), sort: (r) => n(r.p_margin), color: (r) => (r.p_profit < 0 ? COLORS.danger : COLORS.ok) },
    ...(tab === 'stalls' ? [{ key: 'balance', title: 'Balance', flex: 1, align: 'right', mono: true, render: (r) => money(r.balance), sort: (r) => n(r.balance), color: (r) => (n(r.balance) > 0 ? COLORS.danger : COLORS.ok) }] : []),
  ];

  const shown = tab === 'stallprod' ? columns.filter((c) => !c.key.startsWith('p_')) : columns;   // cost and profit are not split per stall + product
  const room = isWide ? contentWidth : width;
  const header = d ? (
    <View style={[s.top, room >= 900 && { flexDirection: 'row' }]}>
      <View style={room >= 900 ? { flex: 1.2, marginRight: 12 } : { marginBottom: 12 }}><PacketsCard t={t} /></View>
      <View style={room >= 900 ? { flex: 1 } : { marginBottom: 4 }}><MoneyCard sales={sales} paid={paid} balance={balance} /></View>
    </View>
  ) : null;
  const headerAll = d ? (isLoc
    ? <LocationAnalytics locations={d.location_wise_sales || []} rows={d.location_product_wise || []} wide={room >= 700} view={tab} />
    : (<View>{header}<ProfitSummary fig={fig} paid={paid} balance={balance} wide={room >= 700} /></View>)) : null;

  // Location tabs: the analytics is long, so the whole page scrolls (analytics first, then the table in a fixed-height box)
  const wrapLoc = (table) => (isLoc ? (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 14, paddingBottom: 40 }}>
      {headerAll}
      <View style={{ height: 560, marginTop: 16, marginHorizontal: -pad }}>{table}</View>
    </ScrollView>
  ) : table);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="chart-box-outline" title="Stall Reports" desc="Packets sent to stalls, what was sold or came back, and the money"
        actions={Platform.OS === 'web' && d ? <ActionBtn icon="file-excel-outline" label="Excel (all tabs)" outline
          onPress={() => ((d.stall_wise_sales || []).length ? downloadXlsx(`Stall report ${range.from} to ${range.to}`, stallSheets(d)) : toast('Nothing to download in this period'))} /> : null}>
        <View style={{ marginTop: 12 }}><FormRow>
            <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
            <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
          </FormRow></View>
        <FilterChips value={tab} onChange={setTab} options={TABS} />
      </PageToolbar>
      {wrapLoc(
      <DataTable columns={shown} data={rows} keyExtractor={(r) => r._k} header={isLoc ? null : headerAll}
        loading={!d && !error} error={error} onRetry={load} refreshing={loading} onRefresh={load}
        noun={tab === 'daily' ? 'day' : tab === 'monthly' ? 'month' : tab === 'products' ? 'pack size' : tab === 'locations' ? 'location' : tab === 'locprod' ? 'location product' : tab === 'stallprod' ? 'stall product' : 'stall'}
        emptyIcon="chart-box-outline" emptyTitle="No stall data" emptyMessage="Nothing was issued, sold or returned in this period. Try a wider date range."
        onRowPress={tab === 'stalls' || tab === 'stallprod' ? (r) => r.id && navigation.navigate('StallDetail', { id: r.id }) : undefined}
        card={(r) => ({
          ...(tab === 'products' ? { letter: String(r.product_name || '?').trim().charAt(0).toUpperCase() } : { icon: tab === 'stalls' || tab === 'stallprod' ? 'storefront-outline' : isLoc ? 'map-marker-outline' : 'calendar-today' }),
          title: tab === 'daily' ? dayLabel(r.date) : tab === 'monthly' ? monthLabel(r.month) : tab === 'products' ? `${r.product_name} · ${r.packing_size_label || ''}` : tab === 'locations' ? r.location : tab === 'locprod' ? `${r.location} · ${r.product_name} ${r.packing_size_label || ''}` : tab === 'stallprod' ? `${r.stall_name || r.stall_no} · ${r.product_name} ${r.packing_size_label || ''}` : (r.stall_name || r.stall_no),
          subtitle: n(r.issued) ? `${pct(r.sold, r.issued)}% sold` : undefined,
          right: money(r.sales), rightSub: tab === 'stalls' && n(r.balance) > 0 ? `Balance ${money(r.balance)}` : undefined,
          meta: [...(tab === 'stallprod' ? [] : [{ icon: 'cash-multiple', text: `Cost ${moneyOrDash(money, r.p_cost)}  ·  Profit ${moneyOrDash(money, r.p_profit)}  ·  Margin ${pctOrDash(r.p_margin)}` }]), { icon: 'package-variant-closed', text: `Issued ${fmt(r.issued)}  ·  Sold ${fmt(r.sold)}  ·  Returned ${fmt(r.returned)}${perItem ? `  ·  At stall ${fmt(r.left)}` : ''}` }],
        })} />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  top: { marginBottom: 14 },
  profitWrap: { marginBottom: 14 },
  profitHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  profitIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  profitTitle: { fontSize: 16, fontWeight: '800', color: COLORS.text, letterSpacing: -0.2 },
  profitSub: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  profitNote: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.infoBg, borderRadius: 10, borderWidth: 1, borderColor: '#C9D8F8', paddingHorizontal: 12, paddingVertical: 8, marginBottom: 6 },
  profitNoteT: { flex: 1, marginLeft: 8, fontSize: 12.5, color: COLORS.textSoft, fontWeight: '500' },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, padding: 18, flex: 1 },
  cardK: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: COLORS.grey },
  bigLine: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', marginTop: 6, marginBottom: 12 },
  big: { fontSize: 28, fontWeight: '800', color: COLORS.text, marginRight: 8, fontVariant: ['tabular-nums'] },
  bigSub: { fontSize: 13, fontWeight: '600', color: COLORS.grey },
  split: { flexDirection: 'row', height: 10, borderRadius: 5, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  parts: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 14 },
  part: { flexDirection: 'row', alignItems: 'center', marginRight: 22, marginBottom: 4 },
  partIcon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginRight: 9 },
  partV: { fontSize: 16, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  partP: { fontSize: 12, fontWeight: '700', color: COLORS.grey },
  partL: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  pctT: { fontSize: 13, fontWeight: '800', fontVariant: ['tabular-nums'] },
  mini: { width: 56, height: 4, borderRadius: 2, backgroundColor: COLORS.greyBg, marginTop: 3, overflow: 'hidden' },
  dim: { color: COLORS.greyLight },
});