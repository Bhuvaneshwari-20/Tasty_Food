import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import SelectField from '../SelectField';
import { ErrorBox, InfoBox, ModalFooter, todayStr } from '../FormBits';
import { TotalsBox } from '../purchase/FormParts';
import { DATE_RE, num } from '../../productionUtils';
import { n, ymdOnly } from '../../stall';
import { money } from '../../theme';

export const PAY_MODES = [
  { value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'BANK_TRANSFER', label: 'Bank transfer' },
  { value: 'CHEQUE', label: 'Cheque' }, { value: 'OTHER', label: 'Other' },
];

// Money received for the stall's sales (many entries per stall: Rs 100 UPI now, Rs 50 cash later).
//   balance = stall sales amount - already paid. The server refuses more than the balance.
export default function StallPaymentModal({ visible, stall, onDismiss, onSaved }) {
  const sales = n(stall?.sales_amount), paid = n(stall?.paid_amount), pending = n(stall?.pending_payment), balance = Math.max(0, Math.round((sales - paid - pending) * 100) / 100);
  const [f, setF] = useState({ payment_date: todayStr(), payment_mode: 'CASH', amount: '', reference_no: '', received_by: '', remarks: '' });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => { setF((p) => ({ ...p, [k]: v })); setErrors((p) => ({ ...p, [k]: undefined })); };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ payment_date: todayStr(), payment_mode: 'CASH', amount: balance > 0 ? String(balance) : '', reference_no: '', received_by: '', remarks: '' });
  }, [visible]); // eslint-disable-line react-hooks/exhaustive-deps

  const amt = num(f.amount);
  const save = async () => {
    const e = {};
    if (!DATE_RE.test(f.payment_date)) e.payment_date = 'Use YYYY-MM-DD';
    else if (stall?.stall_date && f.payment_date < ymdOnly(stall.stall_date)) e.payment_date = 'Before the stall date';
    if (!(amt > 0)) e.amount = 'Enter the amount received';
    else if (amt > balance + 0.004) e.amount = `Only ${money(balance)} is balance`;
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/stalls/${stall.id}/payments`, {
        payment_date: f.payment_date, payment_mode: f.payment_mode, amount: amt,
        reference_no: f.reference_no.trim(), received_by: f.received_by.trim(), remarks: f.remarks.trim(),
      });
      setSaving(false);
      onSaved && onSaved(r.data.data, { amount: amt });
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-plus" maxWidth={620}
      title="Add Payment" subtitle={stall ? `${stall.stall_no} · ${stall.name}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={balance <= 0} label="Send for Approval" />}>
      <View>
        {balance <= 0 && <InfoBox tone="ok" text={pending > 0 ? `${money(pending)} is waiting for approval. Nothing more is left to enter.` : 'Whole sales amount is already paid. Nothing is pending.'} />}
        {balance > 0 && <InfoBox tone="ok" text="After saving, the payment needs Approval 1, 2 and 3. It counts as received after the third approval." />}
        <FormRow>
          <DateField label="Payment date *" value={f.payment_date} onChangeText={set('payment_date')} error={errors.payment_date} min={ymdOnly(stall?.stall_date) || undefined} />
          <SelectField label="Payment mode *" value={f.payment_mode} options={PAY_MODES} onChange={set('payment_mode')} />
        </FormRow>
        <FormRow>
          <FormField label="Amount received (₹) *" numeric value={f.amount} onChangeText={set('amount')} error={errors.amount} hint={`Balance ${money(balance)}`} />
          <FormField label={f.payment_mode === 'UPI' ? 'UPI reference' : 'Reference no'} value={f.reference_no} onChangeText={set('reference_no')} maxLength={60} />
        </FormRow>
        <FormRow>
          <FormField label="Received by" value={f.received_by} onChangeText={set('received_by')} maxLength={100} />
          <FormField label="Remarks" value={f.remarks} onChangeText={set('remarks')} maxLength={255} />
        </FormRow>
        <TotalsBox rows={[
          { label: 'Sales amount', value: sales }, { label: 'Already paid', value: paid }, pending > 0 && { label: 'Waiting for approval', value: pending },
          { label: 'Balance after this payment', value: Math.max(0, Math.round((balance - amt) * 100) / 100), grand: true },
        ]} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}