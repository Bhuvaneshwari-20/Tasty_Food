// Stalls > Payments received: money brought back from every stall, with approval 1, 2 and 3. After the third approval it counts as received.
import React, { useCallback, useRef, useState } from 'react';
import { View, Platform } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { errMsg } from '../../api';
import { useUi } from '../../ui';
import usePagedList from '../../hooks/usePagedList';
import useDebounce from '../../hooks/useDebounce';
import useLayout from '../../hooks/useLayout';
import PageToolbar from '../PageToolbar';
import FilterChips from '../FilterChips';
import FormRow from '../FormRow';
import DateField from '../DateField';
import Badge from '../Badge';
import DataTable, { CellMain, CellSub } from '../ui/DataTable';
import { ActionBtn } from '../DetailLayout';
import StallPaymentModal from './StallPaymentModal';
import { useAuth } from '../../AuthContext';
import { ApprovalSteps, ApprovalActions, approvalText, downloadFinalPayments, PAY_STATUS, PAY_FILTERS } from '../PaymentApprovals';
import { rangeFor, ymdOnly } from '../../stall';
import { COLORS, money } from '../../theme';

const mode = (r) => String(r.payment_mode || '').replace('_', ' ');
const how = (r) => [mode(r), r.reference_no].filter(Boolean).join(' · ');

export default function StallPayments({ navigation }) {
  const { toast } = useUi();
  const { can } = useAuth();
  const [adding, setAdding] = useState(false);
  const { contentWidth } = useLayout();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [custom, setCustom] = useState({ from: '', to: '' });
  const range = rangeFor('custom', custom);
  const params = { search: useDebounce(search, 400) || undefined, from: range.from, to: range.to };
  const list = usePagedList('/stalls/payments/list', { ...params, status: status || undefined });
  const first = useRef(true);
  useFocusEffect(useCallback(() => {
    if (first.current) { first.current = false; return; }
    list.silentReload();
  }, [list.silentReload]));

  const excel = async () => {
    try {
      const n = await downloadFinalPayments({ path: '/stalls/payments/list', params, file: 'Stall payments received', sheet: 'Stall payments received', group: ['Stall', (r) => `${r.stall_no} ${r.stall_name || ''}`.trim()],
        first: [['Date', (r) => r.payment_date], ['Stall no', (r) => r.stall_no], ['Stall', (r) => r.stall_name], ['Company', (r) => r.company_name], ['Place', (r) => r.location], ['Mode', mode], ['Reference', (r) => r.reference_no], ['Received by', (r) => r.received_by]] });
      if (!n) toast('No payment with all 3 approvals in this list yet');
    } catch (e) { toast(errMsg(e)); }
  };
  const done = (msg) => { toast(msg); list.silentReload(); };
  const badge = (r) => { const [label, tone] = PAY_STATUS[r.status] || [r.status, 'grey']; return <Badge key="s" tone={tone} text={label} />; };
  const act = (r) => <ApprovalActions key="a" kind="stall" row={r} title={`${r.stall_no} ${r.stall_name || ''}`.trim()} onDone={done} />;
  const columns = [
    { key: 'stall_no', title: 'Stall', flex: 1.5, render: (r) => <CellMain title={r.stall_name || r.stall_no} sub={[r.stall_no, r.location].filter(Boolean).join(' · ')} icon="storefront-outline" /> },
    { key: 'payment_date', title: 'Date', flex: 0.8, render: (r) => ymdOnly(r.payment_date) },
    { key: 'payment_mode', title: 'Mode · Received by', flex: 1.1, optional: true, render: (r) => <CellSub text={how(r)} sub={r.received_by} /> },
    { key: 'amount', title: 'Amount', flex: 0.9, align: 'right', mono: true, strong: true, sort: (r) => Number(r.amount), render: (r) => money(r.amount) },
    { key: 'stall_pending', title: 'Stall pending', flex: 1, align: 'right', mono: true, sort: (r) => Number(r.stall_pending), render: (r) => money(r.stall_pending), color: (r) => (Number(r.stall_pending) > 0 ? COLORS.danger : COLORS.ok) },
    { key: 'approvals', title: 'Approvals', flex: 2.4, sort: false, exportText: approvalText, render: (r) => <ApprovalSteps row={r} /> },
    { key: 'status', title: 'Status', flex: 1.5, exportText: (r) => (PAY_STATUS[r.status] || [r.status])[0], render: (r) => <View style={{ gap: 6, alignItems: 'flex-start' }}>{badge(r)}{act(r)}</View> },
  ];
  const sum = list.summary;
  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <PageToolbar icon="cash-multiple" title="Stall Payments Received" desc={sum ? `Received ${money(sum.paid)} (after 3 approvals) · ${sum.waiting} waiting for approval · Pending from all stalls ${money(sum.pending)}` : 'Money brought back from the stalls'}
        search={search} onSearch={setSearch} placeholder="Search stall / company / place / reference"
        addLabel="Stall Payment" onAdd={can('stall_sales', 'create') ? () => setAdding(true) : null}
        actions={Platform.OS === 'web' ? <ActionBtn outline icon="file-excel-outline" label="Final payments Excel" onPress={excel} /> : null}>
        <FilterChips options={PAY_FILTERS} value={status} onChange={setStatus} style={{ marginTop: 12 }} />
        <View style={{ marginTop: 6 }}><FormRow>
          <DateField label="From" value={custom.from} onChangeText={(v) => setCustom((p) => ({ ...p, from: v }))} />
          <DateField label="To" value={custom.to} onChangeText={(v) => setCustom((p) => ({ ...p, to: v }))} min={custom.from || undefined} />
        </FormRow></View>
      </PageToolbar>
      <DataTable columns={columns.filter((c) => !(c.optional && contentWidth < 1000))} data={list.items} noun="payment" total={list.total}
        loading={list.loading} error={list.error} onRetry={list.reload} refreshing={list.refreshing} onRefresh={list.refresh}
        onEndReached={list.loadMore} loadingMore={list.loadingMore} hasMore={list.hasMore} dimRow={(r) => r.status === 'REJECTED'}
        onRowPress={(r) => navigation.navigate('StallDetail', { id: r.stall_id })}
        emptyIcon="cash-multiple" emptyTitle="No stall payments" emptyMessage="Press Stall Payment to enter the packets sold and the money received."
        card={(r) => ({ icon: 'storefront-outline', title: r.stall_name || r.stall_no, subtitle: `${r.stall_no} · ${ymdOnly(r.payment_date)}`, right: money(r.amount), rightSub: how(r),
          meta: [{ icon: 'cash-clock', text: `Stall pending ${money(r.stall_pending)}` }, { icon: 'check-all', text: approvalText(r) }], badges: [badge(r), act(r)] })} />
      <StallPaymentModal visible={adding} choose onDismiss={() => setAdding(false)} onSaved={(msg) => { setAdding(false); done(msg); }} />
    </View>
  );
}
