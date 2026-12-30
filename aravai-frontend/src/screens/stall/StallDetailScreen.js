import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { Figure } from '../../components/purchase/FormParts';
import StallFormModal from '../../components/stall/StallFormModal';
import StallIssueModal from '../../components/stall/StallIssueModal';
import StallReturnModal from '../../components/stall/StallReturnModal';
import StallIssueEditModal from '../../components/stall/StallIssueEditModal';
import StallDiscountModal from '../../components/stall/StallDiscountModal';
import StallPaymentModal from '../../components/stall/StallPaymentModal';
import { ApprovalSteps, ApprovalActions } from '../../components/PaymentApprovals';
import StallProductSummary from '../../components/stall/StallProductSummary';
import { stallState, isActive, pendingOf, normDetail, n, ymdOnly } from '../../stall';
import { COLORS, fmt, money } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const prod = (r) => `${r.product_name}${r.packing_size_label ? ` · ${r.packing_size_label}` : ''}`;
const when = (t) => (t ? String(t).replace('T', ' ').slice(0, 16) : '');

export default function StallDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null); // 'edit' | 'issue' | 'payment' | 'return' | 'close'
  const [editIssue, setEditIssue] = useState(null);   // row of the issue history whose packets are being corrected
  const [discRow, setDiscRow] = useState(null);       // row of the sales history whose discount is being entered
  const [returned, setReturned] = useState(0); // packets of the last return (shows the "view Finished Goods" shortcut)

  const load = useCallback(async () => {
    try { setD(normDetail((await api.get(`/stalls/${id}`)).data.data)); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => { setModal(null); setEditIssue(null); setDiscRow(null); };
  const done = (msg) => { close(); load(); if (msg) toast(msg); };

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;

  const items = d.items || [];
  const sum = (f) => items.reduce((a, it) => a + f(it), 0);
  const T = d.totals || {};
  const issued = n(T.issued ?? sum((i) => n(i.issued)));
  const sold = n(T.sold ?? sum((i) => n(i.sold)));
  const ret = n(T.returned ?? sum((i) => n(i.returned)));
  const pending = T.pending !== undefined && T.pending !== null ? n(T.pending) : sum(pendingOf);
  const amount = n(T.sales_amount ?? sum((i) => (i.sales_amount !== undefined && i.sales_amount !== null ? n(i.sales_amount) : n(i.sold) * n(i.selling_price))));
  const paid = n(T.paid_amount ?? d.paid_amount);
  const balance = Math.max(0, Math.round((amount - paid) * 100) / 100);
  const waiting = n(d.pending_payment);   // entered, not yet approved by all three
  const st = stallState(d);
  const active = isActive(d);
  const canCreate = can('stall', 'create');
  const canEdit = can('stall', 'edit');
  // delete = cancel the stall: allowed only while nothing was sold or returned; every issued packet goes back to Finished Goods
  const canDelete = can('stall', 'delete') && String(d.status).toUpperCase() === 'OPEN' && sold === 0 && ret === 0;

  const canPay = can('stall_sales', 'create') && String(d.status).toUpperCase() !== 'CANCELLED' && (balance - waiting > 0.004 || (active && pending > 0));   // packets to sell or money to collect
  // (one form: packets sold now + money received)   // money can still come after the stall is closed
  const payBtn = canPay && <ActionBtn icon="cash-plus" color={COLORS.green} label="Stall Payment" onPress={() => setModal('payment')} />;
  const actions = (active || canPay || canDelete) && (
    <>
      {active && canCreate && <ActionBtn icon="package-variant-closed" label="Issue Stock" onPress={() => setModal('issue')} />}
      {payBtn}
      {active && canEdit && <ActionBtn outline icon="keyboard-return" color={COLORS.accentDeep} label="Stall Return" onPress={() => (pending > 0 ? setModal('return') : toast('No packets are left at the stall to return'))} />}
      {active && canEdit && <ActionBtn outline icon="pencil-outline" label="Edit" onPress={() => setModal('edit')} />}
      {active && canEdit && <ActionBtn outline icon="lock-outline" color={COLORS.danger} label="Close Stall"
        onPress={() => (pending > 0 ? toast(`Sell or return the ${fmt(pending)} packets still at the stall before closing`)
          : balance > 0 ? toast(waiting > 0 ? `Balance ${money(balance)} is not received yet (${money(waiting)} is waiting for approval). The stall closes by itself when the balance is 0`
            : `Add the balance payment of ${money(balance)} first. The stall closes by itself when the balance is 0`)
          : setModal('close'))} />}
      {canDelete && <ActionBtn outline icon="trash-can-outline" color={COLORS.danger} label="Delete Stall" onPress={() => setModal('delete')} />}
    </>
  );

  const discount = (d.sales || []).reduce((a, r) => a + n(r.discount), 0);
  const rowBtn = (icon, label, onPress) => (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ hovered }) => [s.rowBtn, hovered && { backgroundColor: COLORS.primarySoft }]}>
      <MCI name={icon} size={14} color={COLORS.primary} /><Text style={s.rowBtnT}>{label}</Text>
    </Pressable>
  );

  const issueCols = [
    { key: 'issue_date', label: 'Date', flex: 0.9, render: (r) => ymdOnly(r.issue_date) },
    { key: 'p', label: 'Product', flex: 1.8, render: (r) => <View><Text style={s.item}>{prod(r)}</Text>{!!r.batch_no && <Text style={s.sub}>{`Batch ${r.batch_no}`}</Text>}</View> },
    { key: 'quantity', label: 'Packets', flex: 0.7, align: 'right', bold: true, render: (r) => fmt(r.quantity) },
    { key: 'selling_price', label: 'Price / pkt', flex: 0.9, align: 'right', render: (r) => money(r.selling_price) },
    { key: 'value', label: 'Value', flex: 1, align: 'right', render: (r) => money(r.amount ?? n(r.quantity) * n(r.selling_price)) },
    ...(active && canEdit ? [{ key: 'edit', label: 'Edit', width: 100, align: 'right', render: (r) => rowBtn('pencil-outline', 'Edit', () => setEditIssue(r)) }] : []),
  ];
  const salesCols = [
    { key: 'sale_date', label: 'Date', flex: 0.9, render: (r) => ymdOnly(r.sale_date) },
    { key: 'p', label: 'Product', flex: 1.8, render: (r) => <View><Text style={s.item}>{prod(r)}</Text>{!!r.remarks && <Text style={s.sub}>{r.remarks}</Text>}</View> },
    { key: 'quantity', label: 'Packets sold', flex: 0.8, align: 'right', bold: true, render: (r) => fmt(r.quantity) },
    { key: 'selling_price', label: 'Price / pkt', flex: 0.9, align: 'right', render: (r) => money(r.selling_price) },
    { key: 'discount', label: 'Discount', flex: 1, align: 'right', render: (r) => money(r.discount) },
    { key: 'amount', label: 'Amount', flex: 1, align: 'right', bold: true, render: (r) => money(r.amount ?? n(r.quantity) * n(r.selling_price)) },
    ...(active && canEdit ? [{ key: 'edit', label: 'Edit', width: 120, align: 'right', render: (r) => rowBtn('sale', 'Discount', () => setDiscRow(r)) }] : []),
  ];
  const payCols = [
    { key: 'payment_date', label: 'Date', flex: 0.9, render: (r) => ymdOnly(r.payment_date) },
    { key: 'payment_mode', label: 'Mode', flex: 1, bold: true, render: (r) => <View><Text style={s.item}>{String(r.payment_mode || '').replace('_', ' ')}</Text>{!!(r.reference_no || r.remarks) && <Text style={s.sub}>{[r.reference_no, r.remarks].filter(Boolean).join(' · ')}</Text>}</View> },
    { key: 'amount', label: 'Amount', flex: 1, align: 'right', bold: true, render: (r) => money(r.amount) },
    { key: 'received_by', label: 'Received by', flex: 1, render: (r) => r.received_by },
    { key: 'approvals', label: 'Approvals', flex: 2.6, width: 330, render: (r) => <View style={{ gap: 6 }}><ApprovalSteps row={r} /><ApprovalActions kind="stall" row={r} title={d.stall_no} onDone={done} /></View> },
  ];
  const returnCols = [
    { key: 'return_date', label: 'Date', flex: 0.9, render: (r) => ymdOnly(r.return_date) },
    { key: 'p', label: 'Product', flex: 1.8, render: (r) => <View><Text style={s.item}>{prod(r)}</Text>{!!r.batch_no && <Text style={s.sub}>{`Batch ${r.batch_no}`}</Text>}</View> },
    { key: 'quantity', label: 'Packets returned', flex: 0.9, align: 'right', bold: true, render: (r) => fmt(r.quantity) },
    { key: 'remarks', label: 'Remarks', flex: 1.4, render: (r) => r.remarks },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={active ? COLORS.green : COLORS.grey} tile={<MCI name="storefront-outline" size={30} color={active ? COLORS.green : COLORS.grey} />}
          title={d.stall_no} subtitle={[d.company_name, d.name, ymdOnly(d.stall_date), d.location].filter(Boolean).join(' · ')}
          pills={<Pill text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />}
          actions={actions || undefined} />

        <Block title="QUANTITIES">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Issued" value={`${fmt(issued)} pkt`} />
            <Figure label="Sold" value={`${fmt(sold)} pkt`} color={COLORS.green} />
            <Figure label="Stall Return" value={`${fmt(ret)} pkt`} />
            <Figure label="Current pending at stall" value={`${fmt(pending)} pkt`} color={pending > 0 ? COLORS.warn : COLORS.ok} />
            {discount > 0 && <Figure label="Discount" value={money(discount)} />}
            <Figure label="Sales amount" value={money(amount)} />
            <Figure label="Amount paid" value={money(paid)} color={COLORS.green} />
            {waiting > 0 && <Figure label="Waiting approval" value={money(waiting)} color={COLORS.warn} />}
            <Figure label={d.company_name ? `Balance (${d.company_name})` : 'Balance to pay'} value={money(balance)} color={balance > 0 ? COLORS.warn : COLORS.ok}
              onPress={canPay && balance - waiting > 0.004 ? () => setModal('payment') : undefined} action={canPay && balance - waiting > 0.004 ? 'Add payment →' : undefined} />
          </View>
          {!!returned && !!can('finished_goods', 'view') && (
            <Pressable onPress={() => navigation.navigate('FinishedGoods')} style={s.link}>
              <MCI name="warehouse" size={16} color={COLORS.primary} /><Text style={s.linkText}>{`${fmt(returned)} packets went back to Finished Goods · view stock`}</Text>
            </Pressable>
          )}
        </Block>

        <Block title={`PRODUCT-WISE (${items.length})`}>
          <StallProductSummary items={items} />
        </Block>

        <Block title={`ISSUE HISTORY (${(d.issues || []).length})`}><LinesTable columns={issueCols} rows={d.issues || []} empty="Nothing issued yet" /></Block>
        <Block title={`SALES HISTORY (${(d.sales || []).length})`}><LinesTable columns={salesCols} rows={d.sales || []} empty="No sales recorded yet" /></Block>
        <Block title={`PAYMENT HISTORY (${(d.payments || []).length})`}><LinesTable columns={payCols} rows={d.payments || []} empty="No payment recorded yet" /></Block>
        <Block title={`STALL RETURN HISTORY (${(d.returns || []).length})`}><LinesTable columns={returnCols} rows={d.returns || []} empty="No packets returned yet" /></Block>

        <InfoCard title="DETAILS" rows={[
          { label: 'Stall number', value: d.stall_no },
          { label: 'Company', value: d.company_name },
          { label: 'Stall name', value: d.name },
          { label: 'Stall date', value: ymdOnly(d.stall_date) },
          { label: 'Location', value: d.location },
          { label: 'Responsible person', value: d.responsible_person },
          { label: 'Contact number', value: d.contact_number },
          { label: 'Status', value: st.label },
          { label: 'Remarks', value: d.remarks },
          { label: 'Created on', value: d.created_at ? when(d.created_at) : null },
          { label: 'Closed', value: !active && d.closed_at ? `${when(d.closed_at)}${d.close_remarks ? ` · ${d.close_remarks}` : ''}` : null },
        ]} />
      </ScrollView>

      <StallFormModal visible={modal === 'edit'} stall={d} onDismiss={close} onSaved={() => done('Stall updated')} />
      <StallIssueModal visible={modal === 'issue'} stall={d} onDismiss={close} onSaved={(r, x) => { setReturned(0); done(`${fmt(x.packets)} packets issued · ${money(x.total)}`); }} />
      <StallPaymentModal visible={modal === 'payment'} stall={d} onDismiss={close} onSaved={done} />
      <StallIssueEditModal stall={d} row={editIssue} onDismiss={close} onSaved={done} />
      <StallDiscountModal stall={d} row={discRow} onDismiss={close} onSaved={done} />
      <StallReturnModal visible={modal === 'return'} stall={d} onDismiss={close}
        onSaved={(r, x) => { setReturned(x.packets); done(`${fmt(x.packets)} packets returned to Finished Goods stock${r.payment ? ` · ${money(r.payment.amount)} sent for approval` : ''}`); }} />
      <ReasonDialog visible={modal === 'delete'} title={`Delete ${d.stall_no}?`} required label="Reason"
        message={issued > 0 ? `The ${fmt(issued)} packets issued to this stall go back to Finished Goods. The stall stays in the list as Cancelled.` : 'The stall stays in the list as Cancelled.'}
        confirmText="Delete Stall" color={COLORS.danger} icon="trash-can-outline" onDismiss={close}
        onConfirm={async (t) => { await api.post(`/stalls/${id}/cancel`, { reason: t }); close(); toast(`${d.stall_no} deleted${issued > 0 ? ` · ${fmt(issued)} packets back in Finished Goods` : ''}`); navigation.goBack(); }} />
      <ReasonDialog visible={modal === 'close'} title={`Close ${d.stall_no}?`} message="A closed stall can no longer take stock, sales or returns." label="Remarks"
        confirmText="Close Stall" color={COLORS.danger} icon="lock-outline" onDismiss={close}
        onConfirm={async (t) => { await api.post(`/stalls/${id}/close`, { remarks: t }); done('Stall closed'); }} />
    </View>
  );
}

const s = StyleSheet.create({
  rowBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, height: 28, borderRadius: 999, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  rowBtnT: { marginLeft: 4, fontSize: 12, fontWeight: '700', color: COLORS.primary },
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  link: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginTop: 10, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});