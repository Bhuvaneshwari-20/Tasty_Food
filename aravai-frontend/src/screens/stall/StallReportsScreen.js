import React, { useCallback, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import FilterChips from '../../components/FilterChips';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import FadeIn from '../../components/FadeIn';
import { REPORT_PRESETS, rangeFor, n } from '../../stall';
import { COLORS, SHADOW, fmt, money } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d) => { const x = String(d || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(x) ? `${Number(x.slice(8))} ${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(d || ''); };
const monthLabel = (m) => { const x = String(m || '').slice(0, 7); return /^\d{4}-\d{2}$/.test(x) ? `${MONTHS[Number(x.slice(5, 7)) - 1]} ${x.slice(0, 4)}` : String(m || ''); };

const TABS = [
  { value: 'daily', label: 'Daily', icon: 'calendar-today' },
  { value: 'monthly', label: 'Monthly', icon: 'calendar-month-outline' },
  { value: 'products', label: 'Product-wise', icon: 'tag-multiple-outline' },
  { value: 'stalls', label: 'Stall-wise', icon: 'storefront-outline' },
];
const SERIES = [
  { key: 'issued', label: 'Issued', color: COLORS.info },
  { key: 'sold', label: 'Sold', color: COLORS.green },
  { key: 'returned', label: 'Stall Return', color: COLORS.accent },
];

// one group of rows: title ........ sales amount, then three bars (issued / sold / returned) on the same scale
function CompareRow({ title, sub, row, max, amount, onPress }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined}
      style={({ hovered }) => [s.row, hovered && onPress && { backgroundColor: COLORS.surface2 }]}>
      <View style={s.rowHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowT} numberOfLines={1}>{title}</Text>
          {!!sub && <Text style={s.rowS} numberOfLines={1}>{sub}</Text>}
        </View>
        <Text style={s.rowV}>{money(amount)}</Text>
      </View>
      {SERIES.map((x) => (
        <View key={x.key} style={s.barLine} accessibilityLabel={`${x.label} ${fmt(row[x.key])} packets`}>
          <Text style={s.barL}>{x.label}</Text>
          <View style={s.track}><View style={[s.fill, { backgroundColor: x.color, width: `${n(row[x.key]) > 0 ? Math.max(2, (n(row[x.key]) / max) * 100) : 0}%` }]} /></View>
          <Text style={s.barV}>{fmt(row[x.key])}</Text>
        </View>
      ))}
    </Pressable>
  );
}

// Daily / monthly / product-wise / stall-wise reports with issued vs sold vs returned comparisons.
export default function StallReportsScreen({ navigation }) {
  const { isWide, isPhone, contentWidth, width } = useLayout();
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

  // backend: daily[], monthly[], product_wise_sales[], stall_wise_sales[]
  const rows = useMemo(() => {
    if (!d) return [];
    if (tab === 'products') return (d.product_wise_sales || []).map((r) => ({ ...r, sales_amount: n(r.sales_amount ?? r.amount) }));
    if (tab === 'stalls') return (d.stall_wise_sales || []).map((r) => ({ ...r, name: r.stall_name, sales_amount: n(r.amount) }));
    return d[tab] || [];
  }, [d, tab]);
  const max = Math.max(1, ...rows.flatMap((r) => SERIES.map((x) => n(r[x.key]))));
  const T = d?.totals || {};
  const total = (k) => n({ issued: T.total_issued_packets, sold: T.total_sold_packets, returned: T.total_returned_packets, sales_amount: T.total_sales_amount }[k]);
  const room = isWide ? contentWidth : width;
  const tileW = room >= 900 ? '25%' : '50%';
  const kpis = [
    ['package-variant-closed', COLORS.info, fmt(total('issued')), 'Issued Packets'],
    ['cart-arrow-up', COLORS.green, fmt(total('sold')), 'Sold Packets'],
    ['keyboard-return', COLORS.accentDeep, fmt(total('returned')), 'Stall Return Packets'],
    ['cash-multiple', COLORS.green, money(total('sales_amount')), 'Sales Amount'],
  ];

  const titleOf = (r) => (tab === 'daily' ? dayLabel(r.date) : tab === 'monthly' ? monthLabel(r.month) : tab === 'products' ? `${r.product_name}${r.packing_size_label ? ` · ${r.packing_size_label}` : ''}` : `${r.stall_no}${r.name ? ` · ${r.name}` : ''}`);
  const subOf = (r) => (tab === 'stalls' ? [r.stall_date && String(r.stall_date).slice(0, 10), r.location].filter(Boolean).join(' · ')
    : n(r.issued) ? `${Math.round((n(r.sold) / n(r.issued)) * 100)}% of issued packets sold` : '');
  const keyOf = (r, i) => String(r.date || r.month || r.packing_rate_id || r.product_id || r.id || r.product_name || i) + (tab === 'products' ? `-${r.packing_size_label || ''}` : '');

  let body;
  if (error && !d) body = <EmptyView error={error} onRetry={load} />;
  else if (!d) body = <LoadingView />;
  else {
    body = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: isPhone ? 14 : 28, paddingTop: 10, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[COLORS.primary]} />}>
        <View style={s.tiles}>
          {kpis.map(([icon, color, value, label]) => (
            <View key={label} style={{ width: tileW, padding: 6 }}><StatCard compact={isPhone} icon={icon} color={color} value={value} label={label} /></View>
          ))}
        </View>
        <FadeIn from={10} style={[s.card, SHADOW.sm]}>
          <View style={s.legend}>
            {SERIES.map((x) => <View key={x.key} style={s.legendItem}><View style={[s.dot, { backgroundColor: x.color }]} /><Text style={s.legendT}>{x.label}</Text></View>)}
            <Text style={[s.legendT, { marginLeft: 'auto' }]}>{`${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`}</Text>
          </View>
          {!rows.length && <EmptyView icon="chart-box-outline" title="No stall data" message="Nothing was issued, sold or returned in this period. Try a wider date range." />}
          {rows.map((r, i) => (
            <CompareRow key={keyOf(r, i)} title={titleOf(r)} sub={subOf(r)} row={r} max={max} amount={n(r.sales_amount)}
              onPress={tab === 'stalls' && r.id ? () => navigation.navigate('StallDetail', { id: r.id }) : undefined} />
          ))}
        </FadeIn>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="chart-box-outline" title="Stall Reports" desc="Issued vs sold vs returned packets by day, month, product and stall">
        <FilterChips value={tab} onChange={setTab} style={{ marginTop: 12 }} options={TABS.map(({ value, label }) => ({ value, label }))} />
        <FilterChips value={preset} onChange={setPreset} options={REPORT_PRESETS} />
        {preset === 'custom' && (
          <FormRow>
            <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
            <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
          </FormRow>
        )}
      </PageToolbar>
      {body}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginBottom: 8 },
  card: { backgroundColor: '#fff', borderRadius: 16, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden' },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.surface2 },
  legendItem: { flexDirection: 'row', alignItems: 'center', marginRight: 16 },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 6 },
  legendT: { fontSize: 12, fontWeight: '700', color: COLORS.grey },
  row: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  rowHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  rowT: { fontSize: 14, fontWeight: '800', color: COLORS.text },
  rowS: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  rowV: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginLeft: 10, fontVariant: ['tabular-nums'] },
  barLine: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  barL: { width: 62, fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  track: { flex: 1, height: 8, borderRadius: 4, backgroundColor: COLORS.greyBg, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  barV: { width: 64, textAlign: 'right', fontSize: 12.5, fontWeight: '700', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
});
