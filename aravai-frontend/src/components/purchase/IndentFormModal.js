import React, { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import SelectField from '../SelectField';
import DateField from '../DateField';
import { ErrorBox, ModalFooter, Label, InfoBox, todayStr } from '../FormBits';
import { LineCard, AddLineButton, Segmented } from './FormParts';
import { INDENT_TYPES, usePurchaseLookups, qtyText } from '../../purchase';

const blank = () => ({ key: Math.random().toString(36).slice(2), id: null, material_id: null, material_description: '', unit: '', required_qty: '', required_delivery_date: '',
  specification: '', remarks: '', preferred_vendor_id: null, machine_id: null, machine_name: '', machine_model: '', machine_ref: '' });

// New / edit indent. Raw Material = items from Material Master (stock unit is used). Company Machine / Other = free item name.
// Edit is possible while the indent waits for approval, or after it was rejected (it is then sent for approval again).
export default function IndentFormModal({ visible, id, onDismiss, onSaved }) {
  const { data: lk, error: lkErr } = usePurchaseLookups(visible);
  const [f, setF] = useState({});
  const [lines, setLines] = useState([blank()]);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [nextNo, setNextNo] = useState('');
  const [reEdit, setReEdit] = useState(null); // { quotations } when an approved indent is edited after "re-edit allowed"
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  const setLine = (i, k) => (val) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: val } : l)));

  useEffect(() => {
    if (!visible) return;
    setErrors({}); setErr(''); setSaving(false); setReEdit(null); setNextNo('');
    if (!id) {
      setF({ indent_type: 'RAW_MATERIAL', indent_date: todayStr(), department: '', requester_name: '', purpose: '', remarks: '' });
      setLines([blank()]);
      api.get('/purchase/next-no/indent').then((r) => setNextNo(r.data.data.next_no)).catch(() => {});
      return;
    }
    setLoading(true);
    (async () => {
      try {
        const d = (await api.get(`/purchase/indents/${id}`)).data.data;
        setF({ indent_type: d.indent_type, indent_date: d.indent_date, department: d.department || '', requester_name: d.requester_name || '', purpose: d.purpose || '', remarks: d.remarks || '' });
        if (d.re_edit_status === 2 && !['PENDING', 'REJECTED'].includes(d.status)) setReEdit({ quotations: (d.quotations || []).filter((q) => ['SUBMITTED', 'APPROVED'].includes(q.status)).length });
        setLines(d.lines.map((l) => ({ ...blank(), id: l.id, material_id: l.material_id, material_description: l.material_description || '', unit: l.material_units || '',
          required_qty: String(l.required_qty), required_delivery_date: l.required_delivery_date || '', specification: l.specification || '', remarks: l.remarks || '',
          preferred_vendor_id: l.preferred_vendor_id, machine_id: l.machine_id, machine_name: l.machine_name || '', machine_model: l.machine_model || '', machine_ref: l.machine_ref || '' })));
      } catch (x) { setErr(errMsg(x)); }
      setLoading(false);
    })();
  }, [visible, id]);

  const type = f.indent_type;
  const raw = type === 'RAW_MATERIAL';
  const matById = useMemo(() => new Map((lk?.materials || []).map((m) => [m.id, m])), [lk]);
  const materialOpts = useMemo(() => (lk?.materials || []).map((m) => ({ value: m.id, label: `${m.material_name}${m.unit ? ` (${m.unit})` : ''}  ·  stock ${qtyText(m.current_stock, m.unit)}` })), [lk]);
  const unitOpts = useMemo(() => (lk?.units || []).map((u) => ({ value: u, label: u })), [lk]);
  const vendorOpts = useMemo(() => [{ value: null, label: '- No preference -' }, ...(lk?.vendors || []).map((v) => ({ value: v.id, label: `${v.vendor_name}${v.city ? ` · ${v.city}` : ''}` }))], [lk]);
  const machineOpts = useMemo(() => [{ value: null, label: '- New machine / not in list -' }, ...(lk?.machines || []).map((m) => ({ value: m.id, label: `${m.machine_name} (${m.machine_code})` }))], [lk]);

  const changeType = (t) => {
    if (t === type) return;
    setF((p) => ({ ...p, indent_type: t }));
    setLines([blank()]); setErrors({});
  };

  const save = async () => {
    const e = {};
    if (!f.department?.trim()) e.department = 'Department is required';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.indent_date || '')) e.indent_date = 'Select the date';
    lines.forEach((l, i) => {
      if (raw && !l.material_id) e[`m${i}`] = 'Select the material';
      if (raw && l.material_id && !matById.get(l.material_id)?.unit && !l.unit) e[`u${i}`] = 'Select the unit';
      if (!raw && !l.material_description.trim()) e[`n${i}`] = 'Item name is required';
      if (!(Number(l.required_qty) > 0)) e[`q${i}`] = 'Enter the quantity';
    });
    const ids = lines.map((l) => l.material_id).filter(Boolean);
    if (raw && new Set(ids).size !== ids.length) e.lines = 'The same material is added twice';
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    const body = {
      ...f, department: f.department.trim(),
      lines: lines.map((l) => ({
        id: l.id || undefined, // existing line: kept, so its quotations stay linked
        material_id: raw ? l.material_id : undefined, material_description: raw ? undefined : l.material_description.trim(),
        unit: l.unit || undefined, required_qty: l.required_qty, required_delivery_date: l.required_delivery_date || undefined,
        specification: l.specification, remarks: l.remarks, preferred_vendor_id: l.preferred_vendor_id || undefined,
        machine_id: type === 'MACHINE' ? l.machine_id || undefined : undefined,
        machine_name: type === 'MACHINE' ? l.machine_name : undefined, machine_model: type === 'MACHINE' ? l.machine_model : undefined, machine_ref: type === 'MACHINE' ? l.machine_ref : undefined,
      })),
    };
    try {
      const r = id ? await api.put(`/purchase/indents/${id}`, body) : await api.post('/purchase/indents', body);
      setSaving(false);
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="clipboard-text-outline" maxWidth={760}
      title={id ? 'Edit Indent' : 'New Indent'} subtitle={id ? 'Saving sends it for approval again' : 'Raise a purchase requirement'}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={loading || !lk} label={id ? 'Save & Send for Approval' : 'Save Indent'} />}>
      <View>
        <ErrorBox text={lkErr} />
        {!!reEdit && (
          <InfoBox text={`Re-edit of an approved indent: saving sends it back for approval${reEdit.quotations ? ` and cancels its ${reEdit.quotations} open quotation${reEdit.quotations > 1 ? 's' : ''}` : ''}. Items that have quotations cannot be removed.`} />
        )}
        {!id && !!nextNo && <InfoBox tone="ok" text={`Next indent number: ${nextNo} (approx. - the final number is given when you save)`} />}
        <Label>INDENT TYPE</Label>
        <Segmented options={INDENT_TYPES} value={type} onChange={changeType} />
        <FormRow>
          <DateField label="Indent date *" value={f.indent_date} onChangeText={set('indent_date')} error={errors.indent_date} />
          <FormField label="Department *" value={f.department || ''} onChangeText={set('department')} error={errors.department} maxLength={80} />
        </FormRow>
        <FormRow>
          <FormField label="Requested by (person)" value={f.requester_name || ''} onChangeText={set('requester_name')} maxLength={100} />
          <FormField label="Purpose" value={f.purpose || ''} onChangeText={set('purpose')} maxLength={255} />
        </FormRow>

        <Label style={{ marginTop: 6 }}>ITEMS REQUIRED</Label>
        {raw && <InfoBox tone="ok" text="Raw material items come from Material Master. The quantity is in the material's stock unit." />}
        {lines.map((l, i) => {
          const m = raw && l.material_id ? matById.get(l.material_id) : null;
          const unit = m?.unit || l.unit;
          return (
            <LineCard key={l.key} index={i} title={raw ? (m ? m.material_name : 'Select material') : (l.material_description || (type === 'MACHINE' ? 'Machine / part' : 'Item'))}
              subtitle={m ? `Stock now ${qtyText(m.current_stock, m.unit)}${m.category_name ? ` · ${m.category_name}` : ''}` : null}
              onRemove={lines.length > 1 ? () => setLines((ls) => ls.filter((_, j) => j !== i)) : null}>
              {raw ? (
                <FormRow>
                  <SelectField label="Material *" value={l.material_id} options={materialOpts} onChange={setLine(i, 'material_id')} error={errors[`m${i}`]} />
                  {m && !m.unit
                    ? <SelectField label="Unit *" value={l.unit} options={unitOpts} onChange={setLine(i, 'unit')} error={errors[`u${i}`]} />
                    : <FormField label="Unit" value={unit || ''} editable={false} hint={m ? 'Stock unit of the material' : ''} onChangeText={() => {}} />}
                </FormRow>
              ) : (
                <FormRow>
                  <FormField label={type === 'MACHINE' ? 'Machine / part name *' : 'Item name *'} value={l.material_description} onChangeText={setLine(i, 'material_description')} error={errors[`n${i}`]} maxLength={255} />
                  <FormField label="Unit" value={l.unit} onChangeText={setLine(i, 'unit')} hint="NOS if empty" maxLength={20} />
                </FormRow>
              )}
              {type === 'MACHINE' && (
                <>
                  <FormRow>
                    <SelectField label="For existing machine" value={l.machine_id} options={machineOpts} onChange={setLine(i, 'machine_id')} />
                    <FormField label="Machine name" value={l.machine_name} onChangeText={setLine(i, 'machine_name')} maxLength={150} />
                  </FormRow>
                  <FormRow>
                    <FormField label="Model" value={l.machine_model} onChangeText={setLine(i, 'machine_model')} maxLength={100} />
                    <FormField label="Machine ID / serial no" value={l.machine_ref} onChangeText={setLine(i, 'machine_ref')} maxLength={100} />
                  </FormRow>
                </>
              )}
              <FormRow>
                <FormField label={`Required quantity${unit ? ` (${unit})` : ''} *`} numeric value={l.required_qty} onChangeText={setLine(i, 'required_qty')} error={errors[`q${i}`]} />
                <DateField label="Required by" value={l.required_delivery_date} onChangeText={setLine(i, 'required_delivery_date')} min={f.indent_date} />
              </FormRow>
              <FormRow>
                <FormField label="Description / specification" value={l.specification} onChangeText={setLine(i, 'specification')} maxLength={255} />
                <SelectField label="Preferred vendor" value={l.preferred_vendor_id} options={vendorOpts} onChange={setLine(i, 'preferred_vendor_id')} />
              </FormRow>
              <FormField label="Remarks" value={l.remarks} onChangeText={setLine(i, 'remarks')} maxLength={255} />
            </LineCard>
          );
        })}
        <ErrorBox text={errors.lines} />
        <AddLineButton onPress={() => setLines((ls) => [...ls, blank()])} />
        <FormField label="Indent remarks" value={f.remarks || ''} onChangeText={set('remarks')} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
