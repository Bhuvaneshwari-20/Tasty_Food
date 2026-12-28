import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import Badge from '../Badge';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { Segmented, Figure } from './FormParts';
import { usePurchaseLookups, PAYMENT_TYPES, VENDOR_PAY_MODES, statusOf, num } from '../../purchase';
import { COLORS, money } from '../../theme';


// Order payment to a vendor against a PO: advance / partial / final. Never more than the outstanding amount.
export default function PaymentFormModal({ visible, poId, onDismiss, onSaved }) {
  const { data: lk } = usePurchaseLookups(visible);
  const [f, setF] = useState({});
  const [vendorPos, setVendorPos] = useState([]);
  const [po, setPo] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  const loadPo = async (id) => {
    setPo(null);
    if (!id) return;
    try {
      const p = (await api.get(`/purchase/orders/${id}`)).data.data;
      setPo(p);
      setF((x) => ({ ...x, po_id: id, vendor_id: p.vendor_id, payment_type: p.grn_count ? 'PARTIAL' : 'ADVANCE' }));
    } catch (x) { setErr(errMsg(x)); }
  };
  const loadVendor = async (vid) => {
    setVendorPos([]); setPo(null); setF((x) => ({ ...x, vendor_id: vid, po_id: null }));
    if (!vid) return;
    try { setVendorPos((await api.get(`/purchase/payments/vendor/${vid}`)).data.data.orders.filter((p) => p.to_pay > 0)); } catch (x) { setErr(errMsg(x)); }
  };

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setPo(null); setVendorPos([]);
    setF({ vendor_id: null, po_id: poId || null, payment_date: todayStr(), payment_type: 'PARTIAL', amount: '', payment_mode: 'BANK_TRANSFER', paid_from: '', reference_no: '', remarks: '' });
    if (poId) loadPo(poId);
  }, [visible, poId]); // eslint-disable-line react-hooks/exhaustive-deps

  const vendorOpts = useMemo(() => (lk?.vendors || []).map((v) => ({ value: v.id, label: v.vendor_name })), [lk]);
  const poOpts = vendorPos.map((p) => ({ value: p.id, label: `${p.po_number} · to pay ${money(p.to_pay)}` }));
  const typeOpts = PAYMENT_TYPES.map((t) => ({ ...t, disabled: t.value === 'ADVANCE' && po?.grn_count > 0 }));
  const pickType = (t) => {
    if (t === 'ADVANCE' && po?.grn_count > 0) return;
    setF((x) => ({ ...x, payment_type: t, amount: t === 'FINAL' && po ? String(po.to_pay) : x.amount }));
  };

  const save = async () => {
    const e = {};
    if (!f.po_id) e.po = 'Select the purchase order';
    const a = num(f.amount);
    if (!(a > 0)) e.amount = 'Enter the amount';
    else if (po && a > po.to_pay + 0.004) e.amount = `Only ${money(po.to_pay)} is left to pay`;
    else if (po && f.payment_type === 'FINAL' && Math.abs(a - po.to_pay) > 0.004) e.amount = `Final payment must be ${money(po.to_pay)}`;
    if (f.payment_mode !== 'CASH' && !f.reference_no?.trim()) e.reference_no = 'Enter the transaction / cheque number';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post('/purchase/payments', f);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  const ps = po ? statusOf('payment', po.payment_status) : null;
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="cash-plus" maxWidth={640}
      title="Record Vendor Payment" subtitle={po ? `${po.po_number} · ${po.vendor_name}` : 'Payment against a purchase order'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!po || po.to_pay <= 0} label="Send for Approval" />}>
      <View>
        {!poId && (
          <FormRow>
            <SelectField label="Vendor *" value={f.vendor_id} options={vendorOpts} onChange={loadVendor} />
            <SelectField label="Purchase order *" value={f.po_id} options={poOpts} onChange={loadPo} error={errors.po} disabled={!f.vendor_id} />
          </FormRow>
        )}
        {!poId && !!f.vendor_id && !vendorPos.length && <InfoBox text="This vendor has no approved PO with an amount outstanding." />}
        {!!po && (
          <>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 8 }}>
              <Figure label="PO amount" value={money(po.total_amount)} />
              <Figure label="Goods received" value={money(po.grn_value)} />
              <Figure label="Paid so far" value={money(po.paid_amount)} color={COLORS.ok} />
              {po.pending_payment > 0 && <Figure label="Waiting approval" value={money(po.pending_payment)} color={COLORS.warn} />}
              <Figure label="Outstanding" value={money(po.outstanding)} color={po.outstanding > 0 ? COLORS.danger : COLORS.ok} />
            </View>
            <View style={{ flexDirection: 'row', marginBottom: 12 }}><Badge tone={ps.tone} text={ps.label} /></View>
            {po.outstanding <= 0 && <InfoBox tone="ok" text="This PO is fully paid." />}
            {po.outstanding > 0 && po.to_pay <= 0 && <InfoBox text="The whole amount is already entered and waiting for approval." />}
            {po.advance_amount > 0 && po.paid_amount <= 0 && <InfoBox text={`Advance agreed on the PO: ${money(po.advance_amount)}`} />}
          </>
        )}
        <InfoBox tone="ok" text="After saving, the payment needs Approval 1, 2 and 3. It counts as paid after the third approval." />
        <Label>PAYMENT TYPE</Label>
        <Segmented options={typeOpts} value={f.payment_type} onChange={pickType} />
        <FormRow>
          <FormField label="Amount (₹) *" numeric value={f.amount || ''} onChangeText={set('amount')} error={errors.amount} />
          <DateField label="Payment date *" value={f.payment_date} onChangeText={set('payment_date')} min={po?.po_date} />
        </FormRow>
        <FormRow>
         <SelectField label="Payment mode *" value={f.payment_mode} options={VENDOR_PAY_MODES} onChange={set('payment_mode')} />
          <FormField label="Paid from (account)" value={f.paid_from || ''} onChangeText={set('paid_from')} hint="e.g. IOB current a/c" maxLength={100} />
        </FormRow>
        <FormField label={`Reference / UTR / cheque no${f.payment_mode !== 'CASH' ? ' *' : ''}`} value={f.reference_no || ''} onChangeText={set('reference_no')} error={errors.reference_no} maxLength={60} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
