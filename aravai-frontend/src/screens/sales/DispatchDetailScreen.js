import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Platform } from 'react-native';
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
import ModalShell from '../../components/ModalShell';
import FormField from '../../components/FormField';
import FormRow from '../../components/FormRow';
import SelectField from '../../components/SelectField';
import { ErrorBox, ModalFooter, InfoBox, Label, todayStr } from '../../components/FormBits';
import { PAYMENT_MODES, modeLabel, num } from '../../purchase';
import { salesStatusOf, transportLabel, kgText } from '../../sales';
import { printChallan } from '../../salesPrint';
import { COLORS, money, fmt } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function DispatchDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(null);

  const load = useCallback(async () => {
    try { setD((await api.get(`/sales/dispatches/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => setModal(null);
  const done = (msg) => { close(); load(); if (msg) toast(msg); };

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;
  const open = d.status === 'DISPATCHED';

  const actions = (
    <>
      {Platform.OS === 'web' && <ActionBtn outline icon="printer" label="Print challan" onPress={() => printChallan(d)} />}
      {open && can('sales_dispatch', 'edit') && <ActionBtn icon="check-decagram" color={COLORS.ok} label="Mark delivered" onPress={() => setModal('deliver')} />}
      {open && can('sales_dispatch', 'edit') && <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => setModal('cancel')} />}
    </>
  );

  const cols = [
    { key: 'p', label: 'Product', flex: 2, width: 170, render: (l) => <View><Text style={s.item}>{`${l.product_name} · ${l.packing_size_label}`}</Text><Text style={s.sub}>{`${l.sku_code}${l.hsn_code ? ` · HSN ${l.hsn_code}` : ''}`}</Text></View> },
    { key: 'invoiced_qty', label: 'Invoiced', flex: 0.8, width: 80, align: 'right' },
    { key: 'quantity', label: 'Sent now', flex: 0.8, width: 80, align: 'right', bold: true },
    { key: 'kg', label: 'Weight', flex: 0.9, width: 90, align: 'right', render: (l) => kgText(l.kg) },
    { key: 'value', label: 'Value', flex: 1, width: 100, align: 'right', render: (l) => money(l.value) },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ paddingBottom: 40 }}>
        <DetailHeader color={COLORS.info} tile={<MCI name="truck-delivery-outline" size={30} color={COLORS.info} />}
          title={d.dispatch_no} subtitle={`${d.customer_name} · ${d.dispatch_date} · invoice ${d.invoice_no}`}
          pills={<>{pill(salesStatusOf('dispatch', d.status))}<Pill text={transportLabel(d.transport_mode)} color={COLORS.grey} bg={`${COLORS.grey}1A`} /></>}
          actions={actions} />

        <Block title="THIS CHALLAN">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 }}>
            <Figure label="Packets" value={fmt(d.total_qty)} />
            <Figure label="Weight" value={kgText(d.total_kg)} />
            <Figure label="Goods value" value={money(d.dispatch_value)} />
            {d.receipt_no && <Figure label="Collected at delivery" value={money(d.receipt_amount)} color={COLORS.ok} />}
          </View>
        </Block>

        <Block title={`GOODS (${d.lines.length})`}>
          <LinesTable columns={cols} rows={d.lines} />
        </Block>

        <InfoCard title="DELIVERY" rows={[
          { label: 'Deliver to', value: d.delivery_address },
          { label: 'Vehicle', value: d.vehicle_no },
          { label: 'Driver', value: [d.driver_name, d.driver_mobile].filter(Boolean).join(' · ') },
          { label: 'LR / docket no', value: d.lr_no },
          { label: 'Delivered', value: d.status === 'DELIVERED' ? `${String(d.delivered_at || '').slice(0, 16)} · received by ${d.received_by || '-'}` : null },
          { label: 'Payment at delivery', value: d.receipt_no ? `${d.receipt_no} · ${money(d.receipt_amount)} · ${modeLabel(d.receipt_mode)}${d.receipt_status === 'CANCELLED' ? ' (cancelled)' : ''}` : null },
          { label: 'Remarks', value: d.remarks },
          { label: 'Created by', value: `${d.created_by_name} · ${String(d.created_at).slice(0, 16)}` },
          { label: 'Cancelled', value: d.status === 'CANCELLED' ? `${d.cancelled_by_name || ''} · ${d.cancel_reason || ''}` : null },
        ]} />
        {can('sales_invoice', 'view') && (
          <View style={{ alignItems: 'center', marginBottom: 12 }}>
            <Pressable onPress={() => navigation.navigate('InvoiceDetail', { id: d.invoice_id })} style={s.link}>
              <MCI name="file-document-outline" size={16} color={COLORS.primary} /><Text style={s.linkText}>Open invoice {d.invoice_no}</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      <DeliverModal visible={modal === 'deliver'} d={d} canCollect={can('customer_receipt', 'create')} onDismiss={close}
        onSaved={(r) => done(r.receipt ? `Delivered · ${r.receipt.receipt_no} for ${money(r.receipt.amount)} saved` : 'Marked delivered')} />
      <ReasonDialog visible={modal === 'cancel'} title={`Cancel ${d.dispatch_no}?`} message="The packets become pending to send again on the invoice." label="Reason" required
        confirmText="Cancel dispatch" color={COLORS.danger} icon="cancel" onDismiss={close}
        onConfirm={async (t) => { await api.patch(`/sales/dispatches/${id}/status`, { status: 'CANCELLED', reason: t }); done('Dispatch cancelled'); }} />
    </View>
  );
}

// Delivered: who received it, and optionally the money collected at the door (posted as a customer receipt)
function DeliverModal({ visible, d, canCollect, onDismiss, onSaved }) {
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  useEffect(() => {
    if (visible) { setF({ received_by: '', remarks: '', amount: '', payment_mode: 'CASH', reference_no: '' }); setErrors({}); setErr(''); setSaving(false); }
  }, [visible]);
  const save = async () => {
    const e = {};
    if (!f.received_by?.trim()) e.received_by = 'Who received the goods?';
    const amt = num(f.amount);
    if (amt > 0 && f.payment_mode !== 'CASH' && !f.reference_no?.trim()) e.reference_no = 'Enter the UTR / cheque / transaction number';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.patch(`/sales/dispatches/${d.id}/status`, { status: 'DELIVERED', received_by: f.received_by, remarks: f.remarks,
        payment: amt > 0 ? { amount: amt, payment_mode: f.payment_mode, reference_no: f.reference_no, receipt_date: todayStr() } : undefined });
      setSaving(false); onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="check-decagram" color={COLORS.ok} maxWidth={560}
      title="Mark Delivered" subtitle={d ? `${d.dispatch_no} · ${d.customer_name}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Delivered" />}>
      <View>
        <FormField label="Received by *" value={f.received_by || ''} onChangeText={set('received_by')} error={errors.received_by} maxLength={100} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        {canCollect && (
          <>
            <Label>PAYMENT COLLECTED AT DELIVERY (OPTIONAL)</Label>
            <FormRow>
              <FormField label="Amount (Rs)" numeric value={f.amount || ''} onChangeText={set('amount')} hint="Posted as a customer receipt against the invoice" />
              <SelectField label="Payment mode" value={f.payment_mode} options={PAYMENT_MODES} onChange={set('payment_mode')} />
            </FormRow>
            {num(f.amount) > 0 && f.payment_mode !== 'CASH' && (
              <FormField label="Reference / UTR / cheque no *" value={f.reference_no || ''} onChangeText={set('reference_no')} error={errors.reference_no} maxLength={60} />
            )}
          </>
        )}
        {!canCollect && <InfoBox text="Money collected at the door is entered in Customer Receipts by the accounts team." />}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});
