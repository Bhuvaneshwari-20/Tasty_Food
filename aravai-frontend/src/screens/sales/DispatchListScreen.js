import React, { useCallback, useRef, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import StatCard from '../../components/StatCard';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import DispatchFormModal from '../../components/sales/DispatchFormModal';
import { salesStatusOf, transportLabel, kgText } from '../../sales';
import { COLORS, colorFor, fmt } from '../../theme';

const initial = (t = '') => t.trim().charAt(0).toUpperCase();

// Dispatch / delivery challans: what physically left against an invoice, and when it reached the customer
export default function DispatchListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth, isPhone } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/dispatches', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));
  const sum = list.summary;

  const badge = (it) => { const st = salesStatusOf('dispatch', it.status); return <Badge key="s" tone={st.tone} text={st.label} />; };
  const how = (it) => [transportLabel(it.transport_mode), it.vehicle_no, it.lr_no && `LR ${it.lr_no}`].filter(Boolean).join(' · ');

  const columns = [
    { key: 'dispatch_no', title: 'Challan', flex: 1.5, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.dispatch_no} sub={it.customer_name} /> },
    { key: 'dispatch_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.dispatch_date} sub={`Invoice ${it.invoice_no}`} /> },
    { key: 'transport_mode', title: 'Transport', flex: 1.5, optional: true, render: (it) => <CellSub text={how(it)} sub={it.driver_name} /> },
    { key: 'total_qty', title: 'Packets', flex: 0.9, align: 'right', sort: (it) => it.total_qty, render: (it) => <CellSub align="right" text={`${fmt(it.total_qty)} pkt`} sub={kgText(it.total_kg)} /> },
    { key: 'status', title: 'Status', flex: 1.3, render: (it) => (
      <View style={{ minWidth: 0 }}>{badge(it)}{it.status === 'DELIVERED' && !!it.received_by && <CellSub text="" sub={`Received by ${it.received_by}`} />}</View>
    ) },
  ];

  const tiles = [
    ['', 'truck-fast-outline', COLORS.info, sum?.in_transit, 'In transit', 'DISPATCHED'],
    ['', 'check-decagram-outline', COLORS.ok, sum?.delivered_today, 'Delivered today', 'DELIVERED'],
    ['', 'file-clock-outline', COLORS.warn, sum?.pending_invoices, 'Invoices to send', null],
    ['', 'cancel', COLORS.grey, sum?.cancelled, 'Cancelled', 'CANCELLED'],
  ];
  const kpis = (
    <ScrollView horizontal={isPhone} showsHorizontalScrollIndicator={false} contentContainerStyle={!isPhone && { flex: 1 }} style={{ marginTop: isPhone ? 10 : 18, flexGrow: 0 }}>
      <View style={{ flexDirection: 'row', flex: isPhone ? undefined : 1 }}>
        {tiles.map(([, icon, color, value, label, st], i) => (
          <View key={label} style={[isPhone ? { width: 160 } : { flex: 1 }, i > 0 && { marginLeft: 12 }]}>
            <StatCard compact={isPhone} icon={icon} color={color} value={value === undefined ? '–' : fmt(value)} label={label}
              hint={label === 'Invoices to send' && sum ? `${fmt(sum.pending_packets)} packets` : undefined}
              active={!!st && status === st} onPress={st ? () => setStatus(status === st ? '' : st) : (can('sales_dispatch', 'create') ? () => setShowForm(true) : undefined)} />
          </View>
        ))}
      </View>
    </ScrollView>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="truck-delivery-outline" title="Dispatch" desc="Delivery challans: what left, how, and when the customer received it"
        search={search} onSearch={setSearch} placeholder="Search challan / invoice / customer / vehicle"
        addLabel="New Dispatch" onAdd={can('sales_dispatch', 'create') ? () => setShowForm(true) : null}>
        {kpis}
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="dispatch" nounPlural="dispatches" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('DispatchDetail', { id: it.id })} dimRow={(it) => it.status === 'CANCELLED'}
        emptyIcon="truck-delivery-outline" emptyTitle={status ? 'Nothing here' : 'No dispatches yet'} emptyMessage="Dispatch the packets of a posted invoice."
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.dispatch_no, subtitle: it.customer_name,
          right: `${fmt(it.total_qty)} pkt`, rightSub: kgText(it.total_kg),
          meta: [{ icon: 'calendar-blank-outline', text: `${it.dispatch_date} · invoice ${it.invoice_no}` }, { icon: 'truck-outline', text: how(it) },
            it.received_by && { icon: 'account-check-outline', text: `Received by ${it.received_by}` }],
          badges: [badge(it)],
        })} />

      <DispatchFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(d) => { setShowForm(false); list.reload(); toast(`${d.dispatch_no} saved · ${d.total_qty} packets`); navigation.navigate('DispatchDetail', { id: d.id }); }} />
    </View>
  );
}
