import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, Segmented } from '../purchase/FormParts';
import { num } from '../../purchase';
import { TRANSPORT_MODES, kgText, lineName, bagText, ewayErrors } from '../../sales';
import { COLORS } from '../../theme';

// New dispatch (delivery challan) for a posted invoice. Each line can be sent in parts.
export default function DispatchFormModal({ visible, invoiceId, onDismiss, onSaved }) {
  const [pending, setPending] = useState([]);
  const [inv, setInv] = useState(null);
  const [lines, setLines] = useState([]);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  const pick = (x) => {
    setInv(x);
    setLines(x ? x.lines.map((l) => ({ ...l, qty: String(l.remaining) })) : []);
    if (x) setF((p) => ({ ...p, invoice_id: x.invoice_id, delivery_address: x.address || '', vehicle_no: x.vehicle_no || '' }));
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setInv(null); setLines([]);
    setF({ invoice_id: invoiceId || null, dispatch_date: todayStr(), transport_mode: 'OWN_VEHICLE', vehicle_no: '', driver_name: '', driver_mobile: '', lr_no: '', delivery_address: '', remarks: '', eway_no: '', eway_date: todayStr(), eway_valid_until: '' });
    api.get('/sales/dispatches/pending-invoices', { params: { invoice_id: invoiceId || undefined } })
      .then((r) => { setPending(r.data.data.items); if (invoiceId) pick(r.data.data.items[0] || null); })
      .catch((x) => setErr(errMsg(x)));
  }, [visible, invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const opts = useMemo(() => pending.map((i) => ({ value: i.invoice_id, label: `${i.invoice_no} · ${i.customer_name} · ${i.remaining_packets} pkt to send` })), [pending]);
  const setQty = (i) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, qty: val } : l)));
  const totalQty = lines.reduce((a, l) => a + num(l.qty), 0);
  const totalKg = lines.reduce((a, l) => a + (num(l.qty) * l.weight_grams) / 1000, 0);
  const needsVehicle = f.transport_mode === 'OWN_VEHICLE';

  const save = async () => {
    const e = {};
    if (!inv) e.invoice = 'Select the invoice';
    lines.forEach((l, i) => {
      const q = num(l.qty);
      if (!q) return;
      if (!Number.isInteger(q) || q < 0) e[`q${i}`] = 'Whole packets';
      else if (q > l.remaining) e[`q${i}`] = `Only ${l.remaining} left to send`;
    });
    if (inv && !totalQty) e.lines = 'Enter the packets to send';
    if (needsVehicle && !f.vehicle_no?.trim()) e.vehicle_no = 'Vehicle no is needed for own vehicle';
    if (f.driver_mobile && !/^[0-9]{10}$/.test(f.driver_mobile)) e.driver_mobile = '10 digits';
    Object.assign(e, ewayErrors(f, false));
    if (inv && f.dispatch_date < inv.invoice_date) e.date = 'Before the invoice date';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post('/sales/dispatches', { ...f, eway_date: f.eway_no ? f.eway_date : undefined, eway_valid_until: f.eway_no ? f.eway_valid_until : undefined, invoice_id: inv.invoice_id,
        lines: lines.filter((l) => num(l.qty) > 0).map((l) => ({ invoice_detail_id: l.invoice_detail_id, quantity: num(l.qty) })) });
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-delivery-outline" maxWidth={720}
      title="New Dispatch" subtitle={inv ? `${inv.invoice_no} · ${inv.customer_name}` : 'Delivery challan for an invoice'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!inv} label="Save Dispatch" />}>
      <View>
        {!invoiceId && <SelectField label="Invoice *" value={f.invoice_id} options={opts} error={errors.invoice} onChange={(id) => pick(pending.find((x) => x.invoice_id === id) || null)} />}
        {!opts.length && <InfoBox tone="ok" text="Every posted invoice is fully dispatched." />}
        {!!inv && (
          <>
            <Label>PACKETS TO SEND</Label>
            {lines.map((l, i) => (
              <LineCard key={l.invoice_detail_id} index={i} title={lineName(l)}
                subtitle={`Invoiced ${l.quantity}${l.free_qty ? ` (with ${l.free_qty} free)` : ''} · sent ${l.sent} · left ${bagText(l.remaining, l.pcs_per_bag)} (${kgText(l.remaining_kg)})`}>
                <FormField label="Packets now" digits value={l.qty} onChangeText={setQty(i)} error={errors[`q${i}`]} />
              </LineCard>
            ))}
            <ErrorBox text={errors.lines} />
            <Text style={{ fontWeight: '700', color: COLORS.textSoft, marginBottom: 12 }}>{`This challan: ${totalQty} packets · ${kgText(Math.round(totalKg * 1000) / 1000)}`}</Text>
            <Label>TRANSPORT</Label>
            <Segmented options={TRANSPORT_MODES} value={f.transport_mode} onChange={set('transport_mode')} />
            <FormRow>
              <FormField label={`Vehicle no${needsVehicle ? ' *' : ''}`} value={f.vehicle_no} onChangeText={(t) => set('vehicle_no')(t.toUpperCase())} error={errors.vehicle_no} maxLength={20} />
              <FormField label="LR / docket no" value={f.lr_no} onChangeText={set('lr_no')} maxLength={50} />
            </FormRow>
            <FormRow>
              <FormField label="Driver name" value={f.driver_name} onChangeText={set('driver_name')} maxLength={100} />
              <FormField label="Driver mobile" digits value={f.driver_mobile} onChangeText={set('driver_mobile')} error={errors.driver_mobile} maxLength={10} />
            </FormRow>
            <FormField label="e-Way Bill no (if any)" digits value={f.eway_no} onChangeText={set('eway_no')} error={errors.eway_no} maxLength={12} hint="Can also be added later, with a photo" />
            {!!f.eway_no && (
              <FormRow>
                <DateField label="e-Way Bill date *" value={f.eway_date} onChangeText={set('eway_date')} error={errors.eway_date} max={todayStr()} />
                <DateField label="Valid until *" value={f.eway_valid_until} onChangeText={set('eway_valid_until')} error={errors.eway_valid_until} min={f.eway_date} />
              </FormRow>
            )}
            <FormField label="Delivery address" value={f.delivery_address} onChangeText={set('delivery_address')} maxLength={500} />
            <FormRow>
              <DateField label="Dispatch date *" value={f.dispatch_date} onChangeText={set('dispatch_date')} error={errors.date} min={inv.invoice_date} />
              <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
            </FormRow>
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
