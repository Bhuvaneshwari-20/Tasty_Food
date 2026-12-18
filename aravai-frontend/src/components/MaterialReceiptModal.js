import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import FormRow from './FormRow';
import DateField from './DateField';
import SelectField from './SelectField';
import AddUnitBox from './AddUnitBox';
import useOptions from '../hooks/useOptions';
import { useAuth } from '../AuthContext';
import { ErrorBox, InfoBox, Label, ModalFooter, todayStr } from './FormBits';
import { ActivityIndicator } from 'react-native-paper';
import { txnRate } from '../purchase';
import { COLORS, money } from '../theme';

// Step A1: Store Incharge enters a material receipt = Stock Inward: material, purchase date, vendor, quantity, purchase rate per unit, reference no, remarks.
// Every receipt is its own dated purchase record (rate included); earlier receipts are never overwritten. The backend keeps the costing.
// editReceipt + materialId = the pencil on a stock card: the latest receipt of that material is fetched and filled in, and saving updates it.
// A new material has no unit: it is picked here (Unit field) with the material's first stock. New units can be added in the UNITS section.
export default function MaterialReceiptModal({ visible, materialId, editReceipt, onDismiss, onSaved }) {
  const { can } = useAuth();
  const materials = useOptions('/materials', { active: 'true' }, (m) => ({ value: m.id, label: m.unit ? `${m.material_name} (${m.unit})` : m.material_name, unit: m.unit || '' }), visible);
  const unitOpts = useOptions('/materials/units', {}, (u) => ({ value: u.unit_name, label: u.unit_name }), visible);
  const [newUnits, setNewUnits] = useState([]); // units added in this popup
  const unitChoices = [...unitOpts, ...newUnits.filter((u) => !unitOpts.some((o) => o.value === u)).map((u) => ({ value: u, label: u }))];
  const vendors = useOptions('/vendors', { status: 'ACTIVE' }, (x) => ({ value: x.id, label: x.vendor_name }), visible);
  const [f, setF] = useState({});
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const [unitMsg, setUnitMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [receiptId, setReceiptId] = useState(null); // set = editing that receipt
  const [noReceipt, setNoReceipt] = useState(false);
  const lock = useRef(false); // blocks a double tap from posting the same inward twice
  const unit = materials.find((o) => o.value === f.material_id)?.unit;
  const needsUnit = !!f.material_id && !unit; // material has no unit yet -> the unit is chosen here, with its first stock
  // A material stocked in GRAM is bought per kg: the rate is typed per KG and the server keeps it per gram (rate_unit: 'KG')
  const stockUnit = String(unit || f.unit || '').toUpperCase();
  const ratePerKg = stockUnit === 'GRAM';
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!visible) return;
    setF({ material_id: materialId || null, vendor_id: null, reference_no: '', quantity: '', purchase_rate: '', txn_date: todayStr(), remarks: '', unit: '' });
    setErrors({}); setErr(''); setSaving(false); lock.current = false; setUnitMsg(''); setReceiptId(null); setNoReceipt(false);
    if (!editReceipt || !materialId) { setLoading(false); return undefined; }
    // pencil: fetch what is already saved in this material's Material Receipt
    let live = true;
    setLoading(true);
    (async () => {
      try {
        const r = (await api.get(`/stock/receipts/latest/${materialId}`)).data.data;
        if (!live) return;
        if (!r) setNoReceipt(true);
        else {
          setReceiptId(r.id);
          setF({ material_id: r.material_id, vendor_id: r.vendor_id, reference_no: r.reference_no || '', quantity: String(r.quantity ?? ''), purchase_rate: txnRate(r) ? String(String(r.unit).toUpperCase() === 'GRAM' ? Math.round(txnRate(r) * 1000 * 10000) / 10000 : txnRate(r)) : '', txn_date: r.txn_date || todayStr(), remarks: r.remarks || '' });
        }
      } catch (x) { if (live) setErr(errMsg(x)); }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [visible, materialId, editReceipt]); // eslint-disable-line

  const qtyN = Number(f.quantity) || 0;
  const rateN = Number(f.purchase_rate) || 0;
  const totalValue = Math.round(((ratePerKg ? qtyN / 1000 : qtyN) * rateN) * 100) / 100; // preview only: Quantity x Purchase rate

  const save = async () => {
    if (lock.current) return;
    const e = {};
    if (!f.vendor_id) e.vendor_id = 'Select the vendor';
    if (!f.reference_no.trim()) e.reference_no = 'Invoice / challan number is required';
    if (!f.material_id) e.material_id = 'Select the material';
    if (needsUnit && !f.unit) e.unit = 'Select the unit';
    const qn = Number(f.quantity);
    // editing an existing receipt may set it to 0; a NEW receipt needs more than 0
    if (f.quantity === '' || f.quantity == null || !Number.isFinite(qn) || qn < 0 || (!receiptId && qn === 0)) e.quantity = 'Enter the received quantity';
    // quantity and purchase rate must both be above zero (an edited receipt may still be set to 0 quantity, as before)
    if (qn > 0 && !(rateN > 0)) e.purchase_rate = 'Enter the purchase rate (more than 0)';
    if (!receiptId && !(rateN > 0)) e.purchase_rate = 'Enter the purchase rate (more than 0)';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.txn_date)) e.txn_date = 'Select the purchase date';
    setErrors(e);
    if (Object.keys(e).length) return;
    lock.current = true; setSaving(true); setErr('');
    try {
      const body = { ...f, unit: needsUnit ? f.unit : undefined, quantity: Number(f.quantity), purchase_rate: rateN, unit_cost: rateN, rate_unit: ratePerKg ? 'KG' : undefined, reference_no: f.reference_no.trim(), remarks: (f.remarks || '').trim() };
      const r = receiptId ? await api.put(`/stock/receipts/${receiptId}`, body) : await api.post('/stock/receipts', body);
      setSaving(false); lock.current = false;
      onSaved && onSaved({ ...r.data.data, edited: !!receiptId });
    } catch (x) { setErr(errMsg(x)); setSaving(false); lock.current = false; }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="truck-delivery" title={receiptId ? 'Edit Stock Inward' : 'Stock Inward (Material Receipt)'}
      subtitle={receiptId ? 'Latest receipt of this material' : 'Stock is added to the raw material card'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={loading} label={receiptId ? 'Update Receipt' : 'Save Receipt'} />}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View> : (
      <View>
        {noReceipt && <InfoBox text="No receipt entered for this material yet. Saving will add its first receipt." />}
        <SelectField label="Material *" value={f.material_id} options={materials} onChange={set('material_id')} error={errors.material_id} disabled={!!materialId} />
        {needsUnit && (
          <View>
            <InfoBox text="This material has no unit yet. Choose its unit now - it is fixed after the first stock is added." />
            <SelectField label="Unit *" value={f.unit || null} options={unitChoices} onChange={set('unit')} error={errors.unit} />
          </View>
        )}
        <FormRow>
          <DateField label="Purchase date *" value={f.txn_date || ''} onChangeText={set('txn_date')} error={errors.txn_date} />
          <SelectField label="Vendor name *" value={f.vendor_id} options={vendors} onChange={set('vendor_id')} error={errors.vendor_id} />
        </FormRow>
        <FormRow>
          <FormField label={`Quantity${(unit || f.unit) ? ` (${unit || f.unit})` : ''} *`} numeric value={f.quantity || ''} onChangeText={set('quantity')} error={errors.quantity} />
          <FormField label={`Purchase rate per ${ratePerKg ? 'KG' : ((unit || f.unit) || 'unit')} (₹) *`} numeric value={f.purchase_rate || ''} onChangeText={set('purchase_rate')} error={errors.purchase_rate} />
        </FormRow>
        <InfoBox tone="ok" text={qtyN > 0 && rateN > 0 ? `Total purchase value: ${money(totalValue)}  (${ratePerKg ? `${qtyN} g = ${qtyN / 1000} kg` : qtyN} × ${money(rateN)}${ratePerKg ? ' per kg' : ''})` : ''} />
        <FormField label="Reference no (invoice / challan) *" value={f.reference_no || ''} onChangeText={set('reference_no')} error={errors.reference_no} maxLength={50} />
        <FormField label="Remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />

        {(can('stock', 'create') || can('material', 'create')) && (
          <View>
            <Label style={{ marginTop: 6 }}>UNITS</Label>
            <AddUnitBox onAdded={(u) => { setNewUnits((l) => [...l, u]); if (needsUnit) set('unit')(u); setUnitMsg(needsUnit ? `Unit ${u} added and selected.` : `Unit ${u} added. You can choose it when a material gets its first stock.`); }} />
            <InfoBox tone="ok" text={unitMsg} />
          </View>
        )}
        <ErrorBox text={err} />
      </View>
      )}
    </ModalShell>
  );
}