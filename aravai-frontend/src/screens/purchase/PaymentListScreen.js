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
import FilterChips from '../../components/FilterChips';
import DataTable, { CellMain, CellSub } from '../../components/ui/DataTable';
import PaymentFormModal from '../../components/purchase/PaymentFormModal';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { statusOf, modeLabel } from '../../purchase';
import { COLORS, colorFor, money } from '../../theme';

const STATUSES = [{ value: '', label: 'All' }, { value: 'POSTED', label: 'Posted' }, { value: 'CANCELLED', label: 'Cancelled' }];
const initial = (t = '') => t.trim().charAt(0).toUpperCase();
const cap = (t = '') => t.charAt(0) + t.slice(1).toLowerCase();

// small red "Cancel" action used in the table row and on the phone card
function CancelBtn({ onPress, label }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} hitSlop={6}
      style={({ hovered }) => [{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 26, borderRadius: 7, borderWidth: 1, borderColor: '#F5C9C3' },
        hovered && { backgroundColor: COLORS.dangerBg }]}>
      <MCI name="cancel" size={14} color={COLORS.danger} />
      <Text style={{ color: COLORS.danger, fontWeight: '700', fontSize: 12, marginLeft: 4 }}>Cancel</Text>
    </Pressable>
  );
}

export default function PaymentListScreen({ navigation }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [modal, setModal] = useState(null);
  const dSearch = useDebounce(search, 400);
  const list = usePagedList('/purchase/payments', { search: dSearch || undefined, status: status || undefined });

  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const close = () => setModal(null);
  const done = (msg) => { close(); list.reload(); if (msg) toast(msg); };

  const canCancel = (it) => it.status === 'POSTED' && can('vendor_payment', 'edit');
  const cancelBtn = (it) => (canCancel(it) ? <CancelBtn key="c" label={`Cancel ${it.payment_no}`} onPress={() => setModal({ kind: 'reason', pay: it })} /> : null);
  const statusBadge = (it) => { const st = statusOf('posted', it.status); return <Badge key="s" tone={st.tone} text={st.label} />; };
  const how = (it) => [modeLabel(it.payment_mode), it.reference_no, it.paid_from].filter(Boolean).join(' · ');

  const columns = [
    { key: 'vendor_name', title: 'Vendor', flex: 1.6, render: (it) => <CellMain letter={initial(it.vendor_name)} color={colorFor(it.vendor_name)} title={it.vendor_name} sub={`${it.payment_no} · ${it.payment_date}`} /> },
    { key: 'po_number', title: 'PO', flex: 1.1, render: (it) => <CellSub text={it.po_number} sub={money(it.po_amount)} /> },
    { key: 'payment_type', title: 'Type', flex: 0.8, render: (it) => <Badge tone="info" dot={false} text={cap(it.payment_type)} /> },
    { key: 'payment_mode', title: 'Mode / reference', flex: 1.5, optional: true, render: how },
    { key: 'amount', title: 'Amount', flex: 1, align: 'right', mono: true, strong: true, sort: (it) => Number(it.amount), render: (it) => money(it.amount) },
    { key: 'status', title: 'Status', flex: 1.2, sort: false, render: (it) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>{statusBadge(it)}{cancelBtn(it)}</View> },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="cash-multiple" title="Vendor Payments" desc={`Advance / partial / final payments against POs${list.summary ? ` · total paid ${money(list.summary.paid)}` : ''}`}
        search={search} onSearch={setSearch} placeholder="Search payment / PO / vendor / reference"
        addLabel="Record Payment" onAdd={can('vendor_payment', 'create') ? () => setModal({ kind: 'form' }) : null}>
        <FilterChips options={STATUSES} value={status} onChange={setStatus} style={{ marginTop: 12 }} />
      </PageToolbar>

      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="payment" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload}
        refreshing={list.refreshing} onRefresh={list.refresh} onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore}
        onRowPress={(it) => navigation.navigate('PurchaseOrderDetail', { id: it.po_id })} dimRow={(it) => it.status !== 'POSTED'}
        emptyIcon="cash-multiple" emptyTitle="No payments yet" emptyMessage="Record vendor payments against approved purchase orders."
        card={(it) => ({
          letter: initial(it.vendor_name), color: colorFor(it.vendor_name), title: it.vendor_name, subtitle: `${it.payment_no} · ${it.payment_date}`,
          right: money(it.amount), rightSub: cap(it.payment_type),
          meta: [{ icon: 'cart-outline', text: `PO ${it.po_number} (${money(it.po_amount)})` }, how(it) && { icon: 'bank-outline', text: how(it) }],
          badges: [statusBadge(it), cancelBtn(it)],
        })} />

      <PaymentFormModal visible={modal?.kind === 'form'} onDismiss={close} onSaved={(x) => done(`${x.payment_no} saved · PO outstanding ${money(x.po_outstanding)}`)} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={`Cancel ${modal?.pay?.payment_no || 'payment'}?`}
        message={modal?.pay ? `${money(modal.pay.amount)} to ${modal.pay.vendor_name} becomes outstanding again.` : ''} required label="Reason"
        confirmText="Cancel payment" color={COLORS.danger} icon="cancel" onDismiss={close}
        onConfirm={async (t) => { await api.patch(`/purchase/payments/${modal.pay.id}/cancel`, { reason: t }); done('Payment cancelled'); }} />
    </View>
  );
}
