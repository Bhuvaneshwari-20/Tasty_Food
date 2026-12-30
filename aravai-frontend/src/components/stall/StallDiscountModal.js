import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { TotalsBox } from '../purchase/FormParts';
import { num } from '../../productionUtils';
import { n } from '../../stall';
import { fmt, money } from '../../theme';

const r2 = (x) => Math.round(Number(x || 0) * 100) / 100;

// Discount (rupees) of one saved sales entry. row = a row of the sales history. The balance of the stall goes down by the discount.
export default function StallDiscountModal({ stall, row, onDismiss, onSaved }) {
  const gross = r2(n(row?.quantity) * n(row?.selling_price));
  const old = n(row?.discount);
  const left = Math.max(0, r2(n(stall?.sales_amount) - n(stall?.paid_amount) - n(stall?.pending_payment)));   // money not yet entered
  const max = Math.min(gross, r2(old + left));
  const [val, setVal] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { if (row) { setVal(old ? String(old) : ''); setErr(''); setSaving(false); } }, [row]); // eslint-disable-line react-hooks/exhaustive-deps

  const disc = num(val);
  const save = async () => {
    if (!(disc >= 0) || disc > max + 0.004) { setErr(`Discount can be at most ${money(max)}`); return; }
    if (disc === old) { onDismiss(); return; }
    setSaving(true); setErr('');
    try {
      const r = (await api.put(`/stalls/${stall.id}/sales/${row.id}/discount`, { discount_amount: disc })).data.data;
      setSaving(false);
      onSaved(`Discount ${money(disc)} saved${r.status === 'CLOSED' ? ' · balance is 0, stall closed' : ''}`);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={!!row} onDismiss={onDismiss} busy={saving} icon="sale" maxWidth={520}
      title="Discount" subtitle={row ? `${row.product_name}${row.packing_size_label ? ` · ${row.packing_size_label}` : ''} · ${fmt(row.quantity)} packets` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save Discount" />}>
      <View>
        <FormField label="Discount amount (₹)" numeric value={val} onChangeText={(v) => { setVal(v); setErr(''); }} hint={`Up to ${money(max)}`} />
        <TotalsBox rows={[{ label: 'Quantity × price', value: gross }, { label: 'Discount', value: disc },
          { label: 'Sales amount', value: Math.max(0, r2(gross - disc)) },
          { label: 'Balance to enter after this', value: Math.max(0, r2(left + old - disc)), grand: true }]} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
