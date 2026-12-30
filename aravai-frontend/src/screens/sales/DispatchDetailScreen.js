import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, Pressable, StyleSheet, Platform, Image } from 'react-native';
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
import DateField from '../../components/DateField';
import TimeField from '../../components/TimeField';
import DocPhotoField from '../../components/DocPhotoField';
import EwayBillModal from '../../components/sales/EwayBillModal';
import { salesStatusOf, transportLabel, kgText, lineName, bagText, POD_CONDITIONS, conditionLabel, uploadDispatchPhoto, dispatchPhotoUri } from '../../sales';
import { printChallan, printPod } from '../../salesPrint';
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
  const [ver, setVer] = useState(() => Date.now());   // reloads the photos after an upload

  const load = useCallback(async () => {
    try { setD((await api.get(`/sales/dispatches/${id}`)).data.data); setError(''); } catch (e) { setError(errMsg(e)); }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const close = () => setModal(null);
  const done = (msg) => { close(); setVer(Date.now()); load(); if (msg) toast(msg); };

  if (error && !d) return <EmptyView error={error} onRetry={load} />;
  if (!d) return <LoadingView />;
  const open = d.status === 'DISPATCHED';

  const actions = (
    <>
      {Platform.OS === 'web' && <ActionBtn outline icon="printer" label="Print challan" onPress={() => printChallan(d)} />}
      {Platform.OS === 'web' && d.status !== 'CANCELLED' && <ActionBtn outline icon="clipboard-check-outline" label="Print POD" onPress={() => printPod(d)} />}
      {d.status !== 'CANCELLED' && can('sales_dispatch', 'edit') && <ActionBtn outline icon="file-certificate-outline" color={COLORS.info} label={d.eway_no ? 'Edit e-Way Bill' : 'Add e-Way Bill'} onPress={() => setModal('eway')} />}
      {d.status === 'DELIVERED' && can('sales_dispatch', 'edit') && <ActionBtn outline icon="camera" color={COLORS.ok} label={d.has_pod_photo ? 'Replace POD photo' : 'Add POD photo'} onPress={() => setModal('pod')} />}
      {d.status === 'DELIVERED' && can('sales_dispatch', 'edit') && <ActionBtn icon="package-variant-closed-check" color={COLORS.ok} label={d.product_received_at ? 'Edit received' : 'Receive product'} onPress={() => setModal('receive')} />}
      {open && can('sales_dispatch', 'edit') && <ActionBtn icon="check-decagram" color={COLORS.ok} label="Mark delivered" onPress={() => setModal('deliver')} />}
      {open && can('sales_dispatch', 'edit') && <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => setModal('cancel')} />}
    </>
  );

  const cols = [
    { key: 'p', label: 'Product', flex: 2, width: 170, render: (l) => <View><Text style={s.item}>{lineName(l)}</Text><Text style={s.sub}>{`${l.sku_code}${l.hsn_code ? ` · HSN ${l.hsn_code}` : ''}${l.free_qty ? ` · invoice has ${l.free_qty} free` : ''}`}</Text></View> },
    { key: 'invoiced_qty', label: 'Invoiced', flex: 0.8, width: 80, align: 'right' },
    { key: 'quantity', label: 'Sent now', flex: 0.8, width: 80, align: 'right', bold: true },
    { key: 'bags', label: 'Bags', flex: 1.2, width: 130, align: 'right', render: (l) => (l.pcs_per_bundle ? bagText(l.quantity, l.pcs_per_bundle) : 'Bag size not set') },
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

        {d.eway_expired && (
          <Block title="E-WAY BILL EXPIRED">
            <View style={s.expired}>
              <MCI name="alert-circle" size={18} color={COLORS.danger} />
              <Text style={s.expiredText}>{`e-Way Bill ${d.eway_no} was valid until ${d.eway_valid_until} and the goods are not marked delivered.`}</Text>
            </View>
          </Block>
        )}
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
          { label: 'Product received', value: d.product_received_at ? String(d.product_received_at).slice(0, 16) : null },
          { label: 'Condition', value: conditionLabel(d.pod_condition) },
          { label: 'Packets received', value: d.received_qty === null ? null : `${fmt(d.received_qty)} of ${fmt(d.total_qty)}` },
          { label: 'e-Way Bill', value: d.eway_no ? `${d.eway_no} · ${d.eway_date} · valid until ${d.eway_valid_until}` : null },
          { label: 'Payment at delivery', value: d.receipt_no ? `${d.receipt_no} · ${money(d.receipt_amount)} · ${modeLabel(d.receipt_mode)}${d.receipt_status === 'CANCELLED' ? ' (cancelled)' : ''}` : null },
          { label: 'Remarks', value: d.remarks },
          { label: 'Created by', value: `${d.created_by_name} · ${String(d.created_at).slice(0, 16)}` },
          { label: 'Cancelled', value: d.status === 'CANCELLED' ? `${d.cancelled_by_name || ''} · ${d.cancel_reason || ''}` : null },
        ]} />
        {(d.has_pod_photo || d.has_eway_photo || d.has_receive_photo) && (
          <Block title="DOCUMENTS">
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              {d.has_pod_photo && <DocPhoto label="Signed proof of delivery" uri={dispatchPhotoUri(d.id, 'pod', ver)} />}
              {d.has_receive_photo && <DocPhoto label="Received product" uri={dispatchPhotoUri(d.id, 'receive', ver)} />}
              {d.has_eway_photo && <DocPhoto label="e-Way Bill" uri={dispatchPhotoUri(d.id, 'eway', ver)} />}
            </View>
          </Block>
        )}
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
      <EwayBillModal visible={modal === 'eway'} d={d} onDismiss={close} onSaved={() => done('e-Way Bill saved')} />
      <PodPhotoModal visible={modal === 'pod'} d={d} onDismiss={close} onSaved={() => done('POD photo saved')} />
      <ReceiveModal visible={modal === 'receive'} d={d} onDismiss={close} onSaved={() => done('Product received saved')} />
      <ReasonDialog visible={modal === 'cancel'} title={`Cancel ${d.dispatch_no}?`} message="The packets become pending to send again on the invoice." label="Reason" required
        confirmText="Cancel dispatch" color={COLORS.danger} icon="cancel" onDismiss={close}
        onConfirm={async (t) => { await api.patch(`/sales/dispatches/${id}/status`, { status: 'CANCELLED', reason: t }); done('Dispatch cancelled'); }} />
    </View>
  );
}

// a saved document photo; tap to enlarge
function DocPhoto({ label, uri }) {
  const [big, setBig] = useState(false);
  return (
    <Pressable onPress={() => setBig(!big)} accessibilityLabel={`${label}: ${big ? 'shrink' : 'enlarge'}`} style={{ width: big ? '100%' : 220, marginRight: 12, marginBottom: 12 }}>
      <Image source={{ uri }} style={{ width: '100%', height: big ? 640 : 220, borderRadius: 12, backgroundColor: COLORS.greyBg }} resizeMode="contain" />
      <Text style={[s.sub, { textAlign: 'center', marginTop: 4 }]}>{label}</Text>
    </Pressable>
  );
}

// signed copy that came back after the dispatch was marked delivered
function PodPhotoModal({ visible, d, onDismiss, onSaved }) {
  const [photo, setPhoto] = useState(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (visible) { setPhoto(null); setErr(''); setSaving(false); } }, [visible]);
  const save = async () => {
    setSaving(true); setErr('');
    try { await uploadDispatchPhoto(d.id, 'pod', photo.uri); setSaving(false); onSaved && onSaved(); } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="camera" color={COLORS.ok} maxWidth={520} title="Signed POD" subtitle={`${d.dispatch_no} · ${d.customer_name}`}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!photo} label="Save photo" />}>
      <View>
        <DocPhotoField label="Photo of the signed copy" value={photo} onChange={setPhoto} disabled={saving} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

// after delivery: photo of the received product with date and time
function ReceiveModal({ visible, d, onDismiss, onSaved }) {
  const [photo, setPhoto] = useState(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!visible) return;
    const at = String(d.product_received_at || '');
    setPhoto(null); setErr(''); setSaving(false);
    setDate(at ? at.slice(0, 10) : todayStr()); setTime(at ? at.slice(11, 16) : nowTime());
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!photo && !d.has_receive_photo) { setErr('Upload the photo'); return; }
    if (!date || !time) { setErr('Enter the received date and time'); return; }
    setSaving(true); setErr('');
    try {
      if (photo) await uploadDispatchPhoto(d.id, 'receive', photo.uri);
      await api.patch(`/sales/dispatches/${d.id}/receive`, { received_date: date, received_time: time });
      setSaving(false); onSaved && onSaved();
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="package-variant-closed-check" color={COLORS.ok} maxWidth={520} title="Receive Product" subtitle={`${d.dispatch_no} · ${d.customer_name}`}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save" />}>
      <View>
        <DocPhotoField label="Upload image *" value={photo} onChange={setPhoto} disabled={saving} hint={d.has_receive_photo && !photo ? 'A photo is already saved. A new one replaces it.' : undefined} />
        <FormRow>
          <DateField label="Received date *" value={date} onChangeText={setDate} />
          <TimeField label="Received time *" value={time} onChangeText={setTime} />
        </FormRow>
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const nowTime = () => { const x = new Date(); return `${String(x.getHours()).padStart(2, '0')}:${String(x.getMinutes()).padStart(2, '0')}`; };

// Delivered: what the customer wrote on the delivery copy (who, when, condition, packets, signed photo), and optionally the money collected at the door (posted as a customer receipt)
function DeliverModal({ visible, d, canCollect, onDismiss, onSaved }) {
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [photo, setPhoto] = useState(null);
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  useEffect(() => {
    if (visible) { setPhoto(null); setF({ delivered_date: todayStr(), delivered_time: nowTime(), pod_condition: 'GOOD', received_qty: String(d.total_qty), received_by: '', remarks: '', amount: '', payment_mode: 'CASH', reference_no: '' }); setErrors({}); setErr(''); setSaving(false); }
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    const e = {};
    if (!f.received_by?.trim()) e.received_by = 'Who received the goods?';
    const amt = num(f.amount);
    if (!f.delivered_date) e.delivered_date = 'Enter the date';
    else if (f.delivered_date < d.dispatch_date) e.delivered_date = 'Before the dispatch date';
    else if (f.delivered_date > todayStr()) e.delivered_date = 'In the future';
    if (!f.delivered_time) e.delivered_time = 'Enter the time';
    else if (f.delivered_date === todayStr() && f.delivered_time > nowTime()) e.delivered_time = 'In the future';
    const got = num(f.received_qty);
    if (f.received_qty === '') e.received_qty = 'Enter the packets received';
    else if (got > d.total_qty) e.received_qty = `Only ${d.total_qty} were sent`;
    else if (f.pod_condition === 'GOOD' && got < d.total_qty) e.received_qty = 'Fewer than sent: choose "Received short"';
    else if (f.pod_condition === 'SHORT' && got >= d.total_qty) e.received_qty = 'All packets were received';
    if (f.pod_condition !== 'GOOD' && !f.remarks?.trim()) e.remarks = 'Write what was short, damaged or interchanged';
    if (amt > 0 && f.payment_mode !== 'CASH' && !f.reference_no?.trim()) e.reference_no = 'Enter the UTR / cheque / transaction number';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      // photo first: if it fails nothing is marked delivered, and saving again simply replaces it
      if (photo) await uploadDispatchPhoto(d.id, 'pod', photo.uri);
      const r = await api.patch(`/sales/dispatches/${d.id}/status`, { status: 'DELIVERED', received_by: f.received_by, remarks: f.remarks,
        delivered_date: f.delivered_date, delivered_time: f.delivered_time, pod_condition: f.pod_condition, received_qty: num(f.received_qty),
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
        <FormRow>
          <DateField label="Delivery date *" value={f.delivered_date} onChangeText={set('delivered_date')} error={errors.delivered_date} min={d?.dispatch_date} max={todayStr()} />
          <TimeField label="Delivery time *" value={f.delivered_time} onChangeText={set('delivered_time')} error={errors.delivered_time} />
        </FormRow>
        <FormRow>
          <SelectField label="Condition *" value={f.pod_condition} options={POD_CONDITIONS} onChange={set('pod_condition')} />
          <FormField label={`Packets received * (sent ${d?.total_qty ?? ''})`} digits value={f.received_qty || ''} onChangeText={set('received_qty')} error={errors.received_qty} />
        </FormRow>
        <FormField label={f.pod_condition && f.pod_condition !== 'GOOD' ? 'Remarks *' : 'Remarks'} value={f.remarks || ''} onChangeText={set('remarks')} error={errors.remarks} maxLength={255} />
        {!!f.pod_condition && f.pod_condition !== 'GOOD' && <InfoBox text="This only records what the customer wrote. Make a Sales Return on the invoice to correct the stock and the amount." />}
        <DocPhotoField label="Photo of the signed copy" value={photo} onChange={setPhoto} disabled={saving} hint={d?.has_pod_photo && !photo ? 'A photo is already saved. A new one replaces it.' : 'Can also be added later'} />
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
  expired: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 12, padding: 12 },
  expiredText: { flex: 1, marginLeft: 8, color: COLORS.danger, fontWeight: '700' },
  item: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  link: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, backgroundColor: COLORS.primarySoft },
  linkText: { color: COLORS.primary, fontWeight: '800', marginLeft: 6 },
});