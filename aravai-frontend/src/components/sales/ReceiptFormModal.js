import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, InfoBox, todayStr } from '../FormBits';
import { Figure } from '../purchase/FormParts';
import { PAYMENT_MODES, num } from '../../purchase';
import { useSalesLookups } from '../../sales';
import { COLORS, money } from '../../theme';

const OPENING = 'OPENING'; // "against the opening balance" (no invoice)
const ADVANCE = 'ADVANCE'; // advance on account (no invoice yet, no order)
const ORD = 'ORDER:';      // advance against one open sales order -> 'ORDER:<id>'

// Money received from a customer: against one invoice, the opening balance, or as an ADVANCE (on account / against a sales order).
// Invoice and opening receipts are never more than what is outstanding. An advance is held for the customer and adjusted when the invoice is made.
export default function ReceiptFormModal({ visible, customerId, invoiceId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible && !customerId);
  const [f, setF] = useState({});
  const [dues, setDues] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  const loadDues = async (cid, preferInvoice) => {
    setDues(null);
    setF((p) => ({ ...p, customer_id: cid, target: null }));
    if (!cid) return;
    try {
      const d = (await api.get(`/sales/customers/${cid}/dues`)).data.data;
      setDues(d);
      const target = preferInvoice && d.invoices.some((i) => i.id === preferInvoice) ? preferInvoice
        : d.invoices.length ? d.invoices[0].id : d.opening_outstanding > 0 ? OPENING : ADVANCE;
      setF((p) => ({ ...p, target }));
    } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setDues(null);
    setF({ customer_id: customerId || null, target: null, receipt_date: todayStr(), amount: '', payment_mode: 'BANK_TRANSFER', received_in: '', reference_no: '', remarks: '' });
    if (customerId) loadDues(customerId, invoiceId);
  }, [visible, customerId, invoiceId]); // eslint-disable-line react-hooks/exhaustive-deps

  const customerOpts = useMemo(() => (lk?.customers || []).map((c) => ({ value: c.id, label: `${c.customer_name}${c.city ? ` · ${c.city}` : ''}` })), [lk]);
  const targetOpts = useMemo(() => {
    if (!dues) return [];
    const o = dues.invoices.map((i) => ({ value: i.id, label: `${i.invoice_no} · ${i.invoice_date} · outstanding ${money(i.outstanding)}` }));
    if (dues.opening_outstanding > 0) o.push({ value: OPENING, label: `Opening balance · outstanding ${money(dues.opening_outstanding)}` });
    (dues.orders || []).forEach((so) => o.push({ value: `${ORD}${so.id}`, label: `Advance for ${so.order_no} · order ${money(so.total_amount)} · advance room ${money(so.advance_balance)}` }));
    o.push({ value: ADVANCE, label: 'Advance on account (no invoice / order yet)' });
    return o;
  }, [dues]);
  const isAdv = f.target === ADVANCE || String(f.target || '').startsWith(ORD);
  const so = dues && String(f.target || '').startsWith(ORD) ? (dues.orders || []).find((x) => `${ORD}${x.id}` === f.target) : null;
  const inv = dues && !isAdv && f.target !== OPENING ? dues.invoices.find((i) => i.id === f.target) : null;
  // limit: invoice / opening = outstanding, order advance = room left on that order, advance on account = no limit
  const due = !dues ? 0 : f.target === ADVANCE ? Infinity : so ? so.advance_balance : f.target === OPENING ? dues.opening_outstanding : inv ? inv.outstanding : 0;

  const save = async () => {
    const e = {};
    if (!f.customer_id) e.customer = 'Select the customer';
    if (!f.target) e.target = 'Select what this money is for';
    const a = num(f.amount);
    if (!(a > 0)) e.amount = 'Enter the amount';
    else if (a > due + 0.004) e.amount = so ? `Only ${money(due)} can be taken as advance on this order` : `Only ${money(due)} is outstanding`;
    if (f.payment_mode !== 'CASH' && !f.reference_no?.trim()) e.reference_no = 'Enter the UTR / cheque / transaction number';
    if (inv && f.receipt_date < inv.invoice_date) e.date = 'Before the invoice date';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post('/sales/receipts', {
        customer_id: f.customer_id, invoice_id: isAdv || f.target === OPENING ? undefined : f.target,
        receipt_type: isAdv ? 'ADVANCE' : f.target === OPENING ? 'OPENING' : 'INVOICE', order_id: so ? so.id : undefined, receipt_date: f.receipt_date, amount: f.amount,
        payment_mode: f.payment_mode, received_in: f.received_in, reference_no: f.reference_no, remarks: f.remarks,
      });
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-plus" maxWidth={640}
      title="Record Receipt" subtitle={dues ? dues.customer_name : 'Money received from a customer'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!dues || (!isAdv && !(due > 0))} label="Save Receipt" />}>
      <View>
        {!customerId && <SelectField label="Customer *" value={f.customer_id} options={customerOpts} onChange={(c) => loadDues(c)} error={errors.customer} />}
        {!!dues && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 8 }}>
              <Figure label="Total to collect" value={money(dues.total_outstanding)} color={dues.total_outstanding > 0 ? COLORS.danger : COLORS.ok} />
              {Number(dues.advance_held) > 0 && <Figure label="Advance held" value={money(dues.advance_held)} color={COLORS.info} />}
              {f.target === OPENING && <Figure label="Opening balance due" value={money(dues.opening_outstanding)} color={COLORS.danger} />}
              {!!inv && <Figure label={`${inv.invoice_no} total`} value={money(inv.total_amount)} />}
              {!!inv && <Figure label="Received so far" value={money(inv.received)} color={COLORS.ok} />}
              {!!inv && <Figure label="Outstanding" value={money(inv.outstanding)} color={COLORS.danger} />}
            </View>
            {!targetOpts.length
              ? <InfoBox tone="ok" text="Nothing is outstanding for this customer." />
              : <SelectField label="Against *" value={f.target} options={targetOpts} onChange={set('target')} error={errors.target} />}
            {!!inv && inv.due_date && <InfoBox text={`Due date ${inv.due_date}`} tone={inv.due_date < todayStr() ? 'warn' : 'ok'} />}
          </>
        )}
        <FormRow>
          <FormField label="Amount (₹) *" numeric value={f.amount || ''} onChangeText={set('amount')} error={errors.amount}
            hint={isAdv ? (so ? `Up to ${money(due)} on this order` : 'Held for the customer, adjusted on the next invoice') : due > 0 ? `Up to ${money(due)}` : undefined} />
          <DateField label="Receipt date *" value={f.receipt_date} onChangeText={set('receipt_date')} error={errors.date} min={inv?.invoice_date} />
        </FormRow>
        <FormRow>
          <SelectField label="Payment mode *" value={f.payment_mode} options={PAYMENT_MODES} onChange={set('payment_mode')} />
          <FormField label="Received in (account)" value={f.received_in || ''} onChangeText={set('received_in')} hint="e.g. IOB current a/c" maxLength={100} />
        </FormRow>
        <FormField label={`Reference / UTR / cheque no${f.payment_mode !== 'CASH' ? ' *' : ''}`} value={f.reference_no || ''} onChangeText={set('reference_no')} error={errors.reference_no} maxLength={60} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}