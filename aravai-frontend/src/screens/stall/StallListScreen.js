import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import PdfButton from '../../components/PdfButton';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import FilterChips from '../../components/FilterChips';
import FormRow from '../../components/FormRow';
import DateField from '../../components/DateField';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StallFormModal from '../../components/stall/StallFormModal';
import StallPayments from '../../components/stall/StallPayments';
import StallStockViewModal from '../../components/stall/StallStockViewModal';
import { STATUS_FILTERS, rangeFor, kpiOf, stallStatus, pendingOf, normStall, n } from '../../stall';
import { COLORS, colorFor, money, fmt } from '../../theme';

const initial = (t = '') => t.trim().charAt(0).toUpperCase();

// Searchable stall list with status + date filters. `dashboard` adds the KPI cards on top (Stall Dashboard screen).
export function StallListView({ navigation, dashboard }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth, width, isWide, isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const [showForm, setShowForm] = useState(false);
  const [viewing, setViewing] = useState(null); // stall whose Issued / Sold / Return view is open
  const dSearch = useDebounce(search, 400);
  const range = useMemo(() => rangeFor('custom', custom), [custom]);
  const dateFiltered = !!(range.from || range.to);

  const list = usePagedList('/stalls', { search: dSearch || undefined, status: status || undefined, from: range.from, to: range.to });
  const rows = useMemo(() => list.items.map(normStall), [list.items]);

  // the KPI cards come from the stall summary report (the list itself has no summary)
  const [sum, setSum] = useState(null);
  const loadSum = useCallback(async () => {
    try { setSum((await api.get('/stalls/reports/summary', { params: { search: dSearch || undefined, from: range.from, to: range.to } })).data.data.totals); } catch (e) { /* cards stay at 0 */ }
  }, [dSearch, range.from, range.to]);
  useEffect(() => { if (dashboard) loadSum(); }, [dashboard, loadSum]);

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
    if (dashboard) loadSum();
  }, [list.silentReload, dashboard, loadSum]));

  const k = kpiOf(sum);
  const room = isWide ? contentWidth : width;
  const tileW = room >= 1100 ? '25%' : room >= 640 ? '33.33%' : '50%';
  const cards = [
    ['storefront-outline', COLORS.primary, fmt(k.total), 'Total Stalls'],
    ['store-check-outline', COLORS.ok, fmt(k.active), 'Active Stalls'],
    ['package-variant-closed', COLORS.info, fmt(k.issued), 'Issued Packets'],
    ['cart-arrow-up', COLORS.green, fmt(k.sold), 'Sold Packets'],
    ['keyboard-return', COLORS.accentDeep, fmt(k.returned), 'Stall Return Packets'],
    ['cash-multiple', COLORS.green, money(k.amount), 'Total Sales Amount'],
    ['clock-alert-outline', k.pending ? COLORS.warn : COLORS.ok, fmt(k.pending), 'Pending Stall Returns'],
  ];

  const statusBadge = (it) => { const st = stallStatus(it.status); return <Badge tone={st.tone} text={st.label} />; };
  const totalsOf = (it) => {
    const t = it.totals || {};
    return {
      issued: n(t.issued ?? it.issued), sold: n(t.sold ?? it.sold), returned: n(t.returned ?? it.returned),
      pending: pendingOf({ issued: t.issued ?? it.issued, sold: t.sold ?? it.sold, returned: t.returned ?? it.returned, pending: t.pending ?? it.pending }),
      amount: n(t.sales_amount ?? it.sales_amount),
    };
  };

  // no accessibilityRole: the whole row is already a button, and a <button> may not contain another <button>
  const viewButton = (it) => (
    <Pressable onPress={(e) => { e?.stopPropagation?.(); setViewing(it); }} hitSlop={6}
      accessibilityLabel={`View issued, sold and return details of ${it.stall_no}`}
      style={({ hovered }) => [s.viewBtn, hovered && { backgroundColor: COLORS.primarySoft }]}>
      <MCI name="eye-outline" size={15} color={COLORS.primary} />
      <Text style={s.viewText}>View</Text>
    </Pressable>
  );

  const columns = [
    { key: 'stall_no', title: 'Stall', flex: 1.8, render: (it) => <CellMain letter={initial(it.name)} color={colorFor(it.name)} title={it.stall_no} sub={[it.company_name, it.name].filter(Boolean).join(' · ')} /> },
    { key: 'stall_date', title: 'Date · Location', flex: 1.4, render: (it) => <CellSub text={String(it.stall_date || '').slice(0, 10)} sub={it.location} /> },
    { key: 'responsible_person', title: 'Responsible', flex: 1.2, optional: true, render: (it) => <CellSub text={it.responsible_person} sub={it.contact_number} /> },
    { key: 'packets', title: 'Issued / Sold / Stall Return', flex: 1.6, sort: (it) => totalsOf(it).issued,
      exportText: (it) => { const t = totalsOf(it); return `${fmt(t.issued)} / ${fmt(t.sold)} / ${fmt(t.returned)} · ${fmt(t.pending)} at stall`; },
      render: (it) => { const t = totalsOf(it); return (
        <View style={s.packets}>
          <View style={{ flexShrink: 1 }}><CellSub text={`${fmt(t.issued)} / ${fmt(t.sold)} / ${fmt(t.returned)}`} sub={`${fmt(t.pending)} at stall`} /></View>
          {viewButton(it)}
        </View>
      ); } },
    { key: 'sales_amount', title: 'Sales', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => totalsOf(it).amount, render: (it) => money(totalsOf(it).amount) },
    { key: 'status', title: 'Status', flex: 0.9, sort: (it) => String(it.status), render: statusBadge },
  ];

  const desc = dashboard
    ? 'Packets issued to stalls, sold there and stall-returned to Finished Goods'
    : (list.total ? `${fmt(list.total)} stall${list.total === 1 ? '' : 's'}` : 'Issue finished goods to a stall, record sales and take back what is unsold');

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar actions={<PdfButton type="stall" />} icon={dashboard ? 'view-dashboard-outline' : 'storefront-outline'} title={dashboard ? 'Stall Dashboard' : 'Stalls'} desc={desc}
        search={search} onSearch={setSearch} placeholder="Search stall no / company / name / location"
        addLabel="New Stall" onAdd={!dashboard && can('stall', 'create') ? () => setShowForm(true) : null}>
        {dashboard && (
          <View style={s.tiles}>
            {cards.map(([icon, color, value, label]) => (
              <View key={label} style={{ width: tileW, padding: 6 }}>
                <StatCard compact={isPhone} icon={icon} color={color} value={!sum ? '–' : value} label={label} />
              </View>
            ))}
          </View>
        )}
        <FilterChips value={status} onChange={setStatus} style={{ marginTop: dashboard ? 6 : 12 }}
          options={STATUS_FILTERS.map((o) => ({ ...o, count: !sum ? undefined : o.value === 'ACTIVE' ? k.active : o.value === '' ? k.total : undefined }))} />
        <View style={{ marginTop: 6 }}><FormRow>
          <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
          <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
        </FormRow></View>
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={rows} noun="stall" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('StallDetail', { id: it.id })} dimRow={(it) => String(it.status).toUpperCase() === 'CLOSED'}
        emptyIcon="storefront-outline" emptyTitle={search || status || dateFiltered ? 'No stalls match' : 'No stalls yet'}
        emptyMessage={search || status || dateFiltered ? 'Try another search or clear the filters.' : (!dashboard && can('stall', 'create') ? 'Add a stall, then issue finished goods to it.' : '')}
        card={(it) => {
          const t = totalsOf(it);
          return {
            letter: initial(it.name), color: colorFor(it.name), title: it.stall_no, subtitle: [it.company_name, it.name].filter(Boolean).join(' · '),
            right: money(t.amount), rightSub: `${fmt(t.sold)} sold`,
            meta: [
              { icon: 'calendar-blank-outline', text: `${String(it.stall_date || '').slice(0, 10)}${it.location ? ` · ${it.location}` : ''}` },
              it.responsible_person && { icon: 'account-outline', text: [it.responsible_person, it.contact_number].filter(Boolean).join(' · ') },
              { icon: 'package-variant-closed', text: `Issued ${fmt(t.issued)} · Sold ${fmt(t.sold)} · Returned ${fmt(t.returned)} · At stall ${fmt(t.pending)}` },
            ],
            badges: [statusBadge(it), viewButton(it)],
          };
        }} />

      <StallStockViewModal stall={viewing} onDismiss={() => setViewing(null)} />
      {!dashboard && <StallFormModal visible={showForm} stall={null} onDismiss={() => setShowForm(false)}
        onSaved={(d) => { setShowForm(false); list.reload(); toast(`${d.stall_no || 'Stall'} created`); navigation.navigate('StallDetail', { id: d.id }); }} />}
    </View>
  );
}

const PAGES = [{ value: 'stalls', label: 'Stalls' }, { value: 'payments', label: 'Payments received' }];
// Stalls | Payments received (approval 1, 2, 3). An alert opens the second one with params { tab: 'payments' }.
export default function StallListScreen({ navigation, route }) {
  const [page, setPage] = useState(route?.params?.tab || 'stalls');
  useEffect(() => { if (route?.params?.tab) setPage(route.params.tab); }, [route?.params?.tab]);
  const { isPhone } = useLayout();
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <View style={{ paddingHorizontal: isPhone ? 14 : 24, paddingTop: 8, backgroundColor: COLORS.surface, borderBottomWidth: 1, borderBottomColor: COLORS.border }}><FilterChips value={page} onChange={setPage} options={PAGES} /></View>
      {page === 'payments' ? <StallPayments navigation={navigation} /> : <StallListView navigation={navigation} />}
    </View>
  );
}

const s = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6, marginTop: 12 },
  packets: { flexDirection: 'row', alignItems: 'center' },
  viewBtn: { flexDirection: 'row', alignItems: 'center', marginLeft: 12, paddingHorizontal: 10, height: 28, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border },
  viewText: { marginLeft: 4, fontSize: 12, fontWeight: '700', color: COLORS.primary },
});