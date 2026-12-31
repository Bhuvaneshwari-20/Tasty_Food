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
import useLayout from '../../hooks/useLayout';
import { ActionBtn, Pill } from '../../components/DetailLayout';
import ReasonDialog from '../../components/purchase/ReasonDialog';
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
import { salesStatusOf, transportLabel, kgText, bagText, POD_CONDITIONS, conditionLabel, uploadDispatchPhoto, dispatchPhotoUri } from '../../sales';
import { printChallan, printPod } from '../../salesPrint';
import { COLORS, money, fmt } from '../../theme';

const TONE_COLOR = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, green: COLORS.green, primary: COLORS.primary, grey: COLORS.grey, info: COLORS.info };
const pill = (st) => <Pill key={st.label} text={st.label} color={TONE_COLOR[st.tone]} bg={`${TONE_COLOR[st.tone]}1A`} />;

export default function DispatchDetailScreen({ route, navigation }) {
  const { id } = route.params;
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone, isWide, contentWidth, width, pad } = useLayout();
  const wide = (isWide ? contentWidth : width) >= 1000;   // customer / vehicle beside the goods; smaller screens: below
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

  const edit = can('sales_dispatch', 'edit');
  const cancelled = d.status === 'CANCELLED'; const delivered = d.status === 'DELIVERED';
  const web = Platform.OS === 'web';
  const at = (x) => { const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(String(x || '')); return m ? `${m[3]}-${m[2]}-${m[1]}${m[4] ? `, ${m[4]}` : ''}` : ''; };

  // the way of the goods: sent -> delivered -> product received
  const steps = [
    { icon: 'truck-fast-outline', name: 'Sent', done: true, text: at(d.dispatch_date) },
    { icon: 'account-check-outline', name: 'Delivered', done: delivered, text: delivered ? at(d.delivered_at) : 'Not yet' },
    { icon: 'package-variant-closed-check', name: 'Product received', done: !!d.product_received_at, text: d.product_received_at ? at(d.product_received_at) : 'Not yet' },
  ];
  const now = steps.findIndex((x) => !x.done);
  // one sentence + the one button that comes next
  const say = cancelled ? { bg: COLORS.dangerBg, fg: COLORS.danger, icon: 'cancel', title: 'This challan is cancelled', text: [d.cancelled_by_name, d.cancel_reason].filter(Boolean).join(' · ') }
    : open ? { bg: COLORS.infoBg, fg: COLORS.info, icon: 'truck-delivery-outline', title: 'Goods are on the way', text: 'When the customer gets the goods, press Mark delivered.', btn: edit && ['Mark delivered', 'check-decagram', 'deliver'] }
      : !d.product_received_at ? { bg: COLORS.warnBg, fg: COLORS.warn, icon: 'camera-outline', title: 'Delivered. Product photo is left', text: 'Add the photo of the received product.', btn: edit && ['Receive product', 'package-variant-closed-check', 'receive'] }
        : { bg: COLORS.okBg, fg: COLORS.ok, icon: 'check-circle-outline', title: 'Everything is finished', text: `Received by ${d.received_by || '-'}` };

  const packetsText = (l) => (l.free_qty && l.quantity === l.invoiced_qty ? `${fmt(l.quantity - l.free_qty)} + ${fmt(l.free_qty)} free` : l.quantity !== l.invoiced_qty ? `of ${fmt(l.invoiced_qty)} in the invoice` : '');
  const goods = (
    <View style={s.card}>
      <View style={s.cardH}><Text style={s.cardT}>Goods sent</Text><Text style={s.sub}>{`${d.lines.length} item${d.lines.length === 1 ? '' : 's'}`}</Text></View>
      {d.lines.map((l) => (
        <View key={l.id} style={[s.line, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={isPhone ? { marginBottom: 8 } : { flex: 1, minWidth: 0 }}>
            <Text style={s.name}>{l.product_name}{l.is_free ? ' (Free)' : ''}</Text>
            <Text style={s.pack}>{`${l.packing_size_label} packet`}{!!l.hsn_code && <Text style={s.sub}>{`   HSN ${l.hsn_code}`}</Text>}</Text>
          </View>
          <View style={{ flexDirection: 'row' }}>
          <View style={[s.col, isPhone ? { flex: 1.3, alignItems: 'flex-start' } : { width: 150 }]}><Text style={s.big}>{fmt(l.quantity)}<Text style={s.unit}> packets</Text></Text>{!!packetsText(l) && <Text style={s.sub}>{packetsText(l)}</Text>}</View>
          <View style={[s.col, isPhone ? { flex: 1, alignItems: 'flex-start' } : { width: 125 }]}><Text style={s.mid}>{l.pcs_per_bundle ? bagText(l.quantity, l.pcs_per_bundle) : 'Bag size not set'}</Text><Text style={s.sub}>{kgText(l.kg)}</Text></View>
          <View style={[s.col, isPhone ? { flex: 1 } : { width: 115, justifyContent: 'center' }]}><Text style={s.mid}>{money(l.value)}</Text></View>
          </View>
        </View>
      ))}
      <View style={s.totalR}>
        {[['Total packets', fmt(d.total_qty)], ['Total weight', kgText(d.total_kg)], ['Goods value', money(d.dispatch_value)]].map(([k, v], i) => (
          <View key={k} style={[{ flex: isPhone && i === 2 ? 1.5 : 1, minWidth: 0 }, i > 0 && s.totalLine]}><Text style={s.sub}>{k}</Text><Text style={[s.totalV, isPhone && { fontSize: 15.5 }]} numberOfLines={1} adjustsFontSizeToFit>{v}</Text></View>
        ))}
      </View>
    </View>
  );

  const Info = (icon, label, value, add) => (
    <View key={label} style={s.info}>
      <View style={s.infoI}><MCI name={icon} size={18} color={value ? COLORS.info : COLORS.greyLight} /></View>
      <View style={{ flex: 1, minWidth: 0 }}><Text style={s.sub}>{label}</Text><Text style={[s.infoV, !value && { color: COLORS.grey, fontWeight: '600' }]}>{value || 'Not added'}</Text></View>
      {!!add && <Pressable onPress={add[1]} accessibilityRole="button" accessibilityLabel={add[2]} style={({ hovered }) => [s.add, hovered && { borderColor: COLORS.primary }]}><Text style={s.addT}>{add[0]}</Text></Pressable>}
    </View>
  );
  const showIf = (icon, label, value) => (value ? Info(icon, label, value) : null);   // shown only when there is something
  const result = delivered && (
        <View style={s.card}>
          <Text style={[s.cardT, { marginBottom: 6 }]}>Delivery result</Text>
          {Info('account-check-outline', 'Received by', d.received_by)}
          {Info('clipboard-check-outline', 'Condition', conditionLabel(d.pod_condition))}
          {Info('package-variant-closed', 'Packets received', d.received_qty === null ? '' : `${fmt(d.received_qty)} of ${fmt(d.total_qty)}`)}
          {Info('cash', 'Payment at delivery', d.receipt_no ? `${money(d.receipt_amount)} · ${modeLabel(d.receipt_mode)}\n${d.receipt_no}${d.receipt_status === 'CANCELLED' ? ' (cancelled)' : ''}` : 'No payment taken')}
          {Info('camera-outline', 'Signed copy (POD)', d.has_pod_photo ? 'Photo saved' : '', edit ? [d.has_pod_photo ? 'Replace' : 'Add', () => setModal('pod'), 'POD photo'] : null)}
        </View>
  );
  const side = (
    <View style={wide ? { width: 350 } : null}>
      <View style={s.card}>
        <Text style={[s.cardT, { marginBottom: 6 }]}>Where and how</Text>
        {Info('map-marker-outline', 'Deliver to', [d.customer_name, d.delivery_address].filter(Boolean).join('\n'))}
        {Info('truck-outline', `Vehicle (${transportLabel(d.transport_mode)})`, d.vehicle_no)}
        {Info('account-outline', 'Driver', [d.driver_name, d.driver_mobile].filter(Boolean).join(' · '))}
        {showIf('ticket-outline', 'LR / docket no', d.lr_no)}
        {Info('file-certificate-outline', 'e-Way Bill', d.eway_no ? `${d.eway_no}\nValid until ${at(d.eway_valid_until)}` : '', !cancelled && edit ? [d.eway_no ? 'Edit' : 'Add', () => setModal('eway'), `${d.eway_no ? 'Edit' : 'Add'} e-Way Bill`] : null)}
        {Info('file-document-outline', 'Invoice', d.invoice_no, can('sales_invoice', 'view') ? ['Open', () => navigation.navigate('InvoiceDetail', { id: d.invoice_id }), `Open invoice ${d.invoice_no}`] : null)}
        {showIf('note-text-outline', 'Remarks', d.remarks)}
        <Text style={[s.sub, { marginTop: 10 }]}>{`Made by ${d.created_by_name}, ${at(d.created_at)}`}</Text>
      </View>
    </View>
  );

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <ScrollView contentContainerStyle={{ padding: pad, paddingBottom: 40 }}>
        <View style={s.page}>
          {/* number, state, print */}
          <View style={[s.head, isPhone && { flexDirection: 'column', alignItems: 'stretch' }]}>
            <View style={{ flex: isPhone ? undefined : 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}><Text style={[s.no, isPhone && { fontSize: 22 }]}>{d.dispatch_no}</Text>{pill(salesStatusOf('dispatch', d.status))}</View>
              <Text style={s.who}>{d.customer_name}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: isPhone ? 12 : 0 }}>
              {web && <ActionBtn outline icon="printer" label="Print challan" onPress={() => printChallan(d)} />}
              {web && !cancelled && <ActionBtn outline icon="clipboard-check-outline" label="Print POD" onPress={() => printPod(d)} />}
              {delivered && !!d.product_received_at && edit && <ActionBtn outline icon="package-variant-closed-check" color={COLORS.ok} label="Edit received" onPress={() => setModal('receive')} />}
              {open && edit && <ActionBtn outline icon="cancel" color={COLORS.danger} label="Cancel" onPress={() => setModal('cancel')} />}
            </View>
          </View>

          {d.eway_expired && (
            <View style={s.expired}>
              <MCI name="alert-circle" size={18} color={COLORS.danger} />
              <Text style={s.expiredText}>{`e-Way Bill ${d.eway_no} was valid until ${at(d.eway_valid_until)} and the goods are not marked delivered.`}</Text>
            </View>
          )}

          {/* where the goods are now, and what to do next */}
          <View style={s.card}>
            {!cancelled && (
              <View style={s.track}>
                {steps.map((x, i) => {
                  const color = x.done ? COLORS.ok : i === now ? COLORS.info : COLORS.greyLight;
                  return (
                    <React.Fragment key={x.name}>
                      {i > 0 && <View style={[s.road, x.done && { backgroundColor: COLORS.ok }]} />}
                      <View style={[s.step, isPhone && { width: 92 }]}>
                        <View style={[s.dot, { borderColor: color }, x.done && { backgroundColor: color }]}><MCI name={x.done ? 'check' : x.icon} size={22} color={x.done ? '#fff' : color} /></View>
                        <Text style={[s.stepN, !x.done && i !== now && { color: COLORS.grey }]} numberOfLines={2}>{x.name}</Text>
                        <Text style={[s.sub, { textAlign: 'center' }]}>{x.text}</Text>
                      </View>
                    </React.Fragment>
                  );
                })}
              </View>
            )}
            <View style={[s.say, { backgroundColor: say.bg }]}>
              <MCI name={say.icon} size={26} color={say.fg} />
              <View style={{ flexGrow: 1, flexShrink: 1, flexBasis: 200 }}><Text style={[s.sayT, { color: say.fg }]}>{say.title}</Text>{!!say.text && <Text style={s.sayS}>{say.text}</Text>}</View>
              {!!say.btn && <ActionBtn icon={say.btn[1]} color={COLORS.ok} label={say.btn[0]} onPress={() => setModal(say.btn[2])} />}
            </View>
          </View>

          <View style={wide && { flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
            <View style={wide && { flex: 1, minWidth: 0 }}>
              {goods}
              {result}
              {(d.has_pod_photo || d.has_eway_photo || d.has_receive_photo) && (
                <View style={s.card}>
                  <Text style={[s.cardT, { marginBottom: 12 }]}>Photos</Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                    {d.has_pod_photo && <DocPhoto label="Signed proof of delivery" uri={dispatchPhotoUri(d.id, 'pod', ver)} />}
                    {d.has_receive_photo && <DocPhoto label="Received product" uri={dispatchPhotoUri(d.id, 'receive', ver)} />}
                    {d.has_eway_photo && <DocPhoto label="e-Way Bill" uri={dispatchPhotoUri(d.id, 'eway', ver)} />}
                  </View>
                </View>
              )}
            </View>
            {side}
          </View>
        </View>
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
  expired: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 12, padding: 12, marginBottom: 16 },
  expiredText: { flex: 1, marginLeft: 8, color: COLORS.danger, fontWeight: '700' },
  page: { width: '100%' },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 16, gap: 12 },
  no: { fontSize: 26, fontWeight: '900', color: COLORS.text, letterSpacing: -0.4 },
  who: { fontSize: 15, fontWeight: '700', color: COLORS.textSoft, marginTop: 3 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 16, backgroundColor: '#fff', padding: 18, marginBottom: 16 },
  cardH: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  cardT: { fontSize: 16.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, color: COLORS.grey, fontWeight: '600', marginTop: 1 },
  track: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'center', marginTop: 4, marginBottom: 18 },
  step: { width: 140, alignItems: 'center' },
  stepN: { fontSize: 14, fontWeight: '800', color: COLORS.text, marginTop: 7, textAlign: 'center' },
  dot: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  road: { flex: 1, maxWidth: 240, height: 3, borderRadius: 2, backgroundColor: COLORS.border, marginTop: 22, marginHorizontal: -26 },
  say: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12, borderRadius: 13, paddingHorizontal: 16, paddingVertical: 13 },
  sayT: { fontSize: 16, fontWeight: '800' },
  sayS: { fontSize: 13.5, fontWeight: '600', color: COLORS.textSoft, marginTop: 1 },
  line: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  pack: { fontSize: 13.5, fontWeight: '800', color: COLORS.primary, marginTop: 2 },
  col: { alignItems: 'flex-end' },
  big: { fontSize: 18, fontWeight: '900', color: COLORS.text, fontVariant: ['tabular-nums'] },
  mid: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, fontVariant: ['tabular-nums'] },
  unit: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  totalR: { flexDirection: 'row', backgroundColor: COLORS.surface2, borderRadius: 13, paddingVertical: 13, paddingHorizontal: 16, marginTop: 16 },
  totalLine: { borderLeftWidth: 1, borderLeftColor: COLORS.border, paddingLeft: 14, marginLeft: 8 },
  totalV: { fontSize: 20, fontWeight: '900', color: COLORS.text, marginTop: 2, fontVariant: ['tabular-nums'] },
  info: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  infoI: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.surface2, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  infoV: { fontSize: 14.5, fontWeight: '800', color: COLORS.text, marginTop: 1 },
  add: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 9, paddingHorizontal: 13, paddingVertical: 7, marginLeft: 8 },
  addT: { fontSize: 13, fontWeight: '800', color: COLORS.primary },
});