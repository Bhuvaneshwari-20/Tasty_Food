import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import PdfButton from '../../components/PdfButton';
import Badge from '../../components/Badge';
import FilterChips from '../../components/FilterChips';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import { salesStatusOf } from '../../sales';
import { COLORS, colorFor, money } from '../../theme';

const FILTERS = [{ value: '', label: 'All' }, { value: 'unpaid', label: 'To collect' }, { value: 'POSTED', label: 'Posted' }, { value: 'CANCELLED', label: 'Cancelled' }];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const posted = (it) => it.status === 'POSTED';

// Invoices are made from a sales order (Sales Order > Make Invoice)
export default function InvoiceListScreen({ navigation }) {
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/invoices', { search: dSearch || undefined, status: ['POSTED', 'CANCELLED'].includes(filter) ? filter : undefined, unpaid: filter === 'unpaid' ? 'true' : undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));
  const sum = list.summary;

  const badges = (it) => {
    const st = salesStatusOf('posted', it.status);
    const pay = it.payment_status ? salesStatusOf('payment', it.payment_status) : null;
    const del = it.delivery_status ? salesStatusOf('delivery', it.delivery_status) : null;
    return [!posted(it) && <Badge key="s" tone={st.tone} text={st.label} />, pay && <Badge key="p" tone={pay.tone} text={pay.label} />,
      del && <Badge key="d" tone={del.tone} dot={false} text={del.label} />].filter(Boolean);
  };
  const due = (it) => (it.due_date && it.outstanding > 0 ? `Due ${it.due_date}` : '');

  const columns = [
    { key: 'invoice_no', title: 'Invoice', flex: 1.6, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.invoice_no} sub={it.customer_name} /> },
    { key: 'invoice_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.invoice_date} sub={due(it)} /> },
    { key: 'order_no', title: 'Order', flex: 1, optional: true },
    { key: 'total_amount', title: 'Total', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.total_amount), render: (it) => money(it.total_amount) },
    { key: 'outstanding', title: 'To collect', flex: 1, align: 'right', mono: true, sort: (it) => Number(it.outstanding || 0), render: (it) => (posted(it) ? money(it.outstanding) : ''),
      color: (it) => (it.outstanding > 0.004 ? COLORS.danger : COLORS.ok) },
    { key: 'status', title: 'Status', flex: 1.5, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{badges(it)}</View> },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar actions={<PdfButton type="sales" />} icon="file-document-outline" title="Invoices"
        desc={sum ? `${sum.count} posted · billed ${money(sum.billed)} · to collect ${money(sum.outstanding)}` : 'Made from a sales order (Make Invoice)'}
        search={search} onSearch={setSearch} placeholder="Search invoice / order / customer">
        <FilterChips value={filter} onChange={setFilter} options={FILTERS} style={{ marginTop: 12 }} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="invoice" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('InvoiceDetail', { id: it.id })} dimRow={(it) => it.status === 'CANCELLED'}
        emptyIcon="file-document-outline" emptyTitle="No invoices" emptyMessage="Open an accepted sales order and press Make Invoice."
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.invoice_no, subtitle: it.customer_name,
          right: money(it.total_amount), rightSub: posted(it) ? `To collect ${money(it.outstanding)}` : undefined,
          meta: [{ icon: 'calendar-blank-outline', text: `${it.invoice_date}${due(it) ? ` · ${due(it).toLowerCase()}` : ''}` }, { icon: 'receipt-text-outline', text: `Order ${it.order_no}` }],
          badges: badges(it),
        })} />
    </View>
  );
}
