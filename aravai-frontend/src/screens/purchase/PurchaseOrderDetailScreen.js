import React, { useCallback, useState } from 'react';
import { View, ScrollView, Pressable, Platform, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import LoadingView from '../../components/LoadingView';
import EmptyView from '../../components/EmptyView';
import Badge from '../../components/Badge';
import { DetailHeader, InfoCard, ActionBtn, Pill } from '../../components/DetailLayout';
import Block from '../../components/purchase/Block';
import LinesTable from '../../components/purchase/LinesTable';
import ReasonDialog from '../../components/purchase/ReasonDialog';
import { Figure, SmallBtn } from '../../components/purchase/FormParts';
import PurchaseOrderFormModal from '../../components/purchase/PurchaseOrderFormModal';
import GrnFormModal from '../../components/purchase/GrnFormModal';
import RawTestRequestModal from '../../components/lab/RawTestRequestModal';
import PaymentFormModal from '../../components/purchase/PaymentFormModal';

import { typeLabel, statusOf, qtyText, modeLabel, emailState, loadCompany, LONG } from '../../purchase';
import PoSendModal from '../../components/purchase/PoSendModal';

import { printPurchaseOrder } from '../../printDoc';
import { COLORS, money } from '../../theme';

const RECEIVABLE = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED'];
const PAYABLE = [...RECEIVABLE, 'COMPLETED', 'CLOSED'];
const MAILABLE = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED'];
const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function PurchaseOrderDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setP((await api.get(`/purchase/orders/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };
  const ask = (cfg) => setModal({ kind: 'reason', ...cfg });

  if (error && !p) return <EmptyView error={error} onRetry={load} />;
  if (!p) return <LoadingView />;

  const st = statusOf('po', p.status);
  const pay = statusOf('payment', p.payment_status);
  const live = PAYABLE.includes(p.status);
  const postedGrns = p.grns.filter((g) => g.status === 'POSTED').length;
  const postedPays = p.payments.filter((x) => ['POSTED', 'PENDING'].includes(x.status)).length;
  // raw material PO: Receive Goods works only after a lab test of one of its items is PASS
  // raw material PO: Receive Goods works only after a lab test of one of its items is PASS.
  // Lines that need no lab test (packing covers, Semiya / Asafoetida) never block it.
  const labBlocked = p.indent_type === 'RAW_MATERIAL'
    && p.lines.some((l) => l.lab_required)
    && !p.lines.some((l) => Number(l.lab_passed_free) > 0);
  const decide = (approve) => ask({
    title: approve ? 'Approve purchase order?' : 'Reject purchase order?', message: `${p.po_number} · ${p.vendor_name} · ${money(p.total_amount)}`,
    required: !approve, label: approve ? 'Remarks' : 'Reason', confirmText: approve ? 'Approve' : 'Reject', color: approve ? COLORS.ok : COLORS.danger,
    icon: approve ? 'check-decagram' : 'close-octagon', run: (t) => api.patch(`/purchase/orders/${id}/decision`, { approve, remarks: t }), msg: approve ? 'PO approved' : 'PO rejected',

  });
  const print = async (copy) => { if (!printPurchaseOrder(p, await loadCompany(), copy)) toast('Printing works in the web app'); };

  const print = async () => { if (!printPurchaseOrder(p, await loadCompany())) toast('Printing works in the web app'); };
  const mailPo = async () => {
    try {
      const r = (await api.post(`/purchase/orders/${id}/email`, {}, LONG)).data.data;
      toast(r.email.sent ? `PO e-mailed to ${p.vendor_name}` : r.email.message);
      load();
    } catch (x) { toast(errMsg(x)); }
  };
  const mail = emailState(p);

  const actions = (
    <>
      {['PENDING_APPROVAL', 'REJECTED'].includes(p.status) && can('purchase_order', 'edit') && <ActionBtn outline icon="pencil" label={p.status === 'REJECTED' ? 'Edit & resubmit' : 'Edit'} onPress={() => setModal({ kind: 'edit' })} />}
      {p.status === 'PENDING_APPROVAL' && can('purchase_order', 'approve') && <ActionBtn outline icon="close-octagon" color={COLORS.danger} label="Reject" onPress={() => decide(false)} />}
      {p.status === 'PENDING_APPROVAL' && can('purchase_order', 'approve') && <ActionBtn icon="check-decagram" color={COLORS.ok} label="Approve" onPress={() => decide(true)} />}
    {RECEIVABLE.includes(p.status) && can('grn', 'create') && <ActionBtn icon="truck-check-outline" color={labBlocked ? COLORS.grey : COLORS.green} label={isPhone ? 'Receive' : 'Receive Goods'} onPress={() => (labBlocked ? toast('Lab test must be PASS first. Goods can be received only for the tested quantity') : setModal({ kind: 'grn' }))} />}
      {live && p.outstanding > 0 && can('vendor_payment', 'create') && <ActionBtn outline icon="cash-plus" color={COLORS.green} label={isPhone ? 'Pay' : 'Record Payment'} onPress={() => setModal({ kind: 'pay' })} />}
      {RECEIVABLE.includes(p.status) && can('purchase_order', 'edit') && (
        <ActionBtn outline icon="lock-check" color={COLORS.grey} label={isPhone ? 'Close' : 'Close (short)'} onPress={() => ask({ title: 'Close this PO?', message: 'Use this when the rest will not be delivered. The quantity not received goes back to the indent, and only the accepted goods are payable.', required: true, label: 'Reason', confirmText: 'Close PO', color: COLORS.grey, icon: 'lock-check', run: (t) => api.patch(`/purchase/orders/${id}/close`, { reason: t }), msg: 'PO closed' })} />
      )}
      {['PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'REJECTED'].includes(p.status) && !postedGrns && !postedPays && can('purchase_order', 'edit') && (
        <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => ask({ title: 'Cancel this PO?', message: `${p.po_number}. Its quantity goes back to the indent.`, required: true, label: 'Reason', confirmText: 'Cancel PO', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/purchase/orders/${id}/cancel`, { reason: t }), msg: 'PO cancelled' })} />
      )}
    </>
  );

  const itemCols = [
    { key: 'material_description', label: 'Item', flex: 1.9, width: 170, render: (l) => (
      <View><Text style={s.item}>{l.material_description}</Text>{!!(l.specification || l.machine_model) && <Text style={s.sub}>{[l.specification, l.machine_name, l.machine_model].filter(Boolean).join(' · ')}</Text>}</View>
    ) },
    { key: 'ordered_qty', label: 'Ordered', flex: 1.1, width: 95, align: 'right', bold: true, render: (l) => qtyText(l.ordered_qty, l.unit) },
    { key: 'received_qty', label: 'Received', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.received_qty) },
    { key: 'accepted_qty', label: 'Accepted', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.accepted_qty), color: (l) => (l.accepted_qty > 0 ? COLORS.ok : COLORS.text) },
    { key: 'rejected_qty', label: 'Rejected', flex: 1, width: 85, align: 'right', render: (l) => qtyText(l.rejected_qty), color: (l) => (l.rejected_qty > 0 ? COLORS.danger : COLORS.text) },
    { key: 'pending_qty', label: 'Pending', flex: 1, width: 85, align: 'right', bold: true, render: (l) => qtyText(l.pending_qty), color: (l) => (l.pending_qty > 0 ? COLORS.warn : COLORS.ok) },
    { key: 'lab', label: 'Lab test', flex: 1.4, width: 140, render: (l) => {
      if (!l.lab_required) return '-';
      const st = l.lab_passed_free > 0 ? { tone: 'ok', text: `Passed ${qtyText(l.lab_passed_free)}` } : l.lab_open_tests > 0 ? { tone: 'warn', text: 'In test' }
        : l.lab_failed_tests > 0 ? { tone: 'danger', text: 'Failed' } : { tone: 'info', text: 'Test needed' };
      return (
        <View>
          <Badge tone={st.tone} text={st.text} />
          {RECEIVABLE.includes(p.status) && can('lab_test', 'create') && l.lab_open_tests === 0 && l.pending_qty - l.lab_passed_free > 0 && (
            <SmallBtn inRow icon="flask-outline" label="Request test" color={COLORS.primary} onPress={() => setModal({ kind: 'lab', line: l })} />
          )}
        </View>
      );
    } },
    { key: 'rate', label: 'Rate', flex: 1, width: 90, align: 'right', render: (l) => money(l.rate) },
    { key: 'tax', label: 'Disc / GST', flex: 1, width: 90, align: 'right', render: (l) => `${l.discount_percent ? `${l.discount_percent}% / ` : ''}${l.gst_percent}%` },
    { key: 'line_total', label: 'Total', flex: 1.2, width: 110, align: 'right', bold: true, render: (l) => money(l.line_total) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.green} tile={<MCI name="cart-outline" size={30} color={COLORS.green} />}
          title={p.po_number} subtitle={`${p.vendor_name} · ${p.po_date} · ${typeLabel(p.indent_type)}`}
          pills={<>{pill(st)}{live && pill(pay)}{pill({ label: p.source === 'QUOTATION' ? `From ${p.quotation_no}` : 'Direct PO', tone: 'grey' })}{!!mail && pill({ label: mail.label, tone: mail.tone })}</>}
          actions={actions} />

        <Block title="AMOUNTS" right={(
          <>
            {Platform.OS === 'web' && <SmallBtn icon="printer-outline" color={COLORS.textSoft} label="Print / PDF" onPress={print} />}
            {MAILABLE.includes(p.status) && can('purchase_order', 'edit') && <SmallBtn icon="email-outline" color={COLORS.info} label={p.email_status ? 'Resend PO email' : 'Email PO'} onPress={mailPo} />}
          </>
        )}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="PO amount" value={money(p.total_amount)} />
            <Figure label="Goods accepted (GRN value)" value={money(p.grn_value)} />
            <Figure label="Paid" value={money(p.paid_amount)} color={COLORS.ok} />
            <Figure label={p.status === 'CLOSED' ? 'Outstanding (on accepted goods)' : 'Outstanding'} value={money(p.outstanding)} color={p.outstanding > 0 ? COLORS.danger : COLORS.ok} />
          </View>
          <Text style={[s.sub, { marginTop: 8 }]}>
            {`Taxable ${money(p.sub_total)} + GST ${money(p.gst_total)}${p.freight_amount ? ` + freight ${money(p.freight_amount)}` : ''}${p.additional_charges ? ` + other ${money(p.additional_charges)}` : ''}${p.advance_amount ? ` · advance agreed ${money(p.advance_amount)}` : ''}`}
          </Text>
        </Block>

        <Block title={`ITEMS (${p.lines.length})`}>
          <LinesTable columns={itemCols} rows={p.lines} />
        </Block>

        <InfoCard title="ORDER DETAILS" rows={[
          { icon: '🏭', label: 'Vendor', value: [p.vendor_name, p.vendor_mobile, p.vendor_gst && `GST ${p.vendor_gst}`].filter(Boolean).join(' · ') },
          { icon: '📝', label: 'Indent', value: `${p.indent_no} · ${p.department}` },
          { icon: '🚚', label: 'Expected delivery', value: p.delivery_date },
          { icon: '📍', label: 'Delivery location', value: p.delivery_address },
          { icon: '💳', label: 'Payment terms', value: [p.payment_terms, p.payment_days != null && `${p.payment_days} days`].filter(Boolean).join(' · ') },
          { icon: '📌', label: 'Subject', value: p.subject },
          { label: 'Terms & conditions', value: [p.standard_terms, p.additional_terms].filter(Boolean).join('\n') },
          { label: 'Vendor e-mail', value: p.email_status ? `${p.email_status}${p.emailed_at ? ` · ${String(p.emailed_at).slice(0, 16)}` : ''}` : null },
          { icon: '🗒️', label: 'Notes', value: p.notes },
          { icon: '👤', label: 'Created by', value: `${p.created_by_name} · ${String(p.created_at).slice(0, 16)}` },
          { icon: '✅', label: p.status === 'REJECTED' ? 'Rejected by' : 'Approved by', value: p.approved_by_name ? `${p.approved_by_name} · ${String(p.approved_at || '').slice(0, 16)}` : null },
          { icon: '💬', label: 'Approval / close remarks', value: p.approval_remarks },
        ]} />
        <View style={{ alignItems: 'center', marginBottom: 12 }}>
          <Pressable onPress={() => navigation.navigate('IndentDetail', { id: p.indent_id })} style={s.link}>
            <MCI name="clipboard-text-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Open indent {p.indent_no}</Text>
          </Pressable>
        </View>

        <Block title={`GOODS RECEIPTS (${p.grns.length})`}>
          {!p.grns.length && <Text style={s.sub}>{RECEIVABLE.includes(p.status) ? 'Nothing received yet.' : 'No GRN.'}</Text>}
          {p.grns.map((g) => {
            const gs = statusOf('posted', g.status);
            return (
              <View key={g.id} style={s.row}>
                <MCI name="truck-check-outline" size={20} color={g.status === 'POSTED' ? COLORS.green : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{g.grn_no} · {g.grn_date}</Text>
                  <Text style={s.sub}>{[g.invoice_no && `Invoice ${g.invoice_no}`, g.challan_no && `DC ${g.challan_no}`, g.created_by_name].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(g.grn_value)}</Text>
                <Badge tone={gs.tone} text={gs.label} />
                {g.status === 'POSTED' && p.status !== 'CLOSED' && can('grn', 'edit') && (
                  <Pressable accessibilityLabel={`Cancel ${g.grn_no}`} style={s.x} onPress={() => ask({ title: `Cancel ${g.grn_no}?`, message: 'The accepted quantity is taken back out of Material Stock. Not possible when that stock was already used.', required: true, label: 'Reason', confirmText: 'Cancel GRN', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/purchase/grns/${g.id}/cancel`, { reason: t }), msg: 'GRN cancelled' })}>
                    <MCI name="close-circle-outline" size={20} color={COLORS.danger} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </Block>

        <Block title={`PAYMENTS (${p.payments.length})`}>
          {!p.payments.length && <Text style={s.sub}>No payment yet.</Text>}
          {p.payments.map((x) => {
            const ps = statusOf('pay', x.status);
            return (
              <View key={x.id} style={s.row}>
                <MCI name="cash-check" size={20} color={x.status === 'POSTED' ? COLORS.ok : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
                  <Text style={s.item}>{x.payment_no} · {x.payment_date} · {x.payment_type.toLowerCase()}</Text>
                  <Text style={s.sub}>{[modeLabel(x.payment_mode), x.reference_no, x.created_by_name].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={[s.item, { marginRight: 10 }]}>{money(x.amount)}</Text>
                <Badge tone={ps.tone} text={ps.label} />
                {['POSTED', 'PENDING'].includes(x.status) && can('vendor_payment', 'edit') && (
                  <Pressable accessibilityLabel={`Cancel ${x.payment_no}`} style={s.x} onPress={() => ask({ title: `Cancel ${x.payment_no}?`, message: `${money(x.amount)} will not count as paid.`, required: true, label: 'Reason', confirmText: 'Cancel payment', color: COLORS.danger, icon: 'cancel', run: (t) => api.patch(`/purchase/payments/${x.id}/cancel`, { reason: t }), msg: 'Payment cancelled' })}>
                    <MCI name="close-circle-outline" size={20} color={COLORS.danger} />
                  </Pressable>
                )}
              </View>
            );
          })}
        </Block>
      </ScrollView>

      <PurchaseOrderFormModal visible={modal?.kind === 'edit'} id={id} onDismiss={close} onSaved={() => done('PO saved and sent for approval')} />
      <GrnFormModal visible={modal?.kind === 'grn'} poId={id} onDismiss={close}
        onSaved={(g) => done(g.low_stock_alerts?.length ? g.low_stock_alerts[0] : `${g.grn_no} saved${g.stock_updated ? ', stock updated' : ''}${g.qc_pending ? ', tested material waits for final QC' : ''}`)} />
      <RawTestRequestModal visible={modal?.kind === 'lab'} poNumber={p.po_number} line={modal?.line} onDismiss={close}
        onSaved={(t) => { done(`Lab test ${t.test_no} created`); navigation.navigate('RawLabTestList'); }} />
                <PoSendModal visible={modal?.kind === 'send'} po={p} onDismiss={close} onSaved={() => done('Proof saved')} />

      <PaymentFormModal visible={modal?.kind === 'pay'} poId={id} onDismiss={close} onSaved={(x) => done(`${x.payment_no} saved. Approval 1 is next`)} />
      <ReasonDialog visible={modal?.kind === 'reason'} title={modal?.title} message={modal?.message} label={modal?.label} required={modal?.required}
        confirmText={modal?.confirmText} color={modal?.color} icon={modal?.icon} onDismiss={close}
        onConfirm={async (t) => { await modal.run(t); done(modal.msg); }} />
       </View>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 4, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  x: { marginLeft: 8, width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});