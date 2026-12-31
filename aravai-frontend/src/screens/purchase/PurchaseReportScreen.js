import React, { useCallback, useState } from 'react';
import { View, Pressable, Platform, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DateField from '../../components/DateField';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { Segmented, SmallBtn } from '../../components/purchase/FormParts';
import { qtyText, QC, downloadCsv } from '../../purchase';
import { COLORS, colorFor, money } from '../../theme';

// Purchase Reports: Receipt tracker (every approved PO line: ordered / received / accepted / rejected / pending)
// and GRN register (every received item). Read only, date filters, CSV export on the web.
const TRACK = { NOT_STARTED: ['Not started', 'grey'], PARTIAL: ['Part received', 'warn'], COMPLETED: ['Completed', 'ok'], SHORT_CLOSED: ['Short closed', 'info'] };
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // local date, not UTC
const monthStart = () => { const d = new Date(); d.setDate(1); return ymd(d); };
const ranges = () => {
  const d = new Date(); const y = d.getFullYear(); const m = d.getMonth();
  return [
    ['This month', monthStart(), ymd(d)],
    ['Last month', ymd(new Date(y, m - 1, 1)), ymd(new Date(y, m, 0))],
    ['Last 3 months', ymd(new Date(y, m - 2, 1)), ymd(d)],
    ['This FY', ymd(new Date(m >= 3 ? y : y - 1, 3, 1)), ymd(d)],
  ];
};

export default function PurchaseReportScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const tabs = [
    (can('purchase_order', 'view') || can('grn', 'view')) && { value: 'tracker', label: 'Receipt tracker', icon: 'progress-check' },
    can('grn', 'view') && { value: 'register', label: 'GRN register', icon: 'book-open-outline' },
  ].filter(Boolean);
  const [tab, setTab] = useState(tabs[0]?.value || 'tracker');
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(ymd(new Date()));
  const [search, setSearch] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const dSearch = useDebounce(search, 400);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const path = tab === 'tracker' ? '/purchase/orders/tracker' : '/purchase/grns/report';
      const r = await api.get(path, { params: { from: from || undefined, to: to || undefined, search: dSearch || undefined } });
      setData(r.data.data); setError('');
    } catch (e) { setError(errMsg(e)); setData(null); }
    setLoading(false);
  }, [tab, from, to, dSearch]);
  useFocusEffect(useCallback(() => { load(); }, [load])); // runs again whenever the filters change

  const items = data?.items || [];
  const sm = data?.summary || {};

  const trackCols = [
    { key: 'po_number', title: 'PO', flex: 1.5, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.po_number} sub={it.vendor_name} /> },
    { key: 'material_description', title: 'Item', flex: 1.6, render: (it) => <CellSub text={it.material_description} sub={`Indent ${it.indent_no}`} /> },
    { key: 'po_date', title: 'PO date', flex: 0.9, render: (it) => <CellSub text={it.po_date} sub={it.delivery_date ? `due ${it.delivery_date}` : ''} /> },
    { key: 'ordered_qty', title: 'Ordered', flex: 0.9, align: 'right', mono: true, render: (it) => qtyText(it.ordered_qty, it.unit) },
    { key: 'received_qty', title: 'Received', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.received_qty) },
    { key: 'accepted_qty', title: 'Accepted', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.accepted_qty), color: () => COLORS.ok },
    { key: 'rejected_qty', title: 'Rejected', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.rejected_qty), color: (it) => (it.rejected_qty > 0 ? COLORS.danger : COLORS.textSoft) },
    { key: 'pending_qty', title: 'Pending', flex: 0.8, align: 'right', mono: true, strong: true, render: (it) => qtyText(it.pending_qty), color: (it) => (it.pending_qty > 0 ? COLORS.warn : COLORS.ok) },
    { key: 'status', title: 'Status', flex: 1.1, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{trackBadge(it)}{it.overdue && <Badge tone="danger" text="Overdue" />}</View> },
  ];
  const regCols = [
    { key: 'grn_no', title: 'GRN', flex: 1.4, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.grn_no} sub={it.vendor_name} /> },
    { key: 'grn_date', title: 'Date', flex: 0.9 },
    { key: 'material_description', title: 'Item', flex: 1.6, render: (it) => <CellSub text={it.material_description} sub={`PO ${it.po_number}`} /> },
    { key: 'invoice_no', title: 'Invoice / DC', flex: 1.1, optional: true, render: (it) => [it.invoice_no, it.challan_no && `DC ${it.challan_no}`].filter(Boolean).join(' · ') },
    { key: 'received_qty', title: 'Received', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.received_qty, it.unit) },
    { key: 'accepted_qty', title: 'Accepted', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.accepted_qty), color: () => COLORS.ok },
    { key: 'rejected_qty', title: 'Rejected', flex: 0.8, align: 'right', mono: true, render: (it) => qtyText(it.rejected_qty), color: (it) => (it.rejected_qty > 0 ? COLORS.danger : COLORS.textSoft) },
    { key: 'line_value', title: 'Value', flex: 0.9, align: 'right', mono: true, render: (it) => money(it.line_value) },
    { key: 'qc', title: 'QC', flex: 1, render: (it) => <Badge tone={QC[it.qc_status].tone} text={QC[it.qc_status].label} /> },
  ];

  const exportCsv = () => {
    const cols = tab === 'tracker'
      ? [['PO', (r) => r.po_number], ['PO date', (r) => r.po_date], ['Expected', (r) => r.delivery_date], ['Vendor', (r) => r.vendor_name], ['Indent', (r) => r.indent_no],
        ['Item', (r) => r.material_description], ['Unit', (r) => r.unit], ['Ordered', (r) => r.ordered_qty], ['Received', (r) => r.received_qty], ['Accepted', (r) => r.accepted_qty],
        ['Rejected', (r) => r.rejected_qty], ['Pending', (r) => r.pending_qty], ['Line total', (r) => r.line_total], ['Status', (r) => TRACK[r.status][0]], ['Overdue', (r) => (r.overdue ? 'Yes' : '')]]
      : [['GRN', (r) => r.grn_no], ['Date', (r) => r.grn_date], ['Vendor', (r) => r.vendor_name], ['PO', (r) => r.po_number], ['Indent', (r) => r.indent_no], ['Invoice', (r) => r.invoice_no],
        ['Challan', (r) => r.challan_no], ['Item', (r) => r.material_description], ['Unit', (r) => r.unit], ['Received', (r) => r.received_qty], ['Accepted', (r) => r.accepted_qty],
        ['Rejected', (r) => r.rejected_qty], ['Unit cost', (r) => r.unit_cost], ['Value', (r) => r.line_value], ['QC', (r) => QC[r.qc_status].label]];
    const ok = downloadCsv(`${tab === 'tracker' ? 'receipt-tracker' : 'grn-register'}_${from || 'all'}_${to || 'all'}.csv`, cols.map(([title, value]) => ({ title, value })), items);
    if (!ok) toast('CSV export works in the web app');
  };

  const figures = tab === 'tracker'
    ? [['PO lines', String(sm.lines ?? 0)], ['Completed', String(sm.completed ?? 0), COLORS.ok], ['Part received', String(sm.partial ?? 0), COLORS.warn],
      ['Not started', String(sm.not_started ?? 0)], ['Overdue', String(sm.overdue ?? 0), sm.overdue ? COLORS.danger : undefined], ['Received value', money(sm.received_value)]]
    : [['Rows', String(sm.rows ?? 0)], ['GRNs', String(sm.grns ?? 0)], ['Accepted value', money(sm.value), COLORS.ok], ['Rows with rejection', String(sm.rejected_rows ?? 0), sm.rejected_rows ? COLORS.danger : undefined]];

  const lines = Number(sm.lines) || 0;
  const header = (
    <View style={s.band}>
      <View style={s.figs}>
        {figures.map(([label, value, color]) => (
          <View key={label} style={s.fig}>
            <Text style={s.figLabel}>{label}</Text>
            <Text style={[s.figValue, color && { color }]} numberOfLines={1}>{value}</Text>
          </View>
        ))}
      </View>
      {tab === 'tracker' && lines > 0 && (
        <View style={s.bar} accessibilityLabel={`${sm.completed || 0} of ${lines} PO lines completed`}>
          {[[sm.completed, COLORS.ok], [sm.partial, COLORS.warn], [sm.not_started, COLORS.greyLight]].map(([n, color]) => (Number(n) > 0 ? <View key={color} style={{ flex: Number(n), backgroundColor: color }} /> : null))}
        </View>
      )}
    </View>
  );

  if (!tabs.length) return <View style={{ flex: 1, backgroundColor: COLORS.bg }}><Text style={{ margin: 24, color: COLORS.grey }}>You have no access to the purchase reports.</Text></View>;

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="chart-box-outline" title="Purchase Reports" desc="Receipt tracker of approved POs and the GRN material register"
        search={search} onSearch={setSearch} placeholder={tab === 'tracker' ? 'Search PO / vendor / indent / item' : 'Search GRN / invoice / PO / vendor / item'}
        actions={Platform.OS === 'web' && !isPhone ? <View style={{ marginRight: 10 }}><SmallBtn icon="file-delimited-outline" label="Export CSV" color={COLORS.textSoft} onPress={exportCsv} /></View> : null}>
        {tabs.length > 1 && <View style={{ marginTop: 12 }}><Segmented options={tabs} value={tab} onChange={(v) => { setData(null); setTab(v); }} /></View>}
        <View style={s.dates}>
          <View style={[s.date, isPhone && s.datePhone]}><DateField label={tab === 'tracker' ? 'PO date from' : 'GRN date from'} value={from} onChangeText={setFrom} max={to || undefined} /></View>
          <View style={[s.date, isPhone && s.datePhone, isPhone && { marginRight: 0 }]}><DateField label="To" value={to} onChangeText={setTo} min={from || undefined} /></View>
          <View style={s.chips}>
            {ranges().map(([label, a, b]) => {
              const on = from === a && to === b;
              return (
                <Pressable key={label} onPress={() => { setFrom(a); setTo(b); }} accessibilityRole="button" accessibilityState={{ selected: on }} style={[s.chip, on && s.chipOn]}>
                  <Text style={[s.chipText, on && { color: COLORS.primary }]}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
        {Platform.OS === 'web' && isPhone && <SmallBtn icon="file-delimited-outline" label="Export CSV" color={COLORS.textSoft} onPress={exportCsv} />}
      </PageToolbar>

      <DataTable key={tab} columns={tab === 'tracker' ? trackCols : regCols} data={items} noun={tab === 'tracker' ? 'PO line' : 'GRN line'}
        loading={loading && !data} error={error} onRetry={load} header={header}
        onRowPress={(it) => navigation.navigate('PurchaseOrderDetail', { id: it.po_id })}
        dimRow={(it) => tab === 'tracker' && it.status === 'SHORT_CLOSED'}
        emptyIcon="chart-box-outline" emptyTitle="Nothing in this period" emptyMessage="Change the dates or the search."
        card={(it) => (tab === 'tracker' ? {
          letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.material_description, subtitle: `${it.po_number} · ${it.vendor_name}`,
          right: qtyText(it.pending_qty, it.unit), rightSub: 'pending',
          meta: [{ icon: 'calendar-blank-outline', text: `PO ${it.po_date}${it.delivery_date ? ` · due ${it.delivery_date}` : ''}`, color: it.overdue ? COLORS.danger : undefined },
            { icon: 'scale-balance', text: `Ordered ${qtyText(it.ordered_qty)} · received ${qtyText(it.received_qty)} · accepted ${qtyText(it.accepted_qty)} · rejected ${qtyText(it.rejected_qty)}` }],
          badges: [trackBadge(it), it.overdue && <Badge key="o" tone="danger" text="Overdue" />],
        } : {
          letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.material_description, subtitle: `${it.grn_no} · ${it.grn_date} · ${it.vendor_name}`,
          right: money(it.line_value),
          meta: [{ icon: 'file-document-outline', text: [`PO ${it.po_number}`, it.invoice_no && `Invoice ${it.invoice_no}`, it.challan_no && `DC ${it.challan_no}`].filter(Boolean).join(' · ') },
            { icon: 'scale-balance', text: `Received ${qtyText(it.received_qty, it.unit)} · accepted ${qtyText(it.accepted_qty)} · rejected ${qtyText(it.rejected_qty)}` }],
          badges: [<Badge key="q" tone={QC[it.qc_status].tone} text={QC[it.qc_status].label} />],
        })} />
    </View>
  );
}

function trackBadge(it) {
  const [label, tone] = TRACK[it.status] || [it.status, 'grey'];
  return <Badge key="st" tone={tone} text={label} />;
}

const s = StyleSheet.create({
  dates: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', marginTop: 14 },
  date: { width: 190, marginRight: 12 },
  datePhone: { width: undefined, flex: 1, minWidth: 0 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { height: 34, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  chipOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  chipText: { fontSize: 12.5, fontWeight: '700', color: COLORS.textSoft },
  band: { backgroundColor: '#fff', borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, marginBottom: 10, overflow: 'hidden' },
  figs: { flexDirection: 'row', flexWrap: 'wrap' },
  fig: { flexGrow: 1, flexBasis: 130, paddingHorizontal: 16, paddingVertical: 12 },
  figLabel: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  figValue: { fontSize: 21, fontWeight: '800', color: COLORS.text, marginTop: 2 },
  bar: { flexDirection: 'row', height: 6, gap: 2 },
});
