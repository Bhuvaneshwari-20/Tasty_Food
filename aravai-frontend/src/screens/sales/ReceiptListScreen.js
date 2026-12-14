import React, { useCallback, useRef, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import api from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../../components/PageToolbar';
import Badge from '../../components/Badge';
import FilterChips from '../../components/FilterChips';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import ReceiptFormModal from '../../components/sales/ReceiptFormModal';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { ActBtn } from '../../components/jobwork/JwParts';
import { modeLabel } from '../../purchase';
import { COLORS, colorFor, money } from '../../theme';

const initial = (t = '') => t.trim().charAt(0).toUpperCase();

// Money received from customers, against an invoice or the opening balance
export default function ReceiptListScreen() {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [cancel, setCancel] = useState(null); // receipt being cancelled
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/receipts', { search: dSearch || undefined, status: filter || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const against = (it) => it.invoice_no || 'Opening balance';
  const badge = (it) => (it.status === 'CANCELLED' ? <Badge tone="grey" text="Cancelled" /> : <Badge tone="ok" text="Received" />);
  const act = (it) => (it.status === 'POSTED' && can('customer_receipt', 'edit')
    ? <ActBtn icon="cancel" label="Cancel" onPress={() => setCancel(it)} /> : null);

  const columns = [
    { key: 'receipt_no', title: 'Receipt', flex: 1.6, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.receipt_no} sub={it.customer_name} /> },
    { key: 'receipt_date', title: 'Date', flex: 1, render: (it) => <CellSub text={it.receipt_date} sub={against(it)} /> },
    { key: 'payment_mode', title: 'Mode', flex: 1.4, optional: true, render: (it) => <CellSub text={modeLabel(it.payment_mode)} sub={it.reference_no || ''} /> },
    { key: 'amount', title: 'Amount', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.amount), render: (it) => money(it.amount) },
    { key: 'status', title: 'Status', flex: 1, render: badge },
    { key: 'actions', title: '', flex: 1, align: 'right', sort: false, render: act },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="cash-plus" title="Customer Receipts"
        desc={list.summary ? `Received ${money(list.summary.received)}` : 'Money received from customers'}
        search={search} onSearch={setSearch} placeholder="Search receipt / customer / invoice / reference"
        addLabel="New Receipt" onAdd={can('customer_receipt', 'create') ? () => setShowForm(true) : null}>
        <FilterChips value={filter} onChange={setFilter} style={{ marginTop: 12 }} options={[
          { value: '', label: 'All' }, { value: 'POSTED', label: 'Received' }, { value: 'CANCELLED', label: 'Cancelled' }]} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="receipt" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        dimRow={(it) => it.status === 'CANCELLED'}
        emptyIcon="cash-plus" emptyTitle="No receipts" emptyMessage={can('customer_receipt', 'create') ? 'Record money received from a customer.' : ''}
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.receipt_no, subtitle: it.customer_name,
          right: money(it.amount), rightSub: modeLabel(it.payment_mode),
          meta: [{ icon: 'calendar-blank-outline', text: `${it.receipt_date} · ${against(it)}` }, act(it)],
          badges: [badge(it)],
        })} />

      <ReceiptFormModal visible={showForm} onDismiss={() => setShowForm(false)}
        onSaved={(d) => { setShowForm(false); list.reload(); toast(`${d.receipt_no} saved · ${money(d.amount)}`); }} />
      <ReasonDialog visible={!!cancel} title={`Cancel ${cancel?.receipt_no}?`} message={cancel ? `${money(cancel.amount)} becomes outstanding again.` : ''}
        label="Reason" required confirmText="Cancel receipt" color={COLORS.danger} icon="cancel" onDismiss={() => setCancel(null)}
        onConfirm={async (t) => { await api.patch(`/sales/receipts/${cancel.id}/cancel`, { reason: t }); setCancel(null); list.reload(); toast('Receipt cancelled'); }} />
    </View>
  );
}
