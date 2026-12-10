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
import { money, fmt } from '../../theme';

// Packets already in the godown before this system was used (not made through a batch here). They are sold first.
export default function OpeningStockModal({ visible, packingRateId, onDismiss, onSaved }) {
  const { data: lk } = useSalesLookups(visible);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [stock, setStock] = useState(null);          // current finished goods stock per pack size
  const [costTouched, setCostTouched] = useState(false);
  const [qtyTouched, setQtyTouched] = useState(false);
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false);
    setF({ packing_rate_id: packingRateId || null, quantity: '', unit_cost: '', txn_date: todayStr(), remarks: '' });
    setCostTouched(false); setQtyTouched(false); setStock(null);
    api.get('/sales/finished-goods').then((r) => setStock(r.data.data.items || [])).catch(() => setStock([]));
  }, [visible, packingRateId]);

  // the chosen pack size: packets in stock now, and its average cost per packet
  const cur = useMemo(() => (stock || []).find((x) => x.packing_rate_id === f.packing_rate_id) || null, [stock, f.packing_rate_id]);
  const avgCost = cur && Number(cur.available) > 0 ? Math.round((Number(cur.stock_value) / Number(cur.available)) * 10000) / 10000 : 0;
  const inStock = cur ? Number(cur.available) || 0 : 0;
  useEffect(() => {   // the packets box starts with the packets in stock now (can be changed)
    if (!qtyTouched) setF((p) => ({ ...p, quantity: inStock > 0 ? String(Math.round(inStock)) : '' }));
  }, [inStock, f.packing_rate_id, qtyTouched]);
  useEffect(() => {
    if (!costTouched) setF((p) => ({ ...p, unit_cost: avgCost > 0 ? String(avgCost) : '' }));
  }, [avgCost, f.packing_rate_id, costTouched]);

  const packOpts = useMemo(() => (lk?.packs || []).map((p) => ({ value: p.packing_rate_id, label: packLabel(p) })), [lk]);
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
      title="Opening Stock" subtitle="Only for packets made before this system. Packed stock comes from Packing by itself."
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Add to Stock" />}>
      <View>
        <SelectField label="Product / pack size *" value={f.packing_rate_id} options={packOpts} onChange={(val) => { setCostTouched(false); setQtyTouched(false); set('packing_rate_id')(val); }} error={errors.pack} disabled={!!packingRateId} />
        {!!f.packing_rate_id && <InfoBox tone="ok" text={!stock ? 'Checking stock…' : `Packets in stock now: ${fmt(cur ? cur.available : 0)}`} />}
        <FormRow>
          <FormField label="Packets *" digits value={f.quantity || ''} onChangeText={(val) => { setQtyTouched(true); set('quantity')(val); }} error={errors.quantity} maxLength={9} />
          <FormField label="Cost per packet (₹)" numeric value={f.unit_cost || ''} onChangeText={(val) => { setCostTouched(true); set('unit_cost')(val); }} hint="Filled from stock cost · used for the profit report" />
        </FormRow>
        <DateField label="Date *" value={f.txn_date} onChangeText={set('txn_date')} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} hint="e.g. Godown stock on 1 Dec" />
        {qty > 0 && <InfoBox tone="ok" text={`Stock value ${money(qty * cost)}. These packets are sold before the batch packets (oldest first).`} />}
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
