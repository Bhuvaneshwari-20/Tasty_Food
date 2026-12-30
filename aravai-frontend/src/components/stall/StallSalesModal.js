import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import SelectField from '../SelectField';
import { PAY_MODES } from './StallPaymentModal';
import { ErrorBox, InfoBox, ModalFooter, Label, todayStr } from '../FormBits';
import { LineCard, TotalsBox } from '../purchase/FormParts';
import { DATE_RE, num } from '../../productionUtils';
import { n, pendingOf, ymdOnly } from '../../stall';
import { fmt, money } from '../../theme';

const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;

// Record what was actually sold at the stall. Only packets still lying at the stall (issued - sold - returned) can be sold.
export default function StallSalesModal({ visible, stall, onDismiss, onSaved }) {
  const rows = (stall?.items || []).filter((it) => pendingOf(it) > 0);
  const [qty, setQty] = useState({});
  const [disc, setDisc] = useState({});   // rupees off, per item
  const [f, setF] = useState({ sale_date: todayStr(), remarks: '', paid: '', mode: 'CASH', ref: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible) return;
    setQty({}); setDisc({}); setErrors({}); setErr(''); setSaving(false);
    setF({ sale_date: todayStr(), remarks: '', paid: '', mode: 'CASH', ref: '' });
  }, [visible]);

  const grossOf = (it) => r2(num(qty[it.id]) * n(it.selling_price));
  const discOf = (it) => (num(qty[it.id]) > 0 ? num(disc[it.id]) : 0);
  const amountOf = (it) => Math.max(0, r2(grossOf(it) - discOf(it)));
  const totalQty = rows.reduce((a, it) => a + num(qty[it.id]), 0);
  const totalDisc = r2(rows.reduce((a, it) => a + discOf(it), 0));
  const total = r2(rows.reduce((a, it) => a + amountOf(it), 0));

  const paidNow = num(f.paid);
  // the company owes: earlier balance of this stall + the sales entered now
  const prevDue = Math.max(0, r2(n(stall?.sales_amount) - n(stall?.paid_amount) - n(stall?.pending_payment)));   // money waiting for approval is not asked again
  const due = r2(total + prevDue);
  const save = async () => {
    const e = {};
    if (!DATE_RE.test(f.sale_date)) e.sale_date = 'Use YYYY-MM-DD';
    else if (stall?.stall_date && f.sale_date < ymdOnly(stall.stall_date)) e.sale_date = 'Before the stall date';
    let any = false;
    rows.forEach((it) => {
      const q = num(qty[it.id]);
      if (!q) return;
      any = true;
      if (!Number.isInteger(q) || q < 0) e[`q${it.id}`] = 'Whole packets';
      else if (q > pendingOf(it)) e[`q${it.id}`] = `Only ${fmt(pendingOf(it))} at the stall`;
      if (discOf(it) < 0 || discOf(it) > grossOf(it)) e[`d${it.id}`] = `Up to ${money(grossOf(it))}`;
    });
    if (!any) e.lines = 'Enter the packets sold for at least one product';
    if (paidNow < 0 || (paidNow > 0 && paidNow > due + 0.004)) e.paid = `Cannot be more than ${money(due)}`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/stalls/${stall.id}/sales`, {
        sales_date: f.sale_date, remarks: f.remarks.trim(),
        items: rows.filter((it) => num(qty[it.id]) > 0).map((it) => ({ stall_item_id: it.id, sold_qty: num(qty[it.id]), discount_amount: discOf(it) })),
        ...(paidNow > 0 ? { payment: { amount: paidNow, payment_mode: f.mode, reference_no: f.ref.trim() } } : {}),
      });
      setSaving(false);
      onSaved && onSaved(r.data.data, { packets: totalQty, total });
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-register" maxWidth={760}
      title="Record Stall Sales" subtitle={stall ? `${stall.stall_no} · ${stall.name}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!rows.length} label="Save Sales" />}>
      <View>
        {!rows.length && <InfoBox text="Every issued packet is already sold or returned, so there is nothing left to sell." />}
        {!!rows.length && (
          <>
            <FormRow>
              <DateField label="Sales date *" value={f.sale_date} onChangeText={(v) => setF((p) => ({ ...p, sale_date: v }))} error={errors.sale_date} min={ymdOnly(stall?.stall_date) || undefined} />
              <FormField label="Remarks" value={f.remarks} onChangeText={(v) => setF((p) => ({ ...p, remarks: v }))} maxLength={255} />
            </FormRow>
            <Label>SOLD PACKETS</Label>
            {rows.map((it, i) => (
              <LineCard key={it.id} index={i} title={`${it.product_name}${it.packing_size_label ? ` · ${it.packing_size_label}` : ''}`}
                subtitle={`${it.batch_no ? `Batch ${it.batch_no} · ` : ''}Issued ${fmt(it.issued)} · previously sold ${fmt(it.sold)} · returned ${fmt(it.returned)} · at stall ${fmt(pendingOf(it))} · ${money(it.selling_price)} / pkt`}>
                <FormRow>
                  <FormField label="New sales quantity" digits value={qty[it.id] || ''} onChangeText={(v) => { setQty((p) => ({ ...p, [it.id]: v })); setErrors((p) => ({ ...p, [`q${it.id}`]: undefined, lines: undefined })); }}
                    error={errors[`q${it.id}`]} hint={`Up to ${fmt(pendingOf(it))}`} />
                  <FormField label="Discount (₹)" numeric value={disc[it.id] || ''} onChangeText={(v) => { setDisc((p) => ({ ...p, [it.id]: v })); setErrors((p) => ({ ...p, [`d${it.id}`]: undefined })); }}
                    error={errors[`d${it.id}`]} hint="Leave empty for no discount" />
                  <FormField label="Sales amount (₹)" value={amountOf(it) > 0 ? String(amountOf(it)) : ''} onChangeText={() => {}} disabled hint={`Quantity × ${money(it.selling_price)} − discount`} />
                </FormRow>
              </LineCard>
            ))}
            <ErrorBox text={errors.lines} />
            <TotalsBox rows={[{ label: 'Packets sold now', text: fmt(totalQty) }, totalDisc > 0 && { label: 'Discount', value: totalDisc }, { label: 'Total sales amount', value: total, grand: true }]} />
            <Label style={{ marginTop: 14 }}>AMOUNT RECEIVED (OPTIONAL)</Label>
            {prevDue > 0 && <InfoBox tone="ok" text={`Earlier balance ${money(prevDue)} + these sales ${money(total)} = ${money(due)} to be paid`} />}
            <FormRow>
              <FormField label="Amount received now (₹)" numeric value={f.paid} onChangeText={(v) => { setF((p) => ({ ...p, paid: v })); setErrors((p) => ({ ...p, paid: undefined })); }} error={errors.paid}
                hint={paidNow > 0 ? `Balance after this: ${money(Math.max(0, r2(due - paidNow)))}` : 'Leave empty if nothing is paid yet'} />
              <SelectField label="Payment mode" value={f.mode} options={PAY_MODES} onChange={(v) => setF((p) => ({ ...p, mode: v }))} />
            </FormRow>
            {paidNow > 0 && f.mode !== 'CASH' && <FormField label={f.mode === 'UPI' ? 'UPI reference' : 'Reference no'} value={f.ref} onChangeText={(v) => setF((p) => ({ ...p, ref: v }))} maxLength={60} />}
          </>
        )}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}