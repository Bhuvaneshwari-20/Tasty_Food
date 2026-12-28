import React, { useEffect, useMemo, useState } from 'react';
import { View, ScrollView, StyleSheet, Platform, Pressable } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import DateField from '../../components/DateField';
import SelectField from '../../components/SelectField';
import EmptyView from '../../components/EmptyView';
import ModalShell from '../../components/ModalShell';
import { GradBar } from '../../components/ViewParts';
import { VIEW, COLORS } from '../../theme';
import FilterChips from '../../components/FilterChips';
import CustomerSalesReport from '../../components/sales/CustomerSalesReport';

/* Orders & Dispatch Details: choose dates + customer, press "View Report".
 * Two views: Customer-wise (one row per customer: orders, dispatch status, deliveries) and Date-wise
 * (one row per customer and order date, with the products ordered / dispatched). The eye icon opens the orders of that row,
 * the cards on top open all received / dispatched / pending orders. Print and Export to Excel (CSV). */
// look and colors match the Sales Dashboard (white cards on a warm page, red accents)
const NAVY = '#B91C1C';
const LIGHT = '#FDF3F1';
const LINE = '#ECE7E3';
const PAGE = '#F6F4F1';
const pad2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
const monthStart = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-01`; };
const isDate = (t) => /^\d{4}-\d{2}-\d{2}$/.test(t);
const dmy = (t) => (t ? t.split('-').reverse().join('-') : '');
const stamp = (iso) => {
  const d = iso ? new Date(iso) : new Date();
  const mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getMonth()];
  let h = d.getHours(); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12;
  return `${pad2(d.getDate())}-${mon}-${d.getFullYear()} ${pad2(h)}:${pad2(d.getMinutes())} ${ap}`;
};
const remark = (r) => (r.pending ? `${r.pending} order${r.pending > 1 ? 's' : ''} pending` : '-');

// products of some orders added together: "Chilli Powder 100g × 20"
function products(orders, field) {
  const m = new Map();
  orders.forEach((o) => o.items.forEach((i) => { if (i[field] > 0) m.set(i.product, (m.get(i.product) || 0) + i[field]); }));
  return [...m.entries()].map(([name, qty]) => `${name} × ${qty}`);
}
const ordersOf = (d, row) => d.orders.filter((o) => row.order_ids.includes(o.id));

// Customer-wise summary: one row per customer, worked out from the orders of the period (no extra API call)
function byCustomer(d) {
  const m = new Map();
  d.orders.forEach((o) => {
    if (!m.has(o.customer_id)) m.set(o.customer_id, { customer_id: o.customer_id, customer_name: o.customer_name, orders: 0, full: 0, partial: 0, none: 0, deliveries: 0, delivered: 0, pkOrdered: 0, pkSent: 0 });
    const r = m.get(o.customer_id);
    const ordered = o.items.reduce((t, i) => t + i.ordered, 0);
    const sent = o.items.reduce((t, i) => t + i.dispatched, 0);
    r.orders += 1;
    if (o.fully) r.full += 1; else if (sent > 0) r.partial += 1; else r.none += 1;
    r.deliveries += o.dispatches.length;                                          // dispatch notes (cancelled ones are not counted by the server)
    r.delivered += o.dispatches.filter((n) => n.status === 'DELIVERED').length;
    r.pkOrdered += ordered; r.pkSent += sent;
  });
  return [...m.values()].sort((a, b) => a.customer_name.localeCompare(b.customer_name));
}
const CCOLS = [
  { key: 'sno', label: 'S.No', w: 60, center: true },
  { key: 'customer_name', label: 'Customer Name', w: 220 },
  { key: 'orders', label: 'Total Orders', w: 100, center: true },
  { key: 'full', label: 'Fully Dispatched', w: 120, center: true },
  { key: 'partial', label: 'Partly Dispatched', w: 120, center: true },
  { key: 'none', label: 'Not Dispatched', w: 120, center: true },
  { key: 'deliveries', label: 'Deliveries (Dispatch Notes)', w: 150, center: true },
  { key: 'delivered', label: 'Delivered', w: 100, center: true },
  { key: 'pkOrdered', label: 'Packets Ordered', w: 120, center: true },
  { key: 'pkSent', label: 'Packets Dispatched', w: 130, center: true },
  { key: 'view', label: 'View', w: 80, center: true },
];
const CW = CCOLS.reduce((t, c) => t + c.w, 0);

const COLS = [
  { key: 'sno', label: 'S.No', w: 60, center: true },
  { key: 'customer_name', label: 'Customer Name', w: 200 },
  { key: 'date', label: 'Date', w: 110, center: true },
  { key: 'received', label: 'Orders Received', w: 270 },
  { key: 'dispatched', label: 'Orders Dispatched', w: 270 },
  { key: 'pending', label: 'Pending', w: 90, center: true },
  { key: 'remarks', label: 'Remarks', w: 140, center: true },
  { key: 'view', label: 'View', w: 80, center: true },
];
const W = COLS.reduce((t, c) => t + c.w, 0);

// plain text of a cell (print / Excel): products joined with the separator
function cellText(d, r, k, i, sep) {
  if (k === 'sno') return String(i + 1);
  if (k === 'date') return dmy(r.date);
  if (k === 'remarks') return remark(r);
  if (k === 'received') return products(ordersOf(d, r), 'ordered').join(sep) || '-';
  if (k === 'dispatched') return products(ordersOf(d, r), 'dispatched').join(sep) || '-';
  if (k === 'view') return '';
  return String(r[k]);
}

// head / rows / total of the chosen view as plain text (used by Print and Excel); sep joins the products of one cell
function buildTable(d, mode, sep) {
  if (mode === 'customer') {
    const rows = byCustomer(d);
    const cols = CCOLS.filter((c) => c.key !== 'view');
    const t = (k) => rows.reduce((a, r) => a + r[k], 0);
    return { cols, rows: rows.map((r, i) => cols.map((c) => (c.key === 'sno' ? String(i + 1) : String(r[c.key])))),
      total: cols.map((c, n) => (n === 0 ? '' : n === 1 ? 'Total' : String(t(c.key)))) };
  }
  const cols = COLS.filter((c) => c.key !== 'view');
  return { cols, rows: d.rows.map((r, i) => cols.map((c) => cellText(d, r, c.key, i, sep))),
    total: ['', 'Total', '', `${d.totals.received} orders`, `${d.totals.dispatched} orders`, String(d.totals.pending), '-'] };
}

function htmlTable(d, who, mode) {
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const { cols, rows, total } = buildTable(d, mode, '\n');
  const head = cols.map((c) => `<th>${c.label}</th>`).join('');
  const cell = (c, v) => `<td class="${c.center ? 'c' : ''}">${esc(v).replace(/\n/g, '<br>')}</td>`;
  const body = rows.map((r) => `<tr>${cols.map((c, n) => cell(c, r[n])).join('')}</tr>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Orders & Dispatch Details</title><style>
    body{font-family:Arial,sans-serif;margin:24px;color:#1f2937} h1{margin:0;color:${NAVY};font-size:22px} p{margin:4px 0 14px;color:#555;font-size:13px}
    table{border-collapse:collapse;width:100%;font-size:13px} th{background:${NAVY};color:#fff;padding:8px;border:1px solid ${NAVY}}
    td{padding:7px 8px;border:1px solid ${LINE};vertical-align:top} td.c{text-align:center} tr.t td{background:${LIGHT};font-weight:bold}
  </style></head><body><h1>Orders & Dispatch Details${mode === 'customer' ? ' - Customer-wise' : ' - Date-wise'}</h1>
  <p>${dmy(d.from)} to ${dmy(d.to)} · ${esc(who || 'All Customers')} · Generated on ${stamp(d.generated_at)}</p>
  <table><tr>${head}</tr>${body}<tr class="t">${cols.map((c, n) => cell(c, total[n])).join('')}</tr></table>
  <p>Note: Pending orders are not yet fully dispatched (as of today).</p></body></html>`;
}

function Stat({ icon, color, tint, label, value, hint, small, onPress }) {
  const inner = (
    <View style={s.stat}>
      <View style={s.statTop}>
        <Text style={s.statLabel}>{label}</Text>
        <View style={[s.statIcon, { backgroundColor: tint }]}><MCI name={icon} size={18} color={color} /></View>
      </View>
      <Text style={small ? s.statSmall : s.statValue}>{value}</Text>
      {!!hint && <Text style={[s.statHint, { color }]}>{hint}</Text>}
    </View>
  );
  return (
    <View style={s.statWrap}>
      {onPress ? <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}: view orders`}>{inner}</Pressable> : inner}
    </View>
  );
}

// one order with its products and dispatch notes
function OrderCard({ o, onOpen }) {
  return (
    <View style={s.oCard}>
      <View style={s.oHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.oNo}>{o.order_no}</Text>
          <Text style={s.oSub}>{`${o.customer_name} · ordered on ${dmy(o.order_date)}`}</Text>
        </View>
        <View style={[s.pill, { backgroundColor: o.fully ? '#DCFCE7' : '#FEF3C7' }]}>
          <Text style={[s.pillText, { color: o.fully ? '#166534' : '#92400E' }]}>{o.fully ? 'Fully dispatched' : 'Pending dispatch'}</Text>
        </View>
      </View>
      <GradBar style={s.mHead}>
        {['Product', 'Ordered', 'Dispatched', 'Pending'].map((h, i) => <Text key={h} style={[s.mTh, i === 0 ? { flex: 3 } : { flex: 1, textAlign: 'center' }]}>{h}</Text>)}
      </GradBar>
      {o.items.map((i, k) => (
        <View key={`${i.product}-${k}`} style={s.mTr}>
          <Text style={[s.mTd, { flex: 3, fontWeight: '600' }]}>{i.product}</Text>
          <Text style={[s.mTd, s.center, { flex: 1 }]}>{i.ordered}</Text>
          <Text style={[s.mTd, s.center, { flex: 1 }]}>{i.dispatched}</Text>
          <Text style={[s.mTd, s.center, { flex: 1 }, i.pending > 0 && { color: '#B45309', fontWeight: '700' }]}>{i.pending}</Text>
        </View>
      ))}
      <Text style={s.oSecTitle}>Dispatches</Text>
      {o.dispatches.length
        ? o.dispatches.map((n) => <Text key={n.dispatch_no} style={s.oNote}>{`${n.dispatch_no} · ${dmy(n.date)} · ${n.qty} packets${n.vehicle_no ? ` · ${n.vehicle_no}` : ''} · ${n.status === 'DELIVERED' ? 'Delivered' : 'On the way'}`}</Text>)
        : <Text style={s.oNote}>Not dispatched yet</Text>}
      {!!onOpen && (
        <Pressable onPress={() => onOpen(o)} style={s.openBtn} accessibilityRole="button">
          <MCI name="open-in-new" size={16} color={NAVY} /><Text style={s.openText}>Open order</Text>
        </Pressable>
      )}
    </View>
  );
}

const PAGES = [{ value: 'orders', label: 'Orders & Dispatch' }, { value: 'customers', label: 'Customer sales' }];
// Sales Reports: the two reports share this page, so no new route is needed
export default function OrderDispatchReportScreen({ navigation }) {
  const [page, setPage] = useState('orders');
  const { pad } = useLayout();
  return (
    <View style={{ flex: 1, backgroundColor: PAGE }}>
      <View style={{ paddingHorizontal: pad, paddingTop: 8, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border }}><FilterChips value={page} onChange={setPage} options={PAGES} /></View>
      {page === 'customers' ? <CustomerSalesReport /> : <OrderDispatchReport navigation={navigation} />}
    </View>
  );
}

function OrderDispatchReport({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { pad } = useLayout();
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(today());
  const [customerId, setCustomerId] = useState('');
  const [customerList, setCustomerList] = useState([]);
  const [mode, setMode] = useState('customer');   // 'customer' = one row per customer, 'date' = one row per customer and date
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [modal, setModal] = useState(null); // { kind: 'row' | 'customer' | 'received' | 'dispatched' | 'pending', row }

  const view = async () => {
    if (!isDate(from) || !isDate(to)) { toast('Choose both dates'); return; }
    setLoading(true); setError('');
    try {
      const r = (await api.get('/sales/report/order-dispatch', { params: { from, to, customer_id: customerId || undefined } })).data.data;
      setD({ ...r, who: customerId ? (r.customers.find((c) => c.id === customerId)?.customer_name || '') : '' });
      setCustomerList(r.customers);
    } catch (e) { setError(errMsg(e)); }
    setLoading(false);
  };
  useEffect(() => { view(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const customers = useMemo(() => [{ value: '', label: 'All Customers' }, ...customerList.map((c) => ({ value: c.id, label: c.customer_name }))], [customerList]);
  const custRows = useMemo(() => (d ? byCustomer(d) : []), [d]);
  const custTot = (k) => custRows.reduce((a, r) => a + r[k], 0);
  const totalDeliveries = d ? d.orders.reduce((t, o) => t + o.dispatches.length, 0) : 0;
  const web = Platform.OS === 'web' && typeof document !== 'undefined';

  const print = () => {
    if (!d) return;
    if (!web) { toast('Print works in the web app'); return; }
    const w = window.open('', '_blank');
    if (!w) { toast('Allow pop-ups to print'); return; }
    w.document.write(htmlTable(d, d.who, mode)); w.document.close(); w.focus();
    setTimeout(() => w.print(), 300);
  };
  const exportExcel = () => {
    if (!d) return;
    if (!web) { toast('Export works in the web app'); return; }
    const esc = (x) => { const t = String(x ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
    const { cols, rows, total } = buildTable(d, mode, '; ');
    const lines = [[`Orders & Dispatch Details (${mode === 'customer' ? 'Customer-wise' : 'Date-wise'}) ${dmy(d.from)} to ${dmy(d.to)}`, d.who || 'All Customers'], [], cols.map((c) => c.label), ...rows, total];
    const blob = new Blob([`\uFEFF${lines.map((l) => l.map(esc).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `orders-dispatch-${mode}-${d.from}-to-${d.to}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openOrder = (o) => { setModal(null); navigation.navigate('SalesOrderDetail', { id: o.id }); };

  // what the popup shows
  let mOrders = []; let mTitle = ''; let mSub = ''; let mIcon = 'file-document-outline';
  if (d && modal) {
    if (modal.kind === 'row') { mOrders = ordersOf(d, modal.row); mTitle = modal.row.customer_name; mSub = `Orders of ${dmy(modal.row.date)}`; }
    if (modal.kind === 'customer') { mOrders = d.orders.filter((o) => o.customer_id === modal.row.customer_id); mTitle = modal.row.customer_name; mSub = `All orders · ${dmy(d.from)} to ${dmy(d.to)}`; }
    if (modal.kind === 'received') { mOrders = d.orders; mTitle = 'Orders Received'; mSub = `${dmy(d.from)} to ${dmy(d.to)}`; }
    if (modal.kind === 'dispatched') { mOrders = d.orders.filter((o) => o.fully); mTitle = 'Orders Dispatched'; mSub = `${dmy(d.from)} to ${dmy(d.to)} · fully dispatched`; mIcon = 'truck-outline'; }
    if (modal.kind === 'pending') { mOrders = d.orders.filter((o) => !o.fully); mTitle = 'Pending Dispatch'; mSub = `${dmy(d.from)} to ${dmy(d.to)} · still to dispatch`; mIcon = 'clock-outline'; }
  }

  const Btn = ({ icon, label, color, onPress }) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ hovered }) => [s.btn, { backgroundColor: color }, hovered && { opacity: 0.9 }]}>
      <MCI name={icon} size={20} color="#fff" /><Text style={s.btnText}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: PAGE }} contentContainerStyle={{ padding: pad, paddingBottom: 48 }}>
      <View>
        <View style={s.pageHead}>
          <View style={s.pageIcon}><MCI name="cart-outline" size={26} color={NAVY} /></View>
          <View style={{ flex: 1, marginLeft: 14 }}>
            <Text style={s.pageTitle}>Orders & Dispatch Details</Text>
            <Text style={s.pageSub}>Customer-wise and Date-wise Summary</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={s.genLabel}>Report Generated On</Text>
            <Text style={s.genValue}>{stamp(d?.generated_at)}</Text>
          </View>
        </View>

        <View style={s.filters}>
          <View style={s.field}><Text style={s.fLabel}>From Date</Text><DateField label="" value={from} onChangeText={setFrom} max={to} /></View>
          <View style={s.field}><Text style={s.fLabel}>To Date</Text><DateField label="" value={to} onChangeText={setTo} min={from} /></View>
          <View style={s.field}><Text style={s.fLabel}>Customer</Text><SelectField label="" value={customerId} options={customers} onChange={setCustomerId} /></View>
          <View style={{ justifyContent: 'flex-end', paddingBottom: 10, paddingHorizontal: 8 }}>
            <Btn icon="magnify" label={loading ? 'Loading...' : 'View Report'} color={NAVY} onPress={view} />
          </View>
        </View>

        {error && !d ? <EmptyView error={error} onRetry={view} /> : !d ? <ActivityIndicator style={{ margin: 40 }} color={NAVY} /> : (
          <>
            <View style={s.stats}>
              <Stat icon="file-document-outline" color="#B91C1C" tint="#FDECEA" label="Total Orders Received" value={d.totals.received} hint="Tap to view" onPress={() => setModal({ kind: 'received' })} />
              <Stat icon="truck-outline" color="#15803D" tint="#E6F6EE" label="Total Orders Dispatched" value={d.totals.dispatched} hint="Tap to view" onPress={() => setModal({ kind: 'dispatched' })} />
              <Stat icon="clock-outline" color="#B45309" tint="#FDF0E1" label="Pending Dispatch" value={d.totals.pending} hint="Tap to view" onPress={() => setModal({ kind: 'pending' })} />
              <Stat icon="package-variant-closed" color="#7C3AED" tint="#F3EDFF" label="Total Deliveries" value={totalDeliveries} hint="Dispatch notes" />
              <Stat icon="calendar-month-outline" color="#2563EB" tint="#EAF1FF" label="Report Period" value={`${dmy(d.from)} to ${dmy(d.to)}`} small />
            </View>

            <View style={s.modes}>
              {[['customer', 'Customer-wise', 'account-group-outline'], ['date', 'Date-wise', 'calendar-month-outline']].map(([k, label, icon]) => (
                <Pressable key={k} onPress={() => setMode(k)} accessibilityRole="button" style={[s.modeBtn, mode === k && { backgroundColor: NAVY, borderColor: NAVY }]}>
                  <MCI name={icon} size={18} color={mode === k ? '#fff' : NAVY} /><Text style={[s.modeText, { color: mode === k ? '#fff' : NAVY }]}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {mode === 'customer' && (
              <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
                <View style={[s.table, { minWidth: CW }]}>
                  <View style={[s.tr, { backgroundColor: '#FBF4F2' }]}>
                    {CCOLS.map((c) => <Text key={c.key} style={[s.th, { flexBasis: c.w, flexGrow: c.w }]}>{c.label}</Text>)}
                  </View>
                  {!custRows.length && <Text style={s.empty}>No orders in this period</Text>}
                  {custRows.map((r, i) => (
                    <View key={r.customer_id} style={s.tr}>
                      {CCOLS.map((c) => {
                        const st = [s.td, c.center && s.center, { flexBasis: c.w, flexGrow: c.w }];
                        if (c.key === 'sno') return <Text key={c.key} style={st}>{i + 1}</Text>;
                        if (c.key === 'view') {
                          return (
                            <View key={c.key} style={[s.td, { flexBasis: c.w, flexGrow: c.w, alignItems: 'center' }]}>
                              <Pressable onPress={() => setModal({ kind: 'customer', row: r })} hitSlop={8} accessibilityRole="button" accessibilityLabel="View orders" style={({ hovered }) => [s.eye, hovered && { backgroundColor: LIGHT }]}>
                                <MCI name="eye-outline" size={22} color={NAVY} />
                              </Pressable>
                            </View>
                          );
                        }
                        const color = c.key === 'full' || c.key === 'delivered' || c.key === 'pkSent' ? '#166534' : (c.key === 'partial' || c.key === 'none') && r[c.key] > 0 ? '#B45309' : undefined;
                        return <Text key={c.key} style={[...st, c.key === 'orders' && { fontWeight: '700' }, !!color && { color, fontWeight: '700' }]}>{r[c.key]}</Text>;
                      })}
                    </View>
                  ))}
                  <View style={[s.tr, { backgroundColor: LIGHT }]}>
                    {CCOLS.map((c, n) => (
                      <Text key={c.key} style={[s.td, s.tot, s.center, { flexBasis: c.w, flexGrow: c.w }]}>
                        {n === 0 ? '' : n === 1 ? 'Total' : c.key === 'view' ? '-' : custTot(c.key)}
                      </Text>
                    ))}
                  </View>
                </View>
              </ScrollView>
            )}

            {mode === 'date' && (
            <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
              <View style={[s.table, { minWidth: W }]}>
                <View style={[s.tr, { backgroundColor: '#FBF4F2' }]}>
                  {COLS.map((c) => <Text key={c.key} style={[s.th, { flexBasis: c.w, flexGrow: c.w }]}>{c.label}</Text>)}
                </View>
                {!d.rows.length && <Text style={s.empty}>No orders in this period</Text>}
                {d.rows.map((r, i) => {
                  const os = ordersOf(d, r);
                  const got = products(os, 'ordered');
                  const sent = products(os, 'dispatched');
                  return (
                    <View key={`${r.date}-${r.customer_id}`} style={s.tr}>
                      <Text style={[s.td, s.center, { flexBasis: 60, flexGrow: 60 }]}>{i + 1}</Text>
                      <Text style={[s.td, { flexBasis: 200, flexGrow: 200 }]}>{r.customer_name}</Text>
                      <Text style={[s.td, s.center, { flexBasis: 110, flexGrow: 110 }]}>{dmy(r.date)}</Text>
                      <View style={[s.td, { flexBasis: 270, flexGrow: 270 }]}>{got.map((t) => <Text key={t} style={s.item}>{t}</Text>)}</View>
                      <View style={[s.td, { flexBasis: 270, flexGrow: 270 }]}>
                        {sent.length ? sent.map((t) => <Text key={t} style={[s.item, { color: '#166534' }]}>{t}</Text>) : <Text style={[s.item, { color: '#6B7280' }]}>-</Text>}
                      </View>
                      <Text style={[s.td, s.center, { flexBasis: 90, flexGrow: 90 }, r.pending > 0 && { color: '#B45309', fontWeight: '700' }]}>{r.pending}</Text>
                      <Text style={[s.td, s.center, { flexBasis: 140, flexGrow: 140 }]}>{remark(r)}</Text>
                      <View style={[s.td, { flexBasis: 80, flexGrow: 80, alignItems: 'center' }]}>
                        <Pressable onPress={() => setModal({ kind: 'row', row: r })} hitSlop={8} accessibilityRole="button" accessibilityLabel="View orders" style={({ hovered }) => [s.eye, hovered && { backgroundColor: LIGHT }]}>
                          <MCI name="eye-outline" size={22} color={NAVY} />
                        </Pressable>
                      </View>
                    </View>
                  );
                })}
                <View style={[s.tr, { backgroundColor: LIGHT }]}>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 370, flexGrow: 370 }]}>Total</Text>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 270, flexGrow: 270 }]}>{`${d.totals.received} orders`}</Text>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 270, flexGrow: 270 }]}>{`${d.totals.dispatched} orders`}</Text>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 90, flexGrow: 90 }]}>{d.totals.pending}</Text>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 140, flexGrow: 140 }]}>-</Text>
                  <Text style={[s.td, s.tot, s.center, { flexBasis: 80, flexGrow: 80 }]}>-</Text>
                </View>
              </View>
            </ScrollView>
            )}

            <View style={s.foot}>
              <View style={s.note}>
                <MCI name="information" size={20} color={NAVY} />
                <Text style={s.noteText}><Text style={{ fontWeight: '800' }}>Note: </Text>Pending orders are not yet fully dispatched (as of today). Tap the eye icon to see an order's products.</Text>
              </View>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                <Btn icon="printer" label="Print" color={NAVY} onPress={print} />
                <Btn icon="microsoft-excel" label="Export to Excel" color="#1E7B45" onPress={exportExcel} />
              </View>
            </View>
          </>
        )}
      </View>

      <ModalShell visible={!!modal} onDismiss={() => setModal(null)} icon={mIcon} color={NAVY} maxWidth={720}
        title={mTitle} subtitle={`${mSub}${mOrders.length ? ` · ${mOrders.length} order${mOrders.length > 1 ? 's' : ''}` : ''}`}>
        <View>
          {!mOrders.length && <Text style={s.empty}>No orders</Text>}
          {mOrders.map((o) => <OrderCard key={o.id} o={o} onOpen={can('sales_order', 'view') ? openOrder : null} />)}
        </View>
      </ModalShell>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  pageHead: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 14, marginTop: 4 },
  pageIcon: { width: 46, height: 46, borderRadius: 12, backgroundColor: '#FDECEA', borderWidth: 1, borderColor: '#F6D5D1', alignItems: 'center', justifyContent: 'center' },
  pageTitle: { fontSize: 28, fontWeight: '800', color: '#111827' },
  pageSub: { fontSize: 14, color: '#6B7280', marginTop: 1 },
  genLabel: { fontSize: 12, color: '#6B7280', fontWeight: '600' },
  genValue: { fontSize: 13.5, color: '#111827', fontWeight: '700' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: LINE, padding: 12 },
  field: { flexGrow: 1, flexBasis: 200, paddingHorizontal: 8 },
  fLabel: { fontSize: 14, fontWeight: '700', color: '#111827', marginBottom: 4 },
  modes: { flexDirection: 'row', marginTop: 14 },
  modeBtn: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: NAVY, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 16, marginRight: 10, backgroundColor: '#fff' },
  modeText: { marginLeft: 6, fontWeight: '700', fontSize: 14 },
  stats: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginTop: 8 },
  statWrap: { flexGrow: 1, flexBasis: 230, padding: 6 },
  stat: { borderWidth: 1, borderColor: LINE, borderRadius: 12, padding: 18, backgroundColor: '#fff' },
  statTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statIcon: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  statLabel: { fontSize: 14, fontWeight: '600', color: '#4B5563', flex: 1, marginRight: 8 },
  statValue: { fontSize: 30, fontWeight: '800', color: '#111827', marginTop: 10 },
  statSmall: { fontSize: 17, fontWeight: '800', color: '#111827', marginTop: 16 },
  statHint: { fontSize: 12.5, fontWeight: '600', marginTop: 4 },
  table: { flex: 1, borderWidth: 1, borderColor: LINE, borderRadius: 12, overflow: 'hidden', marginTop: 8, backgroundColor: '#fff' },
  tr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: LINE },
  th: { color: '#111827', fontWeight: '800', fontSize: 14.5, textAlign: 'center', paddingVertical: 12, paddingHorizontal: 8, borderRightWidth: 1, borderRightColor: LINE },
  td: { fontSize: 14, color: '#111827', paddingVertical: 8, paddingHorizontal: 10, borderRightWidth: 1, borderRightColor: LINE },
  item: { fontSize: 13.5, color: '#111827', paddingVertical: 1 },
  eye: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  center: { textAlign: 'center' },
  tot: { fontWeight: '800', fontSize: 15 },
  empty: { padding: 18, textAlign: 'center', color: '#6B7280' },
  foot: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, gap: 10 },
  note: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: LINE, padding: 12, flexGrow: 1, flexBasis: 320 },
  noteText: { marginLeft: 8, fontSize: 13.5, color: '#111827', flex: 1 },
  btn: { flexDirection: 'row', alignItems: 'center', borderRadius: 8, paddingVertical: 12, paddingHorizontal: 20, marginLeft: 10, marginTop: 4 },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15, marginLeft: 8 },
  // popup
  oCard: { borderWidth: 1, borderColor: VIEW.border, borderRadius: 12, padding: 14, marginBottom: 12, backgroundColor: '#fff' },
  oHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  oNo: { fontSize: 16, fontWeight: '800', color: NAVY },
  oSub: { fontSize: 12.5, color: '#6B7280', marginTop: 1 },
  pill: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4, marginLeft: 8 },
  pillText: { fontSize: 12, fontWeight: '800' },
  mTr: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: '#F1EAE7', paddingVertical: 8, paddingHorizontal: 8 },
  mHead: { flexDirection: 'row', borderRadius: 8, overflow: 'hidden', paddingVertical: 9, paddingHorizontal: 8 },
  mTh: { fontSize: 12, fontWeight: '800', color: '#fff', textTransform: 'uppercase' },
  mTd: { fontSize: 13.5, color: '#111827' },
  oSecTitle: { fontSize: 12, fontWeight: '800', color: VIEW.main, textTransform: 'uppercase', marginTop: 12, marginBottom: 4 },
  oNote: { fontSize: 13, color: '#374151', paddingVertical: 2 },
  openBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 10, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 6, borderWidth: 1, borderColor: NAVY },
  openText: { marginLeft: 6, color: NAVY, fontWeight: '700', fontSize: 13 },
});