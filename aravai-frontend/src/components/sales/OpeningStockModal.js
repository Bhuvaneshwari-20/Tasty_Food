import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, InfoBox, todayStr } from '../FormBits';
import { useSalesLookups, packLabel } from '../../sales';
import { money } from '../../theme';

// Packets already in the godown before this system was used (not made through a batch here). They are sold first.
export default function OpeningStockModal({ visible, packingRateId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ packing_rate_id: packingRateId || null, quantity: '', unit_cost: '', txn_date: todayStr(), remarks: '' });
  }, [visible, packingRateId]);

  const packOpts = useMemo(() => (lk?.packs || []).map((p) => ({ value: p.packing_rate_id, label: `${packLabel(p)} · MRP ${money(p.mrp)}` })), [lk]);
  const qty = Number(f.quantity || 0);
  const cost = Number(f.unit_cost || 0);

  const save = async () => {
    const e = {};
    if (!f.packing_rate_id) e.pack = 'Select the product / pack size';
    if (!/^\d+$/.test(String(f.quantity || '')) || qty < 1) e.quantity = 'Whole number of packets';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      const r = await api.post('/sales/finished-goods/opening', { packing_rate_id: f.packing_rate_id, quantity: qty, unit_cost: f.unit_cost || 0, txn_date: f.txn_date, remarks: f.remarks });
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="warehouse" maxWidth={560}
      title="Opening Stock" subtitle="Packets already in stock (not made through a batch here)"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Add to Stock" />}>
      <View>
        <SelectField label="Product / pack size *" value={f.packing_rate_id} options={packOpts} onChange={set('packing_rate_id')} error={errors.pack} disabled={!!packingRateId} />
        <FormRow>
          <FormField label="Packets *" digits value={f.quantity || ''} onChangeText={set('quantity')} error={errors.quantity} maxLength={9} />
          <FormField label="Cost per packet (₹)" numeric value={f.unit_cost || ''} onChangeText={set('unit_cost')} hint="Used for the profit report" />
        </FormRow>
        <DateField label="Date *" value={f.txn_date} onChangeText={set('txn_date')} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} hint="e.g. Godown stock on 1 Dec" />
        {qty > 0 && <InfoBox tone="ok" text={`Stock value ${money(qty * cost)}. These packets are sold before the batch packets (oldest first).`} />}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
