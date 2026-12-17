import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Text, Button, ActivityIndicator, Switch } from 'react-native-paper';
import { useAuth } from '../AuthContext';
import LabRequirements, { LABELS } from './LabRequirements';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import SelectField from './SelectField';
import { splitSeconds, fmtDuration } from './DurationField';
import { COLORS } from '../theme';

const NEW_UNIT = ''; // a new material has NO unit. The unit is chosen when its first stock is received (Material Stock > Material Receipt)
const TYPE_OPTIONS = [{ value: 'RAW', label: 'Raw material' }, { value: 'COVER', label: 'Cover (packing cover)' }];
const EMPTY = { material_name: '', short_code: '', unit: NEW_UNIT, low: '', roast: '', filt: '', grind: '', blend: '' };
const RAW_FLAGS = ['PURCHASE_MOISTURE', 'POST_BATCH_MOISTURE', 'PRE_SENSORY'];
const NO_FLAGS = { PURCHASE_MOISTURE: false, POST_BATCH_MOISTURE: false, PRE_SENSORY: false };
const Label = ({ children, style }) => <Text style={[{ fontSize: 11, fontWeight: '900', letterSpacing: 1.4, color: COLORS.grey, marginBottom: 8 }, style]}>{children}</Text>;

// A process time typed in ONE field:  "01:30:00" = 1h 30m 0s,  "1:30" = 1h 30m,  "45" = 45 minutes.  -> { total (seconds), error }
const parseClock = (txt) => {
  const t = String(txt || '').trim();
  if (!t) return { total: 0 };
  const nums = t.split(':').map((p) => (p === '' ? 0 : Number(p)));
  if (nums.length > 3 || nums.some((n) => Number.isNaN(n))) return { total: 0, error: 'Type like 01:30:00 (hours:minutes:seconds)' };
  let h = 0; let m = 0; let s = 0;
  if (nums.length === 1) [m] = nums; else if (nums.length === 2) [h, m] = nums; else [h, m, s] = nums;
  if (nums.length >= 2 && m > 59) return { total: 0, error: 'Minutes cannot be more than 59' };
  if (nums.length === 3 && s > 59) return { total: 0, error: 'Seconds cannot be more than 59' };
  const total = h * 3600 + m * 60 + s;
  if (total > 86400) return { total: 0, error: 'Time cannot be more than 24 hours' };
  return { total };
};
const pad2 = (n) => String(n).padStart(2, '0');
const toClock = (sec) => { if (!(Number(sec) > 0)) return ''; const t = splitSeconds(sec); return `${pad2(t.h)}:${pad2(t.m)}:${pad2(t.s)}`; };

// the four configured process times (Material Master). They come automatically on the Filtering / Roasting / Grinding / Blending cards.
const TIMES = [
  { k: 'filt', col: 'filter_seconds', label: 'Filtering time (HH:MM:SS)', where: 'the Filtering card', eg: '00:15:00' },
  { k: 'roast', col: 'roast_seconds', label: 'Roasting time (HH:MM:SS)', where: 'the Roasting card', eg: '01:30:00' },
  { k: 'grind', col: 'grind_seconds', label: 'Grinding time (HH:MM:SS)', where: 'the Grinding card', eg: '00:20:00' },
  { k: 'blend', col: 'blending_seconds', label: 'Blending time (HH:MM:SS)', where: 'the Blending card', eg: '00:10:00' },
];

// Add (no id) or Edit (id) material, as a popup on the same page.
// New units are added from the Material Receipt popup (Material Stock), not here.
export default function MaterialFormModal({ visible, id, onDismiss, onSaved }) {
  const isEdit = !!id;
  const [loading, setLoading] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [stock, setStock] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
    const { can } = useAuth();
  const canLab = can('lab_config', 'edit');
  const [req, setReq] = useState(NO_FLAGS);
  const createdId = useRef(null);   // set once the material is created, so a retry never creates it twice
  const parsed = Object.fromEntries(TIMES.map((t) => [t.k, parseClock(f[t.k])]));

  useEffect(() => {
    if (!visible) return;
    setF(EMPTY); setStock(null); setErrors({}); setErr(''); setSaving(false); setLoading(true);setReq(NO_FLAGS); createdId.current = null;
    (async () => {
      try {
        if (isEdit) {
          const r = (await api.get(`/materials/${id}`)).data.data;
          setF({
            ...EMPTY, material_name: r.material_name,  material_type: r.material_type || 'RAW',short_code: r.sku || '', unit: r.unit || '',
            low: Number(r.minimum_stock) > 0 ? String(Number(r.minimum_stock)) : '',
            ...Object.fromEntries(TIMES.map((t) => [t.k, toClock(r[t.col])])),
          });
          setStock(r);
        }
      } catch (e) { setErr(errMsg(e)); }
      setLoading(false);
    })();
  }, [visible, id]); // eslint-disable-line

  const validate = () => {
    const e = {};
    if (!f.material_name.trim()) e.material_name = 'Material name is required';
    TIMES.forEach((t) => { if (parsed[t.k].error) e[t.k] = parsed[t.k].error; });
    setErrors(e);
    return Object.keys(e).length === 0;
  };

    const save = async () => {
    if (!validate()) return;
    setSaving(true); setErr('');
    try {
      const body = { material_name: f.material_name.trim(),material_type: f.material_type,  sku: f.short_code.trim().toUpperCase(), unit: f.unit, minimum_stock: f.low === '' ? 0 : f.low };
      TIMES.forEach((t) => { body[t.col] = parsed[t.k].total || ''; });
      if (isEdit) {
        await api.put(`/materials/${id}`, body);   // edit-mode lab toggles save by themselves (LabRequirements)
      } else {
        if (!createdId.current) createdId.current = (await api.post('/materials', body)).data.data.id;
        const on = Object.fromEntries(RAW_FLAGS.filter((k) => req[k]).map((k) => [k, true]));
        if (canLab && Object.keys(on).length) await api.put(`/lab-tests/requirements/RAW_MATERIAL/${createdId.current}`, { requirements: on });
      }
      setSaving(false);
      onSaved && onSaved(isEdit);
    } catch (e) {
      setErr(createdId.current ? `Material was saved, but the lab test settings were not: ${errMsg(e)}. Press Save again to retry.` : errMsg(e));
      setSaving(false);
    }
  };

  const unit = f.unit || stock?.unit || '';
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon={isEdit ? 'pencil' : 'package-variant'} maxWidth={640}
      title={isEdit ? 'Edit Material' : 'Add Material'} subtitle={isEdit ? stock?.material_code : 'Name and code. Unit is chosen when stock is added'}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Cancel</Button>
          <Button mode="contained" onPress={save} loading={saving} disabled={saving || loading} buttonColor={COLORS.green} style={{ borderRadius: 10 }} icon="check">
            {isEdit ? 'Update Material' : 'Save Material'}
          </Button>
        </View>
      )}>
      {loading ? <View style={{ padding: 60 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <View>
          <Label>BASIC DETAILS</Label>
          <FormField label="Material name *" value={f.material_name} onChangeText={set('material_name')} error={errors.material_name} />
           <SelectField label="Material type *" value={f.material_type} options={TYPE_OPTIONS} onChange={set('material_type')} />
          {f.material_type === 'COVER' && (
            <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 8 }}>
              Packing covers are stocked in KG and shown in Packing as "Select cover".
            </Text>
          )}

          <FormField label="Material code (e.g. AST, CUM)" value={f.short_code} onChangeText={(t) => set('short_code')(t.toUpperCase().replace(/[^A-Z0-9-]/g, ''))} maxLength={10} autoCapitalize="characters" />

          <Label style={{ marginTop: 10 }}>STOCK LEVEL</Label>
          <FormField label={`Low stock level${f.material_type === 'COVER' ? ' (pcs)' : unit ? ` (${unit})` : ''}`} value={f.low} onChangeText={set('low')} numeric maxLength={10}
 hint={f.material_type === 'COVER'
              ? 'e.g. 500. At or below this many pcs the cover shows as Low stock. Empty = low only at 0 pcs'
              : 'e.g. 5. At or below this stock the material shows as Low stock. Empty = the common rule (10 kg)'} />

          <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 6 }}>
            Purchase rate is not entered here. It is recorded on every stock inward (Material Stock &gt; Material Receipt) and every GRN, date-wise.
          </Text>

          <Label style={{ marginTop: 10 }}>PROCESS TIMES</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -6 }}>
            {TIMES.map((t) => (
              <View key={t.k} style={{ flexGrow: 1, flexBasis: 240, paddingHorizontal: 6 }}>
                <FormField label={t.label} value={f[t.k]} onChangeText={(x) => set(t.k)(x.replace(/[^0-9:]/g, ''))} maxLength={8}
                  keyboardType="numbers-and-punctuation" error={errors[t.k]}
                  hint={parsed[t.k].total > 0 ? `= ${fmtDuration(parsed[t.k].total)}. Comes automatically on ${t.where}` : `Optional, e.g. ${t.eg}`} />
              </View>
            ))}
          </View>
                      {canLab && (isEdit ? (
            <View style={{ marginTop: 14 }}><LabRequirements stage="RAW_MATERIAL" refId={id} /></View>
          ) : (
            <View>
              <Label style={{ marginTop: 10 }}>LAB TEST REQUIREMENTS</Label>
              {RAW_FLAGS.map((k) => (
                <View key={k} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 6 }}>
                  <View style={{ flex: 1, paddingRight: 10 }}>
                    <Text style={{ fontSize: 14.5, fontWeight: '600', color: COLORS.text }}>{LABELS[k][0]}</Text>
                    <Text style={{ fontSize: 12, color: COLORS.grey }}>{LABELS[k][1]}</Text>
                  </View>
                  <Switch value={req[k]} onValueChange={(on) => setReq((p) => ({ ...p, [k]: on }))} color={COLORS.primary} />
                </View>
              ))}
              <Text style={{ fontSize: 12, color: COLORS.grey }}>All off = this material never blocks Purchase, Batching or Filtering (e.g. Salt).</Text>
            </View>
          ))}
          {!!err && (
            <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 10, padding: 10, marginTop: 12 }}>
              <MCI name="alert-circle" size={16} color={COLORS.danger} />
              <Text style={{ color: COLORS.danger, marginLeft: 8, flex: 1, fontWeight: '600' }}>{err}</Text>
            </View>
          )}
        </View>
      )}
    </ModalShell>
  );
}
