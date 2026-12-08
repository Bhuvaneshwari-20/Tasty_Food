import React, { useCallback, useRef, useState } from 'react';
import { View, Pressable } from 'react-native';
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
import Badge from '../../components/Badge';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import StatusFilter from '../../components/purchase/StatusFilter';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import ReceiptFormModal from '../../components/sales/ReceiptFormModal';
import { modeLabel } from '../../purchase';
import { salesStatusOf } from '../../sales';
import { COLORS, colorFor, money } from '../../theme';

const GROUPS = [{ value: '', label: 'All' }, { value: 'POSTED', label: 'Posted' }, { value: 'CANCELLED', label: 'Cancelled' }];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();

function CancelBtn({ onPress, label }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6}
      style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#F5C9C3' },
        hovered && { backgroundColor: COLORS.dangerBg }]}>
      <MCI name="close-circle-outline" size={14} color={COLORS.danger} />
      <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12, marginLeft: 4 }}>Cancel</Text>
    </Pressable>
  );
}

export default function ReceiptListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(null);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/sales/receipts', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));
  const close = () => setModal(null);
  const done = (msg) => { close(); list.reload(); if (msg) toast(msg); };

  const isPosted = (it) => it.status === 'POSTED';
  const open = (it) => (it.invoice_id ? navigation.navigate('InvoiceDetail', { id: it.invoice_id }) : navigation.navigate('CustomerDetail', { id: it.customer_id }));
  const cancelBtn = (it) => (isPosted(it) && can('customer_receipt', 'edit')
    ? <CancelBtn key="c" label={`Cancel ${it.receipt_no}`} onPress={() => setModal({ kind: 'cancel', r: it })} /> : null);
  const statusBadge = (it) => { const st = salesStatusOf('posted', it.status); return <Badge key="s" tone={st.tone} text={st.label} />; };
  const against = (it) => (it.invoice_no ? `Invoice ${it.invoice_no}` : 'Opening balance');
  const ref = (it) => [it.reference_no, it.received_in].filter(Boolean).join(' · ');

  const columns = [
    { key: 'customer_name', title: 'Customer', flex: 1.6, render: (it) => <CellMain letter={initial(it.customer_name)} color={colorFor(it.customer_name)} title={it.customer_name} sub={`${it.receipt_no} · ${it.receipt_date}`} /> },
    { key: 'invoice_no', title: 'Against', flex: 1.1, render: against },
    { key: 'payment_mode', title: 'Mode / reference', flex: 1.4, optional: true, render: (it) => <CellSub text={modeLabel(it.payment_mode)} sub={isPosted(it) ? ref(it) : `Cancelled: ${it.cancel_reason || ''}`} /> },
    { key: 'amount', title: 'Amount', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.amount), render: (it) => money(it.amount) },
    { key: 'status', title: 'Status', flex: 1.2, sort: false, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>{statusBadge(it)}{cancelBtn(it)}</View> },
  ];

  const total = list.summary?.received;
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="cash-check" title="Customer Receipts"
        desc={total !== undefined ? `Money received from customers · ${money(total)} in this list` : 'Money received from customers'}
        search={search} onSearch={setSearch} placeholder="Search receipt / customer / invoice / UTR"
        addLabel="New Receipt" onAdd={can('customer_receipt', 'create') ? () => setModal({ kind: 'form' }) : null}>
        <StatusFilter groups={GROUPS} value={status} onChange={setStatus} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="receipt" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={open} dimRow={(it) => !isPosted(it)}
        emptyIcon="cash-check" emptyTitle="No receipts" emptyMessage="Record the money customers pay against their invoices."
        card={(it) => ({
          letter: initial(it.customer_name), color: colorFor(it.customer_name), title: it.customer_name, subtitle: `${it.receipt_no} · ${it.receipt_date}`,
          right: money(it.amount), rightSub: modeLabel(it.payment_mode),
          meta: [{ icon: 'file-document-outline', text: it.invoice_no ? `Invoice ${it.invoice_no}` : 'Against opening balance' }, ref(it) && { icon: 'pound', text: ref(it) },
            !isPosted(it) && { icon: 'cancel', color: COLORS.danger, text: it.cancel_reason }],
          badges: [statusBadge(it), cancelBtn(it)],
        })} />

      <ReceiptFormModal visible={modal?.kind === 'form'} onDismiss={close}
        onSaved={(r) => done(`${r.receipt_no} saved · ${r.customer_name} still owes ${money(r.customer_outstanding)}`)} />
      <ReasonDialog visible={modal?.kind === 'cancel'} title={`Cancel ${modal?.r?.receipt_no || 'receipt'}?`}
        message={`${money(modal?.r?.amount)} becomes outstanding again (e.g. cheque bounced).`} required label="Reason"
        confirmText="Cancel receipt" color={COLORS.danger} icon="cancel" onDismiss={close}
        onConfirm={async (t) => { await api.patch(`/sales/receipts/${modal.r.id}/cancel`, { reason: t }); done('Receipt cancelled'); }} />
    </View>
  );
}
