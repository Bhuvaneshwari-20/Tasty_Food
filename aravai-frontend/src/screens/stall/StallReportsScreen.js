import React, { useCallback, useMemo, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import DataTable, { CellMain } from '../../components/ui/DataTable';
import { REPORT_PRESETS, rangeFor, n } from '../../stall';
import { COLORS, SHADOW, fmt, money } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d) => { const x = String(d || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? `${Number(x.slice(8))} ${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(d || ''); };
const monthLabel = (m) => { const x = String(m || '').slice(0, 7); return /^\d{4}-\d{2}$/.test(x) ? `${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(m || ''); };
const pct = (a, b) => (n(b) > 0 ? Math.round((n(a) / n(b)) * 100) : 0);

const TABS = [
  { value: 'daily', label: 'Daily' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'products', label: 'Product-wise' },
  { value: 'stalls', label: 'Stall-wise' },
];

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
  const { isWide, contentWidth, width } = useLayout();
  const [tab, setTab] = useState('daily');
  const [preset, setPreset] = useState('month');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const range = useMemo(() => rangeFor(preset, custom), [preset, custom]);

  const load = useCallback(async () => {
    setLoading(true);
    try { setD((await api.get('/stalls/reports/summary', { params: { from: range.from, to: range.to } })).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, [range.from, range.to]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const perItem = tab === 'products' || tab === 'stalls';   // "still at stall" only makes sense per product / stall
  const rows = useMemo(() => {
    if (!d) return [];
    const left = (r) => (perItem ? Math.max(0, n(r.issued) - n(r.sold) - n(r.returned)) : 0);
    const src = tab === 'products' ? d.product_wise_sales : tab === 'stalls' ? d.stall_wise_sales : d[tab];
    return (src || []).map((r, i) => ({ ...r, _k: `${tab}-${r.date || r.month || r.packing_rate_id || r.id || i}`, sales: n(r.sales_amount ?? r.amount), left: left(r) }));
  }, [d, tab, perItem]);

  const T = d?.totals || {};
  const t = { issued: n(T.total_issued_packets), sold: n(T.total_sold_packets), returned: n(T.total_returned_packets) };
  t.left = Math.max(0, t.issued - t.sold - t.returned);
  const sales = n(T.total_sales_amount);
  const paid = n(T.total_paid_amount);
  const balance = n(T.total_balance_amount);

  const name = {
    daily: { title: 'Date', render: (r) => <CellMain title={dayLabel(r.date)} icon="calendar-today" />, sort: (r) => String(r.date) },
    monthly: { title: 'Month', render: (r) => <CellMain title={monthLabel(r.month)} icon="calendar-month-outline" />, sort: (r) => String(r.month) },
    products: { title: 'Product · Pack', render: (r) => <CellMain title={r.product_name} sub={r.packing_size_label} letter={String(r.product_name || '?').trim().charAt(0).toUpperCase()} />, sort: (r) => r.product_name },
    stalls: { title: 'Stall', render: (r) => <CellMain title={r.stall_name || r.stall_no} sub={[r.stall_no, r.stall_date && dayLabel(r.stall_date)].filter(Boolean).join(' · ')} icon="storefront-outline" />, sort: (r) => String(r.stall_date || '') },
  }[tab];
  const num = (key, title, color, extra = {}) => ({ key, title, flex: 0.8, align: 'right', mono: true, render: (r) => fmt(r[key]), sort: (r) => n(r[key]), color: color ? () => color : undefined, ...extra });
  const columns = [
    { key: 'name', flex: 2, ...name },
    num('issued', 'Issued', null, { strong: true }),
    num('sold', 'Sold', COLORS.green),
    num('returned', 'Returned', COLORS.accentDeep),
    ...(perItem ? [num('left', 'At stall', COLORS.info)] : []),
    { key: 'pct', title: 'Sold %', flex: 0.8, align: 'right', render: (r) => <SoldPct sold={r.sold} issued={r.issued} />, sort: (r) => pct(r.sold, r.issued) },
    { key: 'sales', title: 'Sales', flex: 1, align: 'right', strong: true, mono: true, render: (r) => money(r.sales), sort: (r) => r.sales },
    ...(tab === 'stalls' ? [{ key: 'balance', title: 'Balance', flex: 1, align: 'right', mono: true, render: (r) => money(r.balance), sort: (r) => n(r.balance), color: (r) => (n(r.balance) > 0 ? COLORS.danger : COLORS.ok) }] : []),
  ];

  const room = isWide ? contentWidth : width;
  const header = d ? (
    <View style={[s.top, room >= 900 && { flexDirection: 'row' }]}>
      <View style={room >= 900 ? { flex: 1.2, marginRight: 12 } : { marginBottom: 12 }}><PacketsCard t={t} /></View>
      <View style={room >= 900 ? { flex: 1 } : { marginBottom: 4 }}><MoneyCard sales={sales} paid={paid} balance={balance} /></View>
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="chart-box-outline" title="Stall Reports" desc="Packets sent to stalls, what was sold or came back, and the money">
        <FilterChips value={preset} onChange={setPreset} style={{ marginTop: 12 }} options={REPORT_PRESETS} />
        {preset === 'custom' && (
          <FormRow>
            <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
            <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
          </FormRow>
        )}
        <FilterChips value={tab} onChange={setTab} options={TABS} />
      </PageToolbar>
      <DataTable columns={columns} data={rows} keyExtractor={(r) => r._k} header={header}
        loading={!d && !error} error={error} onRetry={load} refreshing={loading} onRefresh={load}
        noun={tab === 'daily' ? 'day' : tab === 'monthly' ? 'month' : tab === 'products' ? 'pack size' : 'stall'}
        emptyIcon="chart-box-outline" emptyTitle="No stall data" emptyMessage="Nothing was issued, sold or returned in this period. Try a wider date range."
        onRowPress={tab === 'stalls' ? (r) => r.id && navigation.navigate('StallDetail', { id: r.id }) : undefined}
        card={(r) => ({
          ...(tab === 'products' ? { letter: String(r.product_name || '?').trim().charAt(0).toUpperCase() } : { icon: tab === 'stalls' ? 'storefront-outline' : 'calendar-today' }),
          title: tab === 'daily' ? dayLabel(r.date) : tab === 'monthly' ? monthLabel(r.month) : tab === 'products' ? `${r.product_name} · ${r.packing_size_label || ''}` : (r.stall_name || r.stall_no),
          subtitle: n(r.issued) ? `${pct(r.sold, r.issued)}% sold` : undefined,
          right: money(r.sales), rightSub: tab === 'stalls' && n(r.balance) > 0 ? `Balance ${money(r.balance)}` : undefined,
          meta: [{ icon: 'package-variant-closed', text: `Issued ${fmt(r.issued)}  ·  Sold ${fmt(r.sold)}  ·  Returned ${fmt(r.returned)}${perItem ? `  ·  At stall ${fmt(r.left)}` : ''}` }],
        })} />
    </View>
  );
}

const s = StyleSheet.create({
  top: { marginBottom: 14 },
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