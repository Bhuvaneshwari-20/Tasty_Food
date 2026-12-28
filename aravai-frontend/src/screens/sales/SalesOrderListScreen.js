import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import SalesOrderFormModal from '../../components/sales/SalesOrderFormModal';
import FreePcsRulesModal from '../../components/sales/FreePcsRulesModal';
import { ActionBtn } from '../../components/DetailLayout';
import { salesStatusOf } from '../../sales';
import { COLORS, colorFor, money } from '../../theme';

const GROUPS = [
  { value: '', label: 'All' }, { value: 'PENDING', label: 'To accept' },
  { value: 'ACCEPTED,PARTIALLY_DELIVERED', label: 'To deliver' }, { value: 'DELIVERED', label: 'Delivered' },
  { value: 'CLOSED', label: 'Closed' }, { value: 'REJECTED,CANCELLED', label: 'Rejected / cancelled' },
];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const toCollect = (it) => Number(it.invoiced_amount || 0) - Number(it.received_amount || 0);

export default function SalesOrderListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [showFree, setShowFree] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/orders', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const statusBadge = (it) => { const st = salesStatusOf('order', it.status); return <Badge key="s" tone={st.tone} text={st.label} />; };
  const stockBadge = (it) => {
    if (!it.stock_state || it.stock_state === 'NONE') return null;
    const sk = salesStatusOf('stock', it.stock_state);
    return <Badge key="k" tone={sk.tone} dot={false} text={sk.label} />;
  };
  const billed = (it) => Number(it.invoiced_amount) > 0;

  const columns = [
    { key: 'order_no', title: 'Order', flex: 1.6, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.order_no} sub={it.customer_name} /> },
    { key: 'order_date', title: 'Date', flex: 1, optional: true, render: (it) => <CellSub text={it.order_date} sub={it.delivery_date ? `Wanted ${it.delivery_date}` : ''} /> },
    { key: 'items_text', title: 'Items', flex: 1.8, lines: 2 },
    { key: 'total_amount', title: 'Value', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.total_amount), render: (it) => money(it.total_amount) },
    { key: 'advance', title: 'Advance', flex: 1, align: 'right', mono: true, optional: true, sort: (it) => Number(it.advance_amount || 0), render: (it) => (Number(it.advance_amount) > 0 ? money(it.advance_amount) : '—') },
    { key: 'collect', title: 'To collect', flex: 1, align: 'right', mono: true, sort: toCollect, render: (it) => (billed(it) ? money(toCollect(it)) : ''),
      color: (it) => (toCollect(it) > 0.004 ? COLORS.danger : COLORS.ok) },
    { key: 'status', title: 'Status', flex: 1.4, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{statusBadge(it)}{stockBadge(it)}</View> },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="receipt-text-outline" title="Sales Orders" desc="Customer orders: accept, check stock, make or deliver"
        search={search} onSearch={setSearch} placeholder="Search order no / customer"
        actions={<ActionBtn icon="gift-outline" label="Free pcs rules" outline onPress={() => setShowFree(true)} />}
        addLabel="New Order" onAdd={can('sales_order', 'create') ? () => setShowForm(true) : null}>
        <StatusFilter groups={GROUPS} summary={list.summary} value={status} onChange={setStatus} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="order" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('SalesOrderDetail', { id: it.id })} dimRow={(it) => ['CANCELLED', 'REJECTED'].includes(it.status)}
        emptyIcon="receipt-text-outline" emptyTitle="No sales orders" emptyMessage="Create an order when a customer orders."
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.order_no, subtitle: it.customer_name,
          right: money(it.total_amount), rightSub: billed(it) ? `To collect ${money(toCollect(it))}` : undefined,
          meta: [{ icon: 'calendar-blank-outline', text: `${it.order_date}${it.delivery_date ? ` · wanted by ${it.delivery_date}` : ''}` },
            { icon: 'package-variant', text: it.items_text || '-', lines: 2 }],
          badges: [statusBadge(it), stockBadge(it)],
        })} />

      <FreePcsRulesModal visible={showFree} canEdit={can('sales_order', 'approve')} onDismiss={() => setShowFree(false)}
        onSaved={(n) => { setShowFree(false); toast(`Free pcs rule saved for ${n} pack size${n === 1 ? '' : 's'}`); }} />
      <SalesOrderFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(o) => { setShowForm(false); list.reload(); toast(`Order ${o.order_no} created`); navigation.navigate('SalesOrderDetail', { id: o.id }); }} />
    </View>
  );
}