import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, RefreshControl } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import EmptyView from '../../components/EmptyView';
import FadeIn from '../../components/FadeIn';
import { kgText } from '../../sales';
import { COLORS, FONT, SHADOW, money, fmt } from '../../theme';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayLabel = (d) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
const short = (n) => {
  const a = Math.abs(n);
  if (a >= 10000000) return `${(n / 10000000).toFixed(1)}Cr`;
  if (a >= 100000) return `${(n / 100000).toFixed(1)}L`;
  if (a >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n)}`;
};

function Card({ title, icon, sub, right, children, style }) {
  return (
    <View style={[s.card, SHADOW.sm, style]}>
      <View style={s.cardHead}>
        <View style={s.cardIcon}><MCI name={icon} size={17} color={COLORS.primary} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardTitle}>{title}</Text>
          {!!sub && <Text style={s.cardSub}>{sub}</Text>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}

// 14-day net sales: one series, thin bars from the baseline, value on hover / tap
function DailyBars({ data, height = 190 }) {
  const [hover, setHover] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.net));
  const step = (() => { const raw = max / 3; const p = 10 ** Math.floor(Math.log10(raw)); return Math.ceil(raw / p) * p; })();
  const top = step * 3;
  const on = hover !== null ? data[hover] : null;
  return (
    <View>
      <View style={{ flexDirection: 'row' }}>
        <View style={{ width: 44, height, justifyContent: 'space-between' }}>
          {[3, 2, 1, 0].map((i) => <Text key={i} style={s.yLabel}>{short(step * i)}</Text>)}
        </View>
        <View style={{ flex: 1, height }}>
          {[0, 1, 2, 3].map((i) => <View key={i} style={[s.grid, { top: (height / 3) * i - (i === 3 ? 1 : 0) }]} />)}
          <View style={s.cols}>
            {data.map((d, i) => (
              <Pressable key={d.date} style={s.col} onHoverIn={() => setHover(i)} onHoverOut={() => setHover(null)} onPress={() => setHover(hover === i ? null : i)}
                accessibilityLabel={`${dayLabel(d.date)}: net sales ${money(d.net)}`}>
                {hover === i && <View style={s.colOn} />}
                <View style={[s.bar, { height: d.net > 0 ? Math.max(3, (d.net / top) * height) : 0, opacity: hover === null || hover === i ? 1 : 0.45 }]} />
              </Pressable>
            ))}
          </View>
          {on && (
            <View pointerEvents="none" style={[s.tip, SHADOW.lg, hover > data.length / 2 ? { left: 6 } : { right: 6 }]}>
              <Text style={s.tipTitle}>{dayLabel(on.date)}</Text>
              <Text style={s.tipV}>{`Net ${money(on.net)}`}</Text>
              <Text style={s.tipS}>{`Invoiced ${money(on.gross)} · ${on.invoices} invoice${on.invoices === 1 ? '' : 's'}`}</Text>
            </View>
          )}
        </View>
      </View>
      <View style={{ flexDirection: 'row', marginLeft: 44, marginTop: 6 }}>
        {data.map((d, i) => <Text key={d.date} style={[s.xLabel, hover === i && { color: COLORS.text, fontWeight: '800' }]} numberOfLines={1}>{i % 2 === 0 ? Number(d.date.slice(8)) : ''}</Text>)}
      </View>
    </View>
  );
}

// name ........ value, with a thin share bar
function RankRow({ title, sub, value, share, onPress }) {
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={({ hovered }) => [s.rank, hovered && onPress && { backgroundColor: COLORS.surface2 }]}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rankT} numberOfLines={1}>{title}</Text>
        {!!sub && <Text style={s.cardSub} numberOfLines={1}>{sub}</Text>}
        <View style={s.track}><View style={[s.fill, { width: `${Math.max(2, Math.min(100, share))}%` }]} /></View>
      </View>
      <Text style={s.rankV}>{value}</Text>
    </Pressable>
  );
}

export default function SalesDashboardScreen({ navigation }) {
  const { can } = useAuth();
  const { pad, isPhone, isWide, contentWidth, width } = useLayout();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => {
    setLoading(true);
    try { setD((await api.get('/sales/dashboard')).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const room = isWide ? contentWidth : width;
  const two = room >= 1080;
  const tileW = room >= 1180 ? '16.66%' : room >= 760 ? '33.33%' : '50%';
  const go = (screen, params) => () => navigation.navigate(screen, params);

  let body;
  if (error && !d) body = <EmptyView error={error} onRetry={load} />;
  else if (!d) body = <ActivityIndicator style={{ margin: 40 }} color={COLORS.primary} />;
  else {
    const M = d.month;
    const loss = M.profit < 0;
    const prodMax = Math.max(1, ...d.top_products.map((x) => x.sales));
    const custMax = Math.max(1, ...d.top_customers.map((x) => x.sales));
    const tiles = [
      { icon: 'cash-register', color: COLORS.primary, label: 'Today', value: money(d.today.sales), hint: `${d.today.invoices} invoice${d.today.invoices === 1 ? '' : 's'} · ${fmt(d.today.packs)} pkt`, onPress: can('sales_invoice', 'view') ? go('InvoiceList') : undefined },
      { icon: 'trending-up', color: COLORS.info, label: 'Net sales this month', value: money(M.net), hint: M.returns ? `Returns ${money(M.returns)}` : `${M.invoices} invoices` },
      { icon: loss ? 'trending-down' : 'finance', color: loss ? COLORS.danger : COLORS.ok, label: loss ? 'Loss this month' : 'Profit this month', value: money(M.profit),
        hint: M.margin_percent !== null ? `${M.margin_percent}% margin` : undefined, onPress: can('profit_report', 'view') ? go('BusinessReport') : undefined },
      { icon: 'account-cash-outline', color: COLORS.warn, label: 'To collect', value: money(d.receivable), hint: 'from customers', onPress: can('customer_receipt', 'view') ? go('ReceiptList') : undefined },
      { icon: 'keyboard-return', color: COLORS.accentDeep, label: 'Returns to settle', value: fmt(d.pending_returns.count), hint: d.pending_returns.count ? money(d.pending_returns.value) : 'none pending', onPress: can('sales_return', 'view') ? go('ReturnList') : undefined },
      { icon: 'truck-fast-outline', color: COLORS.green, label: 'In transit', value: fmt(d.dispatch.in_transit), hint: `${d.dispatch.pending_invoices} invoice${d.dispatch.pending_invoices === 1 ? '' : 's'} to send`, onPress: can('sales_dispatch', 'view') ? go('DispatchList') : undefined },
    ];
    const col = (flex = 1) => (two ? { flex, marginHorizontal: 8 } : { marginBottom: 16 });
    const rowWrap = { flexDirection: two ? 'row' : 'column', marginHorizontal: two ? -8 : 0, marginBottom: two ? 16 : 0 };
    body = (
      <ScrollView contentContainerStyle={{ paddingHorizontal: pad, paddingTop: 10, paddingBottom: 48 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} colors={[COLORS.primary]} />}>
        <View style={s.tiles}>
          {tiles.map((t) => (
            <View key={t.label} style={{ width: tileW, padding: 6 }}>
              <StatCard compact={isPhone} icon={t.icon} color={t.color} label={t.label} value={t.value} hint={t.hint} onPress={t.onPress} />
            </View>
          ))}
        </View>

        <View style={[rowWrap, { marginTop: 10 }]}>
          <FadeIn from={10} style={col(1.6)}>
            <Card title="Net sales · last 14 days" icon="chart-bar" sub={`Without GST, after refund / credit returns · ${isPhone ? 'tap' : 'hover'} a day`} style={{ flex: 1 }}>
              <DailyBars data={d.trend} />
            </Card>
          </FadeIn>
          <FadeIn from={10} delay={60} style={col(1)}>
            <Card title="This month" icon="calendar-month-outline" sub={`From ${d.month_from}`} style={{ flex: 1 }}>
              {[['Invoiced (without GST)', money(M.gross)], ['Returns (credit notes)', `- ${money(M.returns)}`], ['Net sales', money(M.net)],
                ['Cost of goods', `- ${money(M.cost)}`], [loss ? 'Loss' : 'Profit', money(M.profit)], ['Packets sold', `${fmt(M.packets)} · ${kgText(M.kg)}`],
                ['Received from customers', money(M.received)]].map(([l, v], i) => (
                <View key={l} style={[s.line, (i === 2 || i === 4) && s.lineStrong]}>
                  <Text style={[s.lineL, (i === 2 || i === 4) && { color: COLORS.text, fontWeight: '700' }]}>{l}</Text>
                  <Text style={[s.lineV, i === 4 && { color: loss ? COLORS.danger : COLORS.ok }]}>{v}</Text>
                </View>
              ))}
            </Card>
          </FadeIn>
        </View>

        <View style={rowWrap}>
          <FadeIn from={10} style={col(1)}>
            <Card title="Top products" icon="tag-multiple-outline" sub="Net sales this month" style={{ flex: 1 }}>
              {!d.top_products.length && <Text style={s.cardSub}>Nothing sold this month.</Text>}
              {d.top_products.map((p) => <RankRow key={p.sku_code} title={`${p.product_name} · ${p.packing_size_label}`} sub={`${fmt(p.packets)} pkt · profit ${money(p.profit)}`} value={money(p.sales)} share={(p.sales / prodMax) * 100} />)}
            </Card>
          </FadeIn>
          <FadeIn from={10} delay={60} style={col(1)}>
            <Card title="Top customers" icon="account-group-outline" sub="Net sales this month" style={{ flex: 1 }}>
              {!d.top_customers.length && <Text style={s.cardSub}>No sales this month.</Text>}
              {d.top_customers.map((c) => <RankRow key={c.customer_id} title={c.customer_name} sub={`${c.invoices} invoice${c.invoices === 1 ? '' : 's'}`} value={money(c.sales)} share={(c.sales / custMax) * 100}
                onPress={can('customer', 'view') ? go('CustomerDetail', { id: c.customer_id }) : undefined} />)}
            </Card>
          </FadeIn>
        </View>

        <View style={rowWrap}>
          <FadeIn from={10} style={col(1.2)}>
            <Card title="Recent invoices" icon="file-document-outline" style={{ flex: 1 }}
              right={can('sales_invoice', 'view') && <Pressable onPress={go('InvoiceList')}><Text style={s.link}>All</Text></Pressable>}>
              {!d.recent.length && <Text style={s.cardSub}>No invoice yet.</Text>}
              {d.recent.map((i) => (
                <Pressable key={i.id} onPress={can('sales_invoice', 'view') ? go('InvoiceDetail', { id: i.id }) : undefined} style={({ hovered }) => [s.rank, hovered && { backgroundColor: COLORS.surface2 }]}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rankT} numberOfLines={1}>{`${i.invoice_no} · ${i.customer_name}`}</Text>
                    <Text style={s.cardSub}>{`${i.invoice_date} · ${fmt(i.packets)} pkt`}</Text>
                  </View>
                  <Text style={s.rankV}>{money(i.total_amount)}</Text>
                </Pressable>
              ))}
            </Card>
          </FadeIn>
          <FadeIn from={10} delay={60} style={col(1)}>
            <Card title="Finished goods" icon="warehouse" sub={`${fmt(d.fg_stock.packets)} pkt · ${kgText(d.fg_stock.kg)} · ${money(d.fg_stock.value)}`} style={{ flex: 1 }}
              right={can('finished_goods', 'view') && <Pressable onPress={go('FinishedGoods')}><Text style={s.link}>Stock</Text></Pressable>}>
              {d.fg_stock.top.map((x) => (
                <View key={x.packing_rate_id} style={s.line}>
                  <Text style={s.lineL} numberOfLines={1}>{`${x.product_name} · ${x.packing_size_label}`}</Text>
                  <Text style={[s.lineV, x.shortage > 0 && { color: COLORS.danger }]}>{`${fmt(x.available)} pkt`}</Text>
                </View>
              ))}
              {d.fg_stock.short_skus > 0 && <Text style={[s.cardSub, { color: COLORS.danger, marginTop: 8 }]}>{`${d.fg_stock.short_skus} pack size(s) short for accepted orders`}</Text>}
              <View style={[s.line, s.lineStrong, { marginTop: 6 }]}>
                <Text style={s.lineL}>Orders to accept / to deliver</Text>
                <Text style={s.lineV}>{`${d.orders.to_accept} / ${d.orders.to_deliver}`}</Text>
              </View>
            </Card>
          </FadeIn>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="view-dashboard-outline" title="Sales Dashboard" desc={d ? `Today ${d.as_of} · month from ${d.month_from}` : 'Sales, profit, returns and dispatch at a glance'} />
      {body}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 },
  card: { backgroundColor: COLORS.surface, borderRadius: 16, padding: 18, borderWidth: 1, borderColor: COLORS.border },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  cardIcon: { width: 32, height: 32, borderRadius: 9, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  cardTitle: { fontFamily: FONT.display, fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  cardSub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  link: { color: COLORS.primary, fontWeight: '800', fontSize: 13 },
  grid: { position: 'absolute', left: 0, right: 0, height: 1, backgroundColor: COLORS.line },
  cols: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', alignItems: 'flex-end' },
  col: { flex: 1, height: '100%', justifyContent: 'flex-end', alignItems: 'center', paddingHorizontal: 1 },
  colOn: { ...StyleSheet.absoluteFillObject, backgroundColor: COLORS.surface2, borderRadius: 6 },
  bar: { width: '62%', maxWidth: 22, backgroundColor: COLORS.primary, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  yLabel: { fontSize: 11, color: COLORS.greyLight, fontWeight: '600', marginTop: -7, fontVariant: ['tabular-nums'] },
  xLabel: { flex: 1, textAlign: 'center', fontSize: 11, color: COLORS.greyLight, fontWeight: '600' },
  tip: { position: 'absolute', top: 4, backgroundColor: COLORS.ink2, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minWidth: 150 },
  tipTitle: { color: COLORS.inkMute, fontSize: 11.5, fontWeight: '700' },
  tipV: { color: COLORS.inkText, fontSize: 14, fontWeight: '800', marginTop: 2, fontVariant: ['tabular-nums'] },
  tipS: { color: COLORS.inkMute, fontSize: 11.5, fontWeight: '600', marginTop: 2 },
  line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  lineStrong: { borderTopWidth: 1, borderTopColor: COLORS.border },
  lineL: { flex: 1, fontSize: 13.5, color: COLORS.textSoft, fontWeight: '500', marginRight: 10 },
  lineV: { fontSize: 14, fontWeight: '700', color: COLORS.text, fontVariant: ['tabular-nums'] },
  rank: { flexDirection: 'row', alignItems: 'center', paddingVertical: 9, paddingHorizontal: 4, borderRadius: 8 },
  rankT: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  rankV: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginLeft: 12, fontVariant: ['tabular-nums'] },
  track: { height: 4, borderRadius: 2, backgroundColor: COLORS.greyBg, marginTop: 6, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2, backgroundColor: COLORS.primary },
});
