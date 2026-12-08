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
import FilterChips from '../../components/FilterChips';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import ReturnFormModal from '../../components/sales/ReturnFormModal';
import { salesStatusOf } from '../../sales';
import { COLORS, colorFor, money } from '../../theme';

const initial = (t = '') => t.trim().charAt(0).toUpperCase();

// Sales returns = GST credit notes against an invoice (refund / replacement / credit to account)
export default function ReturnListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/returns', {
    search: dSearch || undefined,
    settlement_status: ['PENDING', 'COMPLETED'].includes(filter) ? filter : undefined,
    status: filter === 'CANCELLED' ? 'CANCELLED' : undefined,
  });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));
  const sum = list.summary;

  const badges = (it) => {
    if (it.status === 'CANCELLED') return [<Badge key="c" tone="grey" text="Cancelled" />];
    const rs = salesStatusOf('resolution', it.resolution); const ss = salesStatusOf('settlement', it.settlement_status);
    return [<Badge key="r" tone={rs.tone} dot={false} text={rs.label} />, <Badge key="s" tone={ss.tone} text={ss.label} />];
  };

  const columns = [
    { key: 'credit_note_no', title: 'Credit note', flex: 1.5, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.credit_note_no} sub={it.customer_name} /> },
    { key: 'cn_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.cn_date} sub={`Invoice ${it.invoice_no}`} /> },
    { key: 'skus', title: 'Items', flex: 1.6, optional: true, render: (it) => <CellSub text={`${it.packets} pkt · ${it.skus || ''}`} sub={it.reasons} /> },
    { key: 'total_amount', title: 'Value', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.total_amount), render: (it) => money(it.total_amount) },
    { key: 'status', title: 'Settlement', flex: 1.6, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{badges(it)}</View> },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="keyboard-return" title="Sales Returns"
        desc={sum ? `${sum.count} credit note${sum.count === 1 ? '' : 's'} · ${sum.PENDING} to settle · credited ${money(sum.credited)}` : 'GST credit notes for packets returned against an invoice'}
        search={search} onSearch={setSearch} placeholder="Search credit note / invoice / customer"
        addLabel="New Return" onAdd={can('sales_return', 'create') ? () => setShowForm(true) : null}>
        <FilterChips value={filter} onChange={setFilter} style={{ marginTop: 12 }} options={[
          { value: '', label: 'All', count: sum?.count }, { value: 'PENDING', label: 'To settle', count: sum?.PENDING },
          { value: 'COMPLETED', label: 'Settled', count: sum?.COMPLETED }, { value: 'CANCELLED', label: 'Cancelled', count: sum?.CANCELLED }]} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="return" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('ReturnDetail', { id: it.id })} dimRow={(it) => it.status === 'CANCELLED'}
        emptyIcon="keyboard-return" emptyTitle="No sales returns" emptyMessage={can('sales_return', 'create') ? 'Record packets a customer sends back against an invoice.' : ''}
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.credit_note_no, subtitle: it.customer_name,
          right: money(it.total_amount), rightSub: `${it.packets} pkt`,
          meta: [{ icon: 'calendar-blank-outline', text: `${it.cn_date} · invoice ${it.invoice_no}` }, it.reasons && { icon: 'comment-outline', text: it.reasons }],
          badges: badges(it),
        })} />

      <ReturnFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(d) => { setShowForm(false); list.reload(); toast(`${d.credit_note_no} saved · ${money(d.total_amount)}`); navigation.navigate('ReturnDetail', { id: d.id }); }} />
    </View>
  );
}
