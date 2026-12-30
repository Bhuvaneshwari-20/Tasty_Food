import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, RefreshControl, Platform } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import FilterChips from '../../components/FilterChips';
import DateField from '../../components/DateField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import StatCard from '../../components/StatCard';
import EmptyView from '../../components/EmptyView';
import { ActionBtn } from '../../components/DetailLayout';
import LinesTable from '../../components/purchase/LinesTable';
import { kgText } from '../../sales';
import { COLORS, FONT, SHADOW, money, fmt } from '../../theme';

/* SKU stock flow: per pack size  opening + produced - sold + returned - replaced +/- adjustment = closing (packets and kg),
 * with gross / returns / net sales, cost of goods and profit, plus a month-wise view. */
const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
function rangeOf(key) {
  const t = new Date(); const y = t.getFullYear(); const m = t.getMonth();
  if (key === 'last_month') return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (key === 'last3') return { from: ymd(new Date(y, m - 2, 1)), to: ymd(t) };
  if (key === 'fy') { const fy = m >= 3 ? y : y - 1; return { from: `${fy}-04-01`, to: ymd(t) }; }
  return { from: ymd(new Date(y, m, 1)), to: ymd(t) };
}
const PERIODS = [{ value: 'month', label: 'This month' }, { value: 'last_month', label: 'Last month' }, { value: 'last3', label: 'Last 3 months' },
  { value: 'fy', label: 'This year (Apr–Mar)' }, { value: 'custom', label: 'Custom' }];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`;
const signed = (n) => (n > 0 ? `+${fmt(n)}` : fmt(n));

function csvOf(d) {
  const esc = (x) => { const t = String(x ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['Product', 'Pack size', 'SKU', 'Opening', 'Produced', 'Sold', 'Returned', 'Replaced', 'To stalls (net)', 'Adjustment', 'Closing', 'Closing kg',
    'Gross sales', 'Returns', 'Net sales', 'Cost of goods', 'Profit', 'Margin %'];
  const rows = d.rows.map((r) => [r.product_name, r.packing_size_label, r.sku_code, r.opening, r.produced, r.sold, r.returned, r.replaced, r.stall, r.adjustment, r.closing,
    r.closing_kg, r.gross, r.returns, r.net, r.cogs, r.profit, r.margin_percent ?? '']);
  const months = [[], ['Month', 'Opening', 'Produced', 'Sold', 'Returned', 'Replaced', 'To stalls (net)', 'Adjustment', 'Closing', 'Gross sales', 'Returns', 'Net sales', 'Cost of goods', 'Profit'],
    ...d.months.map((m) => [m.month, m.opening, m.produced, m.sold, m.returned, m.replaced, m.stall, m.adjustment, m.closing, m.gross, m.returns, m.net, m.cogs, m.profit])];
  return [head, ...rows, ...months].map((r) => r.map(esc).join(',')).join('\r\n');
}

export default function StockFlowReportScreen() {
  const { toast } = useUi();
  const { pad, isPhone, isWide, contentWidth, width } = useLayout();
  const [period, setPeriod] = useState('month');
  const [range, setRange] = useState(rangeOf('month'));
  const [productId, setProductId] = useState('');
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(range.from) || !/^\d{4}-\d{2}-\d{2}$/.test(range.to)) return;
    setLoading(true);
    try { setD((await api.get('/sales/report/stock-flow', { params: { ...range, product_id: productId || undefined } })).data.data); setError(''); }
    catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, [range, productId]);
  useEffect(() => { load(); }, [load]);

  const pick = (p) => { setPeriod(p); if (p !== 'custom') setRange(rangeOf(p)); };
  const products = useMemo(() => [{ value: '', label: 'All products' }, ...((d && d.products) || []).map((p) => ({ value: p.id, label: p.product_name }))], [d]);
  const exportCsv = () => {
    if (!d) return;
    if (Platform.OS !== 'web' || typeof document === 'undefined') { toast('CSV export works in the web app'); return; }
    const blob = new Blob([`﻿${csvOf(d)}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `stock-flow-${d.from}-to-${d.to}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const room = isWide ? contentWidth : width;
  const tileW = room >= 1100 ? '20%' : room >= 700 ? '33.33%' : '50%';

  let body;
  if (error && !d) body = <EmptyView error={error} onRetry={load} />;
  else if (!d) body = <ActivityIndicator style={{ margin: 40 }} color={COLORS.primary} />;
  else {
    const T = d.totals;
    body = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 10, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[COLORS.primary]} />}>
        <View style={s.tiles}>
          {[
            { icon: 'package-variant', color: COLORS.grey, label: 'Opening stock', value: `${fmt(T.opening)} pkt`, hint: kgText(T.opening_kg) },
            { icon: 'factory', color: COLORS.info, label: 'Produced', value: `${fmt(T.produced)} pkt`, hint: kgText(T.produced_kg) },
            { icon: 'cart-arrow-right', color: COLORS.primary, label: 'Sold', value: `${fmt(T.sold)} pkt`, hint: `${kgText(T.sold_kg)}${T.returned ? ` · ${fmt(T.returned)} returned` : ''}` },
            { icon: 'warehouse', color: COLORS.accentDeep, label: 'Closing stock', value: `${fmt(T.closing)} pkt`, hint: kgText(T.closing_kg) },
            { icon: T.profit < 0 ? 'trending-down' : 'finance', color: T.profit < 0 ? COLORS.danger : COLORS.ok, label: T.profit < 0 ? 'Loss' : 'Profit', value: money(T.profit),
              hint: `Net ${money(T.net)}${T.margin_percent !== null ? ` · ${T.margin_percent}%` : ''}` },
          ].map((t) => (
            <View key={t.label} style={{ width: tileW, padding: 6 }}>
              <StatCard compact={isPhone} icon={t.icon} color={t.color} label={t.label} value={t.value} hint={t.hint} />
            </View>
          ))}
        </View>

        <View style={[s.card, SHADOW.sm, { marginTop: 10 }]}>
          <View style={s.cardHead}>
            <View style={s.cardIcon}><MCI name="swap-vertical" size={17} color={COLORS.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Packets by pack size</Text>
              <Text style={s.cardSub}>Opening + produced - sold + returned - to stalls - replaced +/- adjustment = closing. To stalls = issued - brought back.</Text>
            </View>
          </View>
          <LinesTable rows={d.rows} empty="No movement in this period" columns={[
            { key: 'p', label: 'Product · pack', flex: 2, render: (r) => <View><Text style={s.tStrong} numberOfLines={1}>{`${r.product_name} · ${r.packing_size_label}`}</Text><Text style={s.cardSub}>{r.sku_code}</Text></View> },
            { key: 'opening', label: 'Opening', flex: 0.8, align: 'right', render: (r) => fmt(r.opening) },
            { key: 'produced', label: 'Produced', flex: 0.8, align: 'right', render: (r) => fmt(r.produced) },
            { key: 'sold', label: 'Sold', flex: 0.8, align: 'right', render: (r) => fmt(r.sold) },
            { key: 'returned', label: 'Returned', flex: 0.8, align: 'right', render: (r) => fmt(r.returned) },
            { key: 'stall', label: 'To stalls', flex: 0.8, align: 'right', render: (r) => fmt(r.stall) },
            { key: 'adj', label: 'Repl. / adj.', flex: 0.8, align: 'right', render: (r) => `${r.replaced ? `-${fmt(r.replaced)}` : '0'} / ${signed(r.adjustment)}` },
            { key: 'closing', label: 'Closing', flex: 0.9, align: 'right', bold: true, render: (r) => `${fmt(r.closing)} · ${kgText(r.closing_kg)}` },
          ]} />
        </View>

        <View style={[s.card, SHADOW.sm]}>
          <View style={s.cardHead}>
            <View style={s.cardIcon}><MCI name="cash-multiple" size={17} color={COLORS.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Sales and profit by pack size</Text>
              <Text style={s.cardSub}>Without GST. Net = invoices - refund / credit returns. Cost = packets sold - packets put back + replacements.</Text>
            </View>
          </View>
          <LinesTable rows={d.rows} empty="No sales in this period" columns={[
            { key: 'p', label: 'Product · pack', flex: 2, render: (r) => <Text style={s.tStrong} numberOfLines={1}>{`${r.product_name} · ${r.packing_size_label}`}</Text> },
            { key: 'gross', label: 'Gross', flex: 1, align: 'right', render: (r) => money(r.gross) },
            { key: 'returns', label: 'Returns', flex: 0.9, align: 'right', render: (r) => (r.returns ? `- ${money(r.returns)}` : '0') },
            { key: 'net', label: 'Net', flex: 1, align: 'right', bold: true, render: (r) => money(r.net) },
            { key: 'cogs', label: 'Cost', flex: 1, align: 'right', render: (r) => money(r.cogs) },
            { key: 'profit', label: 'Profit', flex: 1, align: 'right', bold: true, render: (r) => money(r.profit), color: (r) => (r.profit < 0 ? COLORS.danger : COLORS.ok) },
            { key: 'm', label: 'Margin', flex: 0.7, align: 'right', render: (r) => (r.margin_percent === null ? '—' : `${r.margin_percent}%`) },
          ]} />
        </View>

        <View style={[s.card, SHADOW.sm]}>
          <View style={s.cardHead}>
            <View style={s.cardIcon}><MCI name="calendar-month-outline" size={17} color={COLORS.primary} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.cardTitle}>Month-wise</Text>
              <Text style={s.cardSub}>{productId ? 'Selected product' : 'All products together'}</Text>
            </View>
          </View>
          <LinesTable rows={d.months} columns={[
            { key: 'month', label: 'Month', flex: 1, bold: true, render: (m) => monthLabel(m.month) },
            { key: 'opening', label: 'Opening', flex: 0.8, align: 'right', render: (m) => fmt(m.opening) },
            { key: 'produced', label: 'Produced', flex: 0.8, align: 'right', render: (m) => fmt(m.produced) },
            { key: 'sold', label: 'Sold', flex: 0.8, align: 'right', render: (m) => fmt(m.sold) },
            { key: 'returned', label: 'Returned', flex: 0.8, align: 'right', render: (m) => fmt(m.returned) },
            { key: 'stall', label: 'To stalls', flex: 0.8, align: 'right', render: (m) => fmt(m.stall) },
            { key: 'closing', label: 'Closing', flex: 0.8, align: 'right', bold: true, render: (m) => fmt(m.closing) },
            { key: 'net', label: 'Net sales', flex: 1, align: 'right', render: (m) => money(m.net) },
            { key: 'profit', label: 'Profit', flex: 1, align: 'right', bold: true, render: (m) => money(m.profit), color: (m) => (m.profit < 0 ? COLORS.danger : COLORS.ok) },
          ]} />
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="swap-vertical-bold" title="Stock Flow" desc="Finished goods in and out per pack size, with sales and profit"
        actions={<ActionBtn outline icon="file-delimited-outline" label="CSV" onPress={exportCsv} />}>
        <FilterChips value={period} onChange={pick} style={{ marginTop: 12 }} options={PERIODS} />
        <View style={{ marginTop: 10, maxWidth: 820 }}>
          <FormRow>
            {period === 'custom' && <DateField label="From" value={range.from} onChangeText={(t) => setRange((r) => ({ ...r, from: t }))} max={range.to} />}
            {period === 'custom' && <DateField label="To" value={range.to} onChangeText={(t) => setRange((r) => ({ ...r, to: t }))} min={range.from} />}
            <SelectField label="Product" value={productId} options={products} onChange={setProductId} />
          </FormRow>
        </View>
      </PageToolbar>
      {body}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: COLORS.border, marginBottom: 16 },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  cardIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  cardTitle: { fontFamily: FONT.display, fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  cardSub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  tStrong: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
});
