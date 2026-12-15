import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, RefreshControl } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import EmptyView from '../../components/EmptyView';
import FadeIn from '../../components/FadeIn';
import { kgText } from '../../sales';
import { COLORS, FONT, SHADOW, GRADIENT_INK, money, fmt } from '../../theme';


/* ======== profit figures from the API (nothing is calculated here) ======== */
// -> number, or null when the value is missing / not numeric
const num = (x) => {
  if (x === null || x === undefined || x === '') return null;
  const v = Number(x);
  return Number.isFinite(v) ? v : null;
};



// any object holding sales / cost / profit / margin -> { revenue, cost, profit, margin } (each number | null), or null for no object

// true when the server sent at least one of cost / profit / margin
const hasProfit = (f) => !!f && (f.cost !== null || f.profit !== null || f.margin !== null);
// true when the server sent figures but all of them are zero (nothing sold in the period)
const isBlank = (f) => !!f && [f.revenue, f.cost, f.profit].every((v) => v === null || v === 0);

// combined_sales{} / combined{} -> one section: prefix 'normal' | 'stall' | 'total'
const fromPrefix = (o, p) => (o ? {
  revenue: num(o[`${p}_sales`]), cost: num(o[`${p}_cost`]), profit: num(o[`${p}_profit`]),
  margin: num(p === 'total' ? o.profit_margin : o[`${p}_margin`]),
} : null);

// normal / stall / combined of GET /sales/dashboard (combined_sales) and GET /sales/report (profit, stall, combined)
// stall.noAccess = the user has no Stall Report right, so the server left the stall side out (its figures are 0, not "no sales")
const withAccess = (f, o) => (f ? { ...f, noAccess: !!o && o.stall_access === false } : f);
const dashboardSections = (d) => {
  const c = d && d.combined_sales;
  return { normal: fromPrefix(c, 'normal'), stall: withAccess(fromPrefix(c, 'stall'), c), combined: fromPrefix(c, 'total') };
};
// daily trend of the dashboard: normal / stall / combined sales per day (combined_sales.daily_trend[])
const trendOf = (d) => {
  const rows = d && d.combined_sales && Array.isArray(d.combined_sales.daily_trend) ? d.combined_sales.daily_trend : [];
  return rows.map((r) => ({ date: r.date, normal: num(r.normal_sales), stall: num(r.stall_sales), combined: num(r.combined_sales) }));
};

const moneyOrDash = (m, v) => (v === null || v === undefined ? '—' : m(v));
const pctOrDash = (v) => (v === null || v === undefined ? '—' : `${Number(v.toFixed(1))}%`);
const plural = (n, w) => `${fmt(n)} ${w}${Number(n) === 1 ? '' : 's'}`;
// collections / advance figures come from GET /sales/dashboard -> collections{}; a missing figure shows as a dash, never as 0
const mOrD = (v) => moneyOrDash(money, num(v));

/* ======== revenue / cost / profit / margin grid ======== */
const DEFAULT_LABELS = { revenue: 'Sales Revenue', cost: 'Cost', profit: 'Profit', margin: 'Profit Margin' };

function ProfitFigures({ fig, labels = DEFAULT_LABELS, columns = 2, dark, large }) {
  const f = fig && !fig.noAccess ? fig : { revenue: null, cost: null, profit: null, margin: null };   // noAccess: the server left this side out
  const loss = f.profit !== null && f.profit < 0;
  const good = dark ? '#5FD3A0' : COLORS.ok;
  const bad = dark ? '#FF8A80' : COLORS.danger;
  const tone = f.profit === null ? (dark ? '#fff' : COLORS.text) : loss ? bad : good;
  const base = dark ? '#fff' : COLORS.text;
  const cells = [
    { key: 'revenue', value: moneyOrDash(money, f.revenue), color: base },
    { key: 'cost', value: moneyOrDash(money, f.cost), color: dark ? COLORS.accent : COLORS.accentDeep },
    { key: 'profit', value: moneyOrDash(money, f.profit), color: tone, strong: true },
    { key: 'margin', value: pctOrDash(f.margin), color: tone, strong: true },
  ];
  return (
    <View style={pf.grid}>
      {cells.map((c) => (
        <View key={c.key} style={{ width: `${100 / columns}%`, paddingVertical: 8, paddingRight: 8 }}>
          <Text style={[pf.label, dark && pf.labelDark]} numberOfLines={2}>{(labels[c.key] || DEFAULT_LABELS[c.key])}</Text>
          <Text style={[pf.value, c.strong && pf.valueStrong, large && pf.valueLarge, large && c.strong && pf.valueLargeStrong, { color: c.color }]} numberOfLines={1} adjustsFontSizeToFit>{c.value}</Text>
        </View>
      ))}
    </View>
  );
}

const pf = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  label: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  labelDark: { color: 'rgba(255,255,255,0.62)' },
  value: { fontFamily: FONT.display, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, marginTop: 3, fontVariant: ['tabular-nums'] },
  valueStrong: { fontSize: 21 },
  valueLarge: { fontSize: 22 },
  valueLargeStrong: { fontSize: 28 },
});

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

const NORMAL_C = COLORS.primary;
const STALL_C = '#C2410C';          // same orange as the Stall group in the sidebar
const COMBINED_C = COLORS.ink2;
const SERIES = [
  { key: 'normal', label: 'Normal Sales', color: NORMAL_C },
  { key: 'stall', label: 'Stall Sales', color: COLORS.accent },
  { key: 'combined', label: 'Combined Sales', color: COMBINED_C },
];

// Section A (normal) / Section B (stall): four figures from the API, tagged and coloured so the two never look alike
function SalesSection({ tag, title, sub, icon, color, fig, labels, emptyText }) {
  return (
    <View style={[s.card, SHADOW.sm, { flex: 1, borderLeftWidth: 4, borderLeftColor: color }]}>
      <View style={s.cardHead}>
        <View style={[s.cardIcon, { backgroundColor: `${color}14` }]}><MCI name={icon} size={17} color={color} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.cardTitle}>{title}</Text>
          <Text style={s.cardSub}>{sub}</Text>
        </View>
        <View style={[s.tag, { backgroundColor: `${color}14`, borderColor: `${color}33` }]}><Text style={[s.tagT, { color }]}>{tag}</Text></View>
      </View>
      {!fig && <Text style={s.cardSub}>Not returned by the server.</Text>}
      {!!fig && !!fig.noAccess && <Text style={[s.cardSub, { marginBottom: 4 }]}>Not shown: your login has no Stall Report access.</Text>}
      {!!fig && !fig.noAccess && !hasProfit(fig) && <Text style={[s.cardSub, { marginBottom: 4 }]}>Cost and profit were not returned by the server.</Text>}
      {!!fig && !fig.noAccess && isBlank(fig) && hasProfit(fig) && <Text style={[s.cardSub, { marginBottom: 4 }]}>{emptyText}</Text>}
      <ProfitFigures fig={fig} labels={labels} columns={2} />
    </View>
  );
}

// Section C: normal + stall together, dark card so it stands apart from A and B
function CombinedSection({ fig, four, stallHidden }) {
  const loss = !!fig && fig.profit !== null && fig.profit < 0;
  const pc = loss ? '#FF8A80' : '#5FD3A0';
  return (
    <LinearGradient colors={GRADIENT_INK} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.hero}>
      <View style={s.heroBar} />
      <View style={s.heroHead}>
        <View style={s.heroIcon}><MCI name="chart-areaspline" size={18} color={COLORS.accent} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.heroTitle}>Combined Business Sales & Profit</Text>
          <Text style={s.heroSub}>Normal sales + stall sales · this month</Text>
        </View>
        {!!fig && fig.margin !== null && (
          <View style={[s.heroPill, { borderColor: `${pc}55`, backgroundColor: `${pc}1F` }]}>
            <MCI name={loss ? 'arrow-bottom-right' : 'arrow-top-right'} size={14} color={pc} />
            <Text style={[s.heroPillT, { color: pc }]}>{pctOrDash(fig.margin)}</Text>
          </View>
        )}
      </View>
      {!fig && <Text style={s.heroNote}>Combined figures were not returned by the server.</Text>}
      {!!stallHidden && <Text style={s.heroNote}>Stall sales are not included: your login has no Stall Report access.</Text>}
      {!!fig && !hasProfit(fig) && <Text style={s.heroNote}>Cost and profit were not returned by the server.</Text>}
      <ProfitFigures fig={fig} dark large columns={four ? 4 : 2}
        labels={{ revenue: 'Combined Sales Revenue', cost: 'Combined Cost', profit: loss ? 'Combined Loss' : 'Combined Profit', margin: 'Combined Profit Margin' }} />
    </LinearGradient>
  );
}

// Daily trend: normal, stall and combined sales per day (values straight from the API)
function CombinedBars({ data, height = 190 }) {
  const [hover, setHover] = useState(null);
  const vals = data.flatMap((d) => SERIES.map((x) => d[x.key] || 0));
  const max = Math.max(1, ...vals);
  const step = (() => { const raw = max / 3; const p = 10 ** Math.floor(Math.log10(raw)); return Math.ceil(raw / p) * p; })();
  const top = step * 3;
  const on = hover !== null ? data[hover] : null;
  const any = data.some((d) => SERIES.some((x) => d[x.key] !== null));
  if (!data.length || !any) {
    return <Text style={s.cardSub}>{data.length ? 'Daily normal / stall / combined sales were not returned by the server.' : 'No sales in the last 14 days.'}</Text>;
  }
  return (
    <View>
      <View style={s.legend}>
        {SERIES.map((x, i) => (
          <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 16, marginBottom: 4 }}>
            <View style={[s.legDot, { backgroundColor: x.color }]} /><Text style={s.legT}>{x.label}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', marginTop: 8 }}>
        <View style={{ width: 44, height, justifyContent: 'space-between' }}>
          {[3, 2, 1, 0].map((i) => <Text key={i} style={s.yLabel}>{short(step * i)}</Text>)}
        </View>
        <View style={{ flex: 1, height }}>
          {[0, 1, 2, 3].map((i) => <View key={i} style={[s.grid, { top: (height / 3) * i - (i === 3 ? 1 : 0) }]} />)}
          <View style={s.cols}>
            {data.map((d, i) => (
              <Pressable key={d.date} style={s.col} onHoverIn={() => setHover(i)} onHoverOut={() => setHover(null)} onPress={() => setHover(hover === i ? null : i)}
                accessibilityLabel={`${dayLabel(d.date)}: normal ${moneyOrDash(money, d.normal)}, stall ${moneyOrDash(money, d.stall)}, combined ${moneyOrDash(money, d.combined)}`}>
                {hover === i && <View style={s.colOn} />}
                <View style={s.pair}>
                  {SERIES.map((x) => (
                    <View key={x.key} style={[s.cbar, { height: d[x.key] > 0 ? Math.max(3, (d[x.key] / top) * height) : 0, backgroundColor: x.color, opacity: hover === null || hover === i ? 1 : 0.45 }]} />
                  ))}
                </View>
              </Pressable>
            ))}
          </View>
          {on && (
            <View pointerEvents="none" style={[s.tip, SHADOW.lg, hover > data.length / 2 ? { left: 6 } : { right: 6 }]}>
              <Text style={s.tipTitle}>{dayLabel(on.date)}</Text>
              {SERIES.map((x) => (
                <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', marginTop: 3 }}>
                  <View style={[s.legDot, { backgroundColor: x.key === 'combined' ? COLORS.inkText : x.color, width: 8, height: 8 }]} />
                  <Text style={[s.tipS, { flex: 1, marginTop: 0 }]}>{x.label}</Text>
                  <Text style={[s.tipS, { color: COLORS.inkText, fontWeight: '800', marginTop: 0 }]}>{moneyOrDash(money, on[x.key])}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      </View>
      <View style={{ flexDirection: 'row', marginLeft: 44, marginTop: 6 }}>
        {data.map((d, i) => <Text key={d.date} style={[s.xLabel, hover === i && { color: COLORS.text, fontWeight: '800' }]} numberOfLines={1}>{i % 2 === 0 ? Number(String(d.date).slice(8)) : ''}</Text>)}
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
    const SEC = dashboardSections(d);
    const dailyTrend = trendOf(d);
    const duo = room >= 760;          // normal | stall side by side
    const CL = d.collections || null;
    const advHeld = CL ? num(CL.advance_held) || 0 : 0;
    const overdue = CL ? num(CL.overdue) || 0 : 0;
    const tiles = [
      { icon: 'cash-register', color: COLORS.primary, label: 'Today', value: money(d.today.sales), hint: `${plural(d.today.invoices, 'invoice')} · ${fmt(d.today.packs)} pkt · without GST`, onPress: can('sales_invoice', 'view') ? go('InvoiceList') : undefined },
      { icon: 'trending-up', color: COLORS.info, label: 'Net sales this month', value: money(M.net), hint: M.returns ? `Returns ${money(M.returns)}` : plural(M.invoices, 'invoice') },
      { icon: loss ? 'trending-down' : 'finance', color: loss ? COLORS.danger : COLORS.ok, label: loss ? 'Loss this month' : 'Profit this month', value: money(M.profit),
        hint: num(M.margin_percent) !== null ? `${pctOrDash(num(M.margin_percent))} margin` : undefined, onPress: can('profit_report', 'view') ? go('BusinessReport') : undefined },
      { icon: 'account-cash-outline', color: COLORS.warn, label: 'To collect', value: money(d.receivable), hint: advHeld > 0 ? `Advance held ${money(advHeld)}` : overdue > 0 ? `Overdue ${money(overdue)}` : 'from customers', onPress: can('customer_receipt', 'view') ? go('ReceiptList') : undefined },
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

        {/* ---------- A normal sales | B stall sales ---------- */}
        <View style={{ flexDirection: duo ? 'row' : 'column', marginHorizontal: duo ? -8 : 0, marginTop: 10, marginBottom: duo ? 16 : 0 }}>
          <FadeIn from={10} style={duo ? { flex: 1, marginHorizontal: 8 } : { marginBottom: 16 }}>
            <SalesSection tag="NORMAL" title="Normal Sales" sub="Invoices to customers · this month" icon="cash-register" color={NORMAL_C} fig={SEC.normal}
              emptyText="No normal sales this month." labels={{ revenue: 'Normal Sales Revenue', cost: 'Normal Sales Cost', profit: 'Normal Sales Profit', margin: 'Normal Sales Margin' }} />
          </FadeIn>
          <FadeIn from={10} delay={60} style={duo ? { flex: 1, marginHorizontal: 8 } : { marginBottom: 16 }}>
            <SalesSection tag="STALL" title="Stall Sales" sub="Sold at stalls · this month" icon="storefront-outline" color={STALL_C} fig={SEC.stall}
              emptyText="No stall sales this month." labels={{ revenue: 'Stall Sales Revenue', cost: 'Stall Sales Cost', profit: 'Stall Sales Profit', margin: 'Stall Profit Margin' }} />
          </FadeIn>
        </View>

        {/* ---------- C combined ---------- */}
        <FadeIn from={10} delay={100} style={{ marginBottom: 16 }}>
          <CombinedSection fig={SEC.combined} four={room >= 1000} stallHidden={!!(SEC.stall && SEC.stall.noAccess)} />
        </FadeIn>
        <FadeIn from={10} delay={120} style={{ marginBottom: 16 }}>
          <Card title="Daily sales · normal, stall and combined" icon="chart-line" sub={`Last 14 days · ${isPhone ? 'tap' : 'hover'} a day`}>
            <CombinedBars data={dailyTrend} />
          </Card>
        </FadeIn>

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
          <FadeIn from={10} style={col(1.3)}>
            <Card title="Collections & advance" icon="cash-multiple" sub="Money billed, received and still to come · this month" style={{ flex: 1 }}
              right={can('customer_receipt', 'view') && <Pressable onPress={go('ReceiptList')}><Text style={s.link}>Receipts</Text></Pressable>}>
              {!CL && <Text style={s.cardSub}>Collection / advance figures were not returned by the server.</Text>}
              {[
                ['Billed with GST (invoices)', mOrD(CL && CL.billed_with_gst), false],
                ['  of which GST', mOrD(CL && CL.gst_billed), false],
                ['Received against invoices', mOrD(CL && CL.received_invoice), false],
                ['Advance received', mOrD(CL && CL.advance_received), false],
                ['Advance adjusted in invoices', mOrD(CL && CL.advance_adjusted), false],
                ['Advance still held (not adjusted)', mOrD(CL && CL.advance_held), true],
                ['Invoices + opening to collect', mOrD(CL && CL.receivable_gross), false],
                ['Net to collect (after advance)', mOrD(CL && CL.receivable_net), true],
                [`Overdue${CL && num(CL.overdue_count) ? ` · ${plural(num(CL.overdue_count), 'invoice')}` : ''}`, mOrD(CL && CL.overdue), false],
                ['Due in next 7 days', mOrD(CL && CL.due_7d), false],
              ].map(([l, v, strong]) => (
                <View key={l} style={[s.line, strong && s.lineStrong]}>
                  <Text style={[s.lineL, strong && { color: COLORS.text, fontWeight: '700' }]}>{l}</Text>
                  <Text style={[s.lineV, l.startsWith('Overdue') && overdue > 0 && { color: COLORS.danger }, l.startsWith('Advance still') && advHeld > 0 && { color: COLORS.info }]}>{v}</Text>
                </View>
              ))}
              {!!CL && Array.isArray(CL.by_mode) && CL.by_mode.length > 0 && (
                <Text style={[s.cardSub, { marginTop: 10 }]}>{`Received by mode: ${CL.by_mode.map((m) => `${String(m.mode).replace(/_/g, ' ').toLowerCase()} ${money(m.amount)}`).join(' · ')}`}</Text>
              )}
            </Card>
          </FadeIn>
          <FadeIn from={10} delay={60} style={col(1)}>
            <Card title="Orders pipeline" icon="clipboard-list-outline" sub="Open sales orders and the advance taken on them" style={{ flex: 1 }}>
              {[
                ['Orders to accept', fmt(d.orders.to_accept)],
                ['Orders to deliver', fmt(d.orders.to_deliver)],
                ['Open order value (with GST)', mOrD(d.orders.open_value)],
                ['Advance taken on open orders', mOrD(d.orders.advance_received)],
                ['Balance to receive on delivery', mOrD(d.orders.balance_after_advance)],
              ].map(([l, v]) => (
                <View key={l} style={s.line}>
                  <Text style={s.lineL}>{l}</Text>
                  <Text style={s.lineV}>{v}</Text>
                </View>
              ))}
              {Array.isArray(d.orders.open_list) && d.orders.open_list.length > 0 && (
                <View style={{ marginTop: 10 }}>
                  <Text style={[s.cardSub, { fontWeight: '800', marginBottom: 2 }]}>Open orders · advance taken</Text>
                  {d.orders.open_list.map((o) => (
                    <Pressable key={o.id} onPress={can('sales_order', 'view') ? go('SalesOrderDetail', { id: o.id }) : undefined} style={({ hovered }) => [s.rank, hovered && { backgroundColor: COLORS.surface2 }]}>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.rankT} numberOfLines={1}>{`${o.order_no} · ${o.customer_name}`}</Text>
                        <Text style={s.cardSub} numberOfLines={1}>{`Order ${mOrD(o.total_amount)} · Advance ${mOrD(o.advance_amount)}`}</Text>
                      </View>
                      <View style={{ alignItems: 'flex-end', marginLeft: 12 }}>
                        <Text style={[s.rankV, { marginLeft: 0, color: num(o.advance_amount) > 0 ? COLORS.info : COLORS.text }]}>{mOrD(o.advance_amount)}</Text>
                        <Text style={s.cardSub}>{`Balance ${mOrD(o.balance)}`}</Text>
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
              {d.orders.open_value === undefined && <Text style={[s.cardSub, { marginTop: 8 }]}>Open order value / advance not returned by the server.</Text>}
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
  // normal / stall section tag
  tag: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginLeft: 8 },
  tagT: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.8 },
  // combined card
  hero: { borderRadius: 20, padding: 20, overflow: 'hidden' },
  heroBar: { position: 'absolute', left: 0, right: 0, top: 0, height: 3, backgroundColor: COLORS.accent },
  heroHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  heroIcon: { width: 34, height: 34, borderRadius: 10, backgroundColor: 'rgba(233,162,31,0.14)', alignItems: 'center', justifyContent: 'center', marginRight: 11 },
  heroTitle: { fontFamily: FONT.display, fontSize: 16.5, fontWeight: '800', color: '#fff', letterSpacing: -0.2 },
  heroSub: { fontSize: 12.5, fontWeight: '500', color: 'rgba(255,255,255,0.6)', marginTop: 1 },
  heroPill: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, marginLeft: 8 },
  heroPillT: { fontSize: 13, fontWeight: '700', marginLeft: 4 },
  heroNote: { fontSize: 12.5, color: 'rgba(255,255,255,0.6)', marginBottom: 4 },
  // daily combined bars
  legend: { flexDirection: 'row', flexWrap: 'wrap' },
  legDot: { width: 10, height: 10, borderRadius: 3, marginRight: 6 },
  legT: { fontSize: 12.5, fontWeight: '600', color: COLORS.textSoft },
  pair: { width: '88%', flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'center' },
  cbar: { flex: 1, maxWidth: 9, marginHorizontal: 0.5, borderTopLeftRadius: 3, borderTopRightRadius: 3 },
});