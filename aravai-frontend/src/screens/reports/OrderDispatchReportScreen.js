// Sales Reports: "Orders & Dispatch" and "Customer sales" share this page, so no new route is needed.
// Orders & Dispatch: every order of the period - how many packets were ordered, how many were sent and what is left to send.
//   Tabs: Order wise | Customer wise | Date wise (all worked out from the same orders). Tap a row = its orders with products and dispatches.
//   Data: GET /sales/report/order-dispatch. "Sent" = dispatched packets as of today, not only the ones sent inside the period.
import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import useLayout from '../../hooks/useLayout';
import Badge from '../../components/Badge';
import DateField from '../../components/DateField';
import EmptyView from '../../components/EmptyView';
import FilterChips from '../../components/FilterChips';
import LoadingView from '../../components/LoadingView';
import ModalShell from '../../components/ModalShell';
import PageToolbar from '../../components/PageToolbar';
import SelectField from '../../components/SelectField';
import StatCard from '../../components/StatCard';
import DataTable from '../../components/ui/DataTable';
import CustomerSalesReport from '../../components/sales/CustomerSalesReport';
import { COLORS } from '../../theme';

const pad2 = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const isDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t || '');
const dmy = (t) => (t ? String(t).split('-').reverse().join('-') : '');
const nf = (x) => Number(x || 0).toLocaleString('en-IN');
const sum = (l, f) => l.reduce((a, x) => a + f(x), 0);
const many = (x, w) => `${nf(x)} ${w}${x === 1 ? '' : 's'}`;

const periods = () => {
  const x = new Date(); const y = x.getFullYear(); const m = x.getMonth(); const fy = m >= 3 ? y : y - 1;
  return [['Today', ymd(x), ymd(x)], ['This month', ymd(new Date(y, m, 1)), ymd(x)], ['Last month', ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))], ['This year', `${fy}-04-01`, ymd(x)]];   // year = April to March
};

const STATE = { FULL: ['ok', 'Fully sent'], PART: ['warn', 'Partly sent'], NONE: ['danger', 'Not sent'] };
const TABS = [['order', 'Order wise', 'clipboard-list-outline'], ['customer', 'Customer wise', 'account-group-outline'], ['date', 'Date wise', 'calendar-month-outline']];

// figures of one or many orders
const figures = (orders) => {
  const f = { orders: orders.length, full: 0, part: 0, none: 0, ordered: 0, sent: 0, left: 0, trips: 0, delivered: 0 };
  orders.forEach((o) => {
    f[{ FULL: 'full', PART: 'part', NONE: 'none' }[o.state]] += 1;
    f.ordered += o.ordered; f.sent += o.sent; f.left += o.left;
    f.trips += o.dispatches.length; f.delivered += o.dispatches.filter((n) => n.status === 'DELIVERED').length;   // cancelled dispatches are not sent by the server
  });
  return f;
};
const withFigures = (o) => {
  const ordered = sum(o.items, (i) => i.ordered); const sent = sum(o.items, (i) => i.dispatched);
  return { ...o, ordered, sent, left: o.fully ? 0 : sum(o.items, (i) => i.pending), state: o.fully ? 'FULL' : sent > 0 ? 'PART' : 'NONE' };
};
const group = (orders, keyOf) => {
  const m = new Map();
  orders.forEach((o) => { const k = keyOf(o); if (!m.has(k)) m.set(k, []); m.get(k).push(o); });
  return [...m.entries()].map(([id, list]) => ({ id: String(id), customer_name: list[0].customer_name, date: list[0].order_date, list, ...figures(list) }));
};

const Num = ({ v, color, bold }) => <Text style={[s.num, { color: v ? color || COLORS.text : COLORS.greyLight }, bold && s.big]}>{v ? nf(v) : '-'}</Text>;
// a number column. bold = the main number of the row
const N = (key, title, color, bold) => ({ key, title, flex: 1, align: 'right', sort: (r) => r[key], exportText: (r) => String(r[key]), render: (r) => <Num v={r[key]} color={r.total && !color ? COLORS.text : color} bold={bold || r.total} /> });
const T = (key, title, flex, get, soft) => ({ key, title, ...(flex > 20 ? { width: flex } : { flex }), sort: (r) => r[key], exportText: (r, i) => (r.total && !get(r, i) ? '' : String(get(r, i) || '')), render: (r, i) => <Text style={[soft ? s.soft : s.name, r.total && s.big]} numberOfLines={2}>{get(r, i) || ' '}</Text> });
const SNO = { key: 'sno', title: 'S.No', width: 62, align: 'center', sort: false, exportText: (r, i) => (r.total ? '' : String(i + 1)), render: (r, i) => <Text style={s.soft}>{r.total ? ' ' : i + 1}</Text> };
const VIEW = { key: 'view', title: 'Action', width: 104, align: 'center', sort: false, export: false, render: (r) => (r.total ? ' ' : <View style={s.view}><MCI name="eye-outline" size={17} color={COLORS.primary} /><Text style={s.viewT}>View</Text></View>) };
const STATUS = { key: 'state', title: 'Status', width: 130, sort: (r) => r.left, exportText: (r) => (r.total ? '' : STATE[r.state][1]), render: (r) => (r.total ? ' ' : <Badge tone={STATE[r.state][0]} text={STATE[r.state][1]} />) };
const PACKETS = [N('ordered', 'Packets Ordered', null, true), N('sent', 'Packets Sent', COLORS.ok), N('left', 'Left To Send', COLORS.warn)];
const COUNTS = [N('orders', 'Orders'), N('full', 'Fully Sent', COLORS.ok), N('part', 'Partly Sent', COLORS.warn), N('none', 'Not Sent', COLORS.danger)];
const COLUMNS = {
  order: [SNO, T('order_no', 'Order', 1.5, (r) => (r.total ? 'Total' : r.order_no)), T('order_date', 'Date', 112, (r) => (r.total ? '' : dmy(r.order_date)), true), T('customer_name', 'Customer', 1.6, (r) => (r.total ? many(r.orders, 'order') : r.customer_name)),
    ...PACKETS, N('trips', 'Dispatches'), N('delivered', 'Delivered', COLORS.ok), STATUS, VIEW],
  customer: [SNO, T('customer_name', 'Customer', 1.8, (r) => (r.total ? 'Total' : r.customer_name)), ...COUNTS, ...PACKETS, N('trips', 'Dispatches'), N('delivered', 'Delivered', COLORS.ok), VIEW],
  date: [SNO, T('date', 'Date', 124, (r) => (r.total ? 'Total' : dmy(r.date))), T('customers', 'Customers', 1.8, (r) => (r.total ? '' : [...new Set(r.list.map((o) => o.customer_name))].join(', ')), true), ...COUNTS, ...PACKETS, VIEW],
};
const SORT = { order: (a, b) => (a.order_date < b.order_date ? 1 : a.order_date > b.order_date ? -1 : b.id - a.id), customer: (a, b) => b.ordered - a.ordered, date: (a, b) => (a.date < b.date ? 1 : -1) };

// one order in the popup: products (ordered / sent / left) and its dispatches
function OrderCard({ o, onOpen }) {
  const cols = ['Ordered', 'Sent', 'Left'];
  return (
    <View style={s.oCard}>
      <View style={s.oHead}>
        <View style={{ flex: 1, minWidth: 0 }}><Text style={s.oNo}>{o.order_no}</Text><Text style={s.sub}>{`${o.customer_name} · ${dmy(o.order_date)}`}</Text></View>
        <Badge tone={STATE[o.state][0]} text={STATE[o.state][1]} />
      </View>
      <View style={[s.oRow, s.oTh]}><Text style={[s.th, { flex: 1 }]}>Product</Text>{cols.map((c) => <Text key={c} style={[s.th, s.oNum]}>{c}</Text>)}</View>
      {o.items.map((i, k) => (
        <View key={`${i.product}-${k}`} style={s.oRow}>
          <Text style={[s.name, { flex: 1 }]}>{i.product}</Text>
          <Text style={[s.num, s.oNum]}>{nf(i.ordered)}</Text>
          <Text style={[s.num, s.oNum, { color: i.dispatched ? COLORS.ok : COLORS.greyLight }]}>{i.dispatched ? nf(i.dispatched) : '-'}</Text>
          <Text style={[s.num, s.oNum, { color: i.pending ? COLORS.warn : COLORS.greyLight }]}>{i.pending ? nf(i.pending) : '-'}</Text>
        </View>
      ))}
      <Text style={s.oSec}>Dispatches</Text>
      {!o.dispatches.length && <Text style={s.sub}>Nothing sent yet</Text>}
      {o.dispatches.map((n) => (
        <View key={n.dispatch_no} style={s.trip}>
          <MCI name="truck-outline" size={18} color={COLORS.info} />
          <View style={{ flex: 1, minWidth: 0 }}><Text style={s.name}>{n.dispatch_no}</Text><Text style={s.sub}>{[dmy(n.date), many(n.qty, 'packet'), n.vehicle_no].filter(Boolean).join(' · ')}</Text></View>
          <Badge tone={n.status === 'DELIVERED' ? 'ok' : 'info'} text={n.status === 'DELIVERED' ? 'Delivered' : 'On the way'} />
        </View>
      ))}
      {!!onOpen && <Pressable onPress={() => onOpen(o)} accessibilityRole="button" accessibilityLabel={`Open order ${o.order_no}`} style={({ hovered }) => [s.view, { alignSelf: 'flex-start', marginTop: 12 }, hovered && { backgroundColor: COLORS.primarySoft }]}><MCI name="open-in-new" size={16} color={COLORS.primary} /><Text style={s.viewT}>Open order</Text></Pressable>}
    </View>
  );
}

const PAGES = [{ value: 'orders', label: 'Orders & Dispatch' }, { value: 'customers', label: 'Customer sales' }];
export default function OrderDispatchReportScreen({ navigation }) {
  const [page, setPage] = useState('orders');
  const { pad } = useLayout();
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <View style={{ paddingHorizontal: pad, paddingTop: 8, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border }}><FilterChips value={page} onChange={setPage} options={PAGES} /></View>
      {page === 'customers' ? <CustomerSalesReport /> : <OrderDispatchReport navigation={navigation} />}
    </View>
  );
}

function OrderDispatchReport({ navigation }) {
  const { can } = useAuth();
  const { isPhone, isWide, contentWidth, width, pad } = useLayout();
  const roomy = (isWide ? contentWidth : width) >= 1000;
  const quick = periods();
  const [from, setFrom] = useState(quick[1][1]);
  const [to, setTo] = useState(quick[1][2]);
  const [customerId, setCustomerId] = useState('');
  const [tab, setTab] = useState('order');
  const [state, setState] = useState('');          // '' = all | FULL | PART | NONE | LEFT (partly + not sent)
  const [search, setSearch] = useState('');
  const [d, setD] = useState(null);
  const [customerList, setCustomerList] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [tick, setTick] = useState(0);
  const [open, setOpen] = useState(null);          // { title, sub, list }

  useEffect(() => {
    if (!isDate(from) || !isDate(to)) return undefined;
    let live = true;   // a slow answer of older dates never replaces a newer one
    setLoading(true);
    api.get('/sales/report/order-dispatch', { params: { from, to, customer_id: customerId || undefined } })
      .then((r) => { if (live) { setD(r.data.data); setCustomerList(r.data.data.customers); setError(''); } })
      .catch((e) => { if (live) { setD(null); setError(errMsg(e)); } })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [from, to, customerId, tick]);

  // search first (cards follow it), then the status chip
  const found = useMemo(() => {
    const t = search.trim().toLowerCase();
    const all = d ? d.orders.map(withFigures) : [];
    return t ? all.filter((o) => [o.order_no, o.customer_name, ...o.items.map((i) => i.product), ...o.dispatches.map((n) => n.dispatch_no)].some((x) => String(x || '').toLowerCase().includes(t))) : all;
  }, [d, search]);
  const list = useMemo(() => found.filter((o) => !state || (state === 'LEFT' ? o.state !== 'FULL' : o.state === state)), [found, state]);
  const rows = useMemo(() => (tab === 'order' ? list.map((o) => ({ ...o, orders: 1, trips: o.dispatches.length, delivered: o.dispatches.filter((n) => n.status === 'DELIVERED').length }))
    : group(list, tab === 'customer' ? (o) => o.customer_id : (o) => o.order_date)).sort(SORT[tab]), [list, tab]);
  const F = figures(found);
  const total = { id: 'total', total: true, ...figures(list) };

  const view = (r) => setOpen(tab === 'order' ? { title: r.order_no, sub: r.customer_name, list: [r] }
    : { title: tab === 'customer' ? r.customer_name : dmy(r.date), sub: many(r.list.length, 'order'), list: r.list });
  const openOrder = (o) => { setOpen(null); navigation.navigate('SalesOrderDetail', { id: o.id }); };
  const pick = (v) => { setTab('order'); setState(v); };   // tap a card = see those orders

  const customers = [{ value: '', label: 'All customers' }, ...customerList.map((c) => ({ value: c.id, label: c.customer_name }))];
  const field = (label, node, w) => <View key={label} style={roomy ? { width: w } : { flexGrow: 1, flexBasis: label === 'Customer' ? '100%' : 130 }}><Text style={s.label}>{label}</Text><View style={s.field}>{node}</View></View>;
  const filters = (
    <View style={s.filters}>
      {field('From', <DateField label="" value={from} onChangeText={setFrom} max={to || undefined} />, 170)}
      {field('To', <DateField label="" value={to} onChangeText={setTo} min={from || undefined} />, 170)}
      {field('Customer', <SelectField label="" value={customerId} options={customers} onChange={setCustomerId} />, 260)}
      <FilterChips style={{ flexShrink: 1, marginBottom: roomy ? 2 : 0 }} value={(quick.find((x) => x[1] === from && x[2] === to) || [])[0]} onChange={(v) => { const x = quick.find((y) => y[0] === v); setFrom(x[1]); setTo(x[2]); }} options={quick.map((x) => ({ value: x[0], label: x[0] }))} />
    </View>
  );
  const cards = [
    ['clipboard-list-outline', COLORS.info, nf(F.orders), 'Orders', `${nf(F.ordered)} packets ordered`, ''],
    ['check-circle-outline', COLORS.ok, nf(F.full), 'Fully sent', 'nothing left to send', 'FULL'],
    ['clock-outline', COLORS.warn, nf(F.part + F.none), 'Still to send', `${nf(F.part)} partly, ${nf(F.none)} not sent`, 'LEFT'],
    ['package-variant-closed', COLORS.primary, nf(F.left), 'Packets left to send', `${nf(F.sent)} sent already`],
    ['truck-check-outline', COLORS.ok, `${nf(F.delivered)} of ${nf(F.trips)}`, 'Dispatches delivered', F.trips - F.delivered > 0 ? `${nf(F.trips - F.delivered)} on the way` : 'nothing on the way'],
  ];
  const header = (
    <View>
      {isPhone && filters}
      <ScrollView horizontal={!roomy} showsHorizontalScrollIndicator={false} contentContainerStyle={roomy && { flex: 1 }} style={{ flexGrow: 0, marginBottom: 14 }}>
        <View style={{ flexDirection: 'row', gap: 12, flex: roomy ? 1 : undefined }}>
          {cards.map(([icon, color, value, label, hint, v]) => <View key={label} style={roomy ? { flex: 1 } : { width: 180 }}><StatCard compact={!roomy} icon={icon} color={color} value={value} label={label} hint={hint} active={!!v && state === v} onPress={v === undefined ? undefined : () => pick(v)} /></View>)}
        </View>
      </ScrollView>
    </View>
  );
  const bar = <FilterChips value={state} onChange={setState} options={[{ value: '', label: 'All', count: F.orders }, { value: 'LEFT', label: 'Still to send', count: F.part + F.none }, { value: 'PART', label: 'Partly sent', count: F.part }, { value: 'NONE', label: 'Not sent', count: F.none }, { value: 'FULL', label: 'Fully sent', count: F.full }]} />;
  const card = (r) => ({
    title: tab === 'order' ? r.order_no : tab === 'customer' ? r.customer_name : dmy(r.date), subtitle: tab === 'order' ? `${r.customer_name} · ${dmy(r.order_date)}` : many(r.orders, 'order'), right: nf(r.ordered), rightSub: 'packets ordered',
    meta: [{ icon: 'truck-outline', text: `Sent ${nf(r.sent)}  ·  ${r.left ? `Left ${nf(r.left)}` : 'Nothing left'}`, color: r.left ? COLORS.warn : COLORS.ok }, tab !== 'order' ? { icon: 'clipboard-list-outline', text: `Fully ${r.full}  ·  Partly ${r.part}  ·  Not sent ${r.none}` } : null],
    badges: tab === 'order' ? [<Badge key="s" tone={STATE[r.state][0]} text={STATE[r.state][1]} />] : [],
  });

  return (
    <View style={{ flex: 1 }}>
      <PageToolbar icon="truck-outline" title="Orders & Dispatch" desc="How many packets were ordered in this period, how many are sent and what is left to send, as of today." search={search} onSearch={setSearch} placeholder="Search order / customer / product">
        {!isPhone && <View style={{ marginTop: 16 }}>{filters}</View>}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabs} contentContainerStyle={{ flexGrow: 1 }}>
          {TABS.map(([k, label, icon]) => {
            const on = tab === k;
            return (
              <Pressable key={k} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={label} style={({ hovered }) => [s.tab, on && s.tabOn, hovered && !on && { backgroundColor: COLORS.surface2 }]}>
                <MCI name={icon} size={17} color={on ? COLORS.primary : COLORS.grey} /><Text style={[s.tabT, on && { color: COLORS.primary }]}>{label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      </PageToolbar>

      {!d && isPhone && <View style={{ paddingHorizontal: pad, paddingTop: 12 }}>{filters}</View>}
      {error ? <EmptyView error={error} onRetry={() => setTick((x) => x + 1)} /> : !d ? <LoadingView /> : (
        <View style={{ flex: 1, opacity: loading ? 0.55 : 1 }}>
          <DataTable key={tab} paginate grid pageScroll header={header} barLeft={bar} columns={COLUMNS[tab]} data={rows} totalRow={total} keyExtractor={(r) => String(r.id)} noun={{ order: 'order', customer: 'customer', date: 'day' }[tab]} card={card} onRowPress={view}
            exportTitle={`Orders and Dispatch ${dmy(d.from)} to ${dmy(d.to)}`} onRefresh={() => setTick((x) => x + 1)} refreshing={false}
            emptyIcon="truck-outline" emptyTitle={search || state ? 'Nothing found' : 'No orders in this period'} emptyMessage={search || state ? 'Clear the search or choose All.' : 'Choose other dates above.'} />
        </View>
      )}

      <ModalShell visible={!!open} onDismiss={() => setOpen(null)} icon="clipboard-list-outline" maxWidth={720} title={open ? open.title : ''} subtitle={open ? open.sub : ''}>
        <View>{(open ? open.list : []).map((o) => <OrderCard key={o.id} o={o} onOpen={can('sales_order', 'view') ? openOrder : null} />)}</View>
      </ModalShell>
    </View>
  );
}

const s = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12, marginBottom: 4 },
  label: { fontSize: 12.5, fontWeight: '700', color: COLORS.grey, marginBottom: 4 },
  field: { height: 58, overflow: 'hidden', justifyContent: 'flex-start' },
  tabs: { marginTop: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border, flexGrow: 0 },
  tab: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, height: 42, borderBottomWidth: 2.5, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: COLORS.primary },
  tabT: { marginLeft: 7, fontSize: 14, fontWeight: '700', color: COLORS.grey },
  name: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  soft: { fontSize: 13.5, fontWeight: '600', color: COLORS.textSoft, fontVariant: ['tabular-nums'] },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  num: { fontSize: 14.5, fontWeight: '700', color: COLORS.text, textAlign: 'right', fontVariant: ['tabular-nums'] },
  big: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  view: { flexDirection: 'row', alignItems: 'center', height: 36, paddingHorizontal: 13, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  viewT: { marginLeft: 6, fontSize: 13.5, fontWeight: '800', color: COLORS.primary },
  // popup
  oCard: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 16, marginBottom: 12, backgroundColor: '#fff' },
  oHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 },
  oNo: { fontSize: 16.5, fontWeight: '800', color: COLORS.text },
  oRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  oTh: { minHeight: 36, backgroundColor: COLORS.greyBg, borderRadius: 8, borderBottomWidth: 0 },
  th: { fontSize: 12, fontWeight: '700', color: COLORS.grey },
  oNum: { width: 74, textAlign: 'right' },
  oSec: { fontSize: 13, fontWeight: '800', color: COLORS.text, marginTop: 16, marginBottom: 6 },
  trip: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 10, backgroundColor: COLORS.surface2, padding: 11, marginBottom: 6 },
});
