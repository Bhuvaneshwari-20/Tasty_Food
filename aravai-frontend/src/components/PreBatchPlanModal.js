// New pre-batch plan: product -> recipe materials -> kg for each. Saving allocates stock lots (FIFO) and creates the lab test requests.
import React, { useEffect, useRef, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import SelectField from './SelectField';
import FormField from './FormField';
import { ErrorBox, InfoBox, ModalFooter } from './FormBits';
import useOptions from '../hooks/useOptions';
import { COLORS, fmt } from '../theme';

const r3 = (n) => Math.round(n * 1000) / 1000;
const stockKg = (i) => Number(i.current_stock || 0) / (String(i.unit || '').toUpperCase() === 'GRAM' ? 1000 : 1);
const numeric = (t) => { let x = String(t).replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i === -1 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };
const fetchRecipe = async (productId) => {
  const l = (await api.get('/recipes', { params: { product_id: productId, active: 'true', limit: 1 } })).data.data.items;
  if (!l.length) return null;
  return (await api.get(`/recipes/${l[0].id}`)).data.data;
};

// productId (optional) fixes the product, required (optional) = { material_id: kg } prefilled from a production request
export default function PreBatchPlanModal({ visible, onDismiss, onSaved, productId: fixedProduct, required }) {
  const products = useOptions('/products', { active: 'true' }, (p) => ({ value: p.id, label: p.product_name }), visible);
  const [productId, setProductId] = useState(null);
  const [recipe, setRecipe] = useState(null);
  const [rows, setRows] = useState({});   // material_id -> { on, kg }
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (visible) { setProductId(fixedProduct || null); setRecipe(null); setRows({}); setNotes(''); setErrors({}); setErr(''); setSaving(false); savingRef.current = false; }
  }, [visible]); // eslint-disable-line

  useEffect(() => {
    setRecipe(null); setRows({}); setErrors({}); setLoading(false);
    if (!visible || !productId) return undefined;
    let live = true;
    (async () => {
      setLoading(true); setErr('');
      try {
        const r = await fetchRecipe(productId);
        if (!live) return;
        if (!r) { setErr('This product has no active recipe. Create the recipe first.'); } else {
          setRecipe(r);
         setRows(Object.fromEntries(r.ingredients.map((i) => [
  i.material_id,
  {
    on: true,
    kg: required && required[i.material_id] != null
      ? String(r3(Number(required[i.material_id])))
      : '',
    sample: '',
    unit: 'GRAM'
  }
])));
        }
      } catch (e) { if (live) setErr(errMsg(e)); }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [productId, visible]); // eslint-disable-line

  const setRow = (id, patch) => setRows((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  const chosen = recipe ? recipe.ingredients.filter((i) => rows[i.material_id] && rows[i.material_id].on) : [];
  const total = r3(chosen.reduce((a, i) => a + (Number(rows[i.material_id].kg) || 0), 0));

  const save = async () => {
    if (savingRef.current) return;
    const e = {};
    if (!productId) e.product = 'Select the product';
    if (!chosen.length) e.total = 'Select at least one raw material';
    chosen.forEach((i) => {
      const kg = Number(rows[i.material_id].kg);
      if (!(kg > 0)) e[`m${i.material_id}`] = 'Enter the kg needed';
      else if (kg > stockKg(i) + 0.0005) e[`m${i.material_id}`] = `Only ${fmt(stockKg(i))} kg in stock`;
    const sq = Number(rows[i.material_id].sample);
      if (sq > 0 && (rows[i.material_id].unit === 'GRAM' ? sq / 1000 : sq) > kg) e[`m${i.material_id}`] = 'Sample is more than the planned quantity';
    });
    setErrors(e);
    if (Object.keys(e).length || !recipe) return;
    savingRef.current = true; setSaving(true); setErr('');
    try {
      const r = await api.post('/prebatch', { product_id: productId, recipe_id: recipe.id, notes: notes.trim() || undefined,
    items: chosen.map((i) => ({ material_id: i.material_id, required_kg: Number(rows[i.material_id].kg) })) });
      setSaving(false); savingRef.current = false;
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); savingRef.current = false; }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="flask-outline" maxWidth={760} title="New Pre-Batch Plan"
      subtitle="Raw materials are lab-tested before Batching starts"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!recipe || !chosen.length} label="Create plan & request tests" />}>
      <View>
        <SelectField label="Product *" value={productId} options={products} onChange={setProductId} error={errors.product} disabled={!!fixedProduct} />
        {loading && <View style={{ alignItems: 'center', margin: 16 }}><ActivityIndicator color={COLORS.primary} /><Text style={s.sub}>Loading recipe…</Text></View>}
        {!!recipe && (
          <View>
            <InfoBox text="Stock lots are reserved first-in-first-out for these quantities and a lab test is requested for every lot that is not already approved. Weigh exactly these quantities when you start Batching." />
            {recipe.ingredients.map((i) => {
              const r = rows[i.material_id] || {};
              return (
                <View key={i.material_id} style={[s.row, !r.on && { opacity: 0.55 }]}>
                  <Pressable onPress={() => setRow(i.material_id, { on: !r.on })} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!r.on }}>
                    <MCI name={r.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={r.on ? COLORS.primary : COLORS.grey} />
                  </Pressable>
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={s.name} numberOfLines={1}>{i.material_name}</Text>
                    <Text style={s.sub}>{`${i.material_code} · Stock ${fmt(stockKg(i))} kg`}</Text>
                    {!!errors[`m${i.material_id}`] && <Text style={s.err}>{errors[`m${i.material_id}`]}</Text>}
                    {!!r.on && (
  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
    <TextInput value={r.sample || ''} onChangeText={(x) => setRow(i.material_id, { sample: numeric(x) })} placeholder="Lab sample" placeholderTextColor="#B8A99C"
      keyboardType="decimal-pad" textAlign="center" style={[s.input, { width: 90, height: 36 }]} />
    <Pressable onPress={() => setRow(i.material_id, { unit: r.unit === 'KG' ? 'GRAM' : 'KG' })} hitSlop={6} style={{ marginLeft: 8, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: COLORS.primarySoft }}>
      <Text style={{ fontWeight: '800', color: COLORS.primary }}>{r.unit === 'KG' ? 'kg' : 'g'}</Text>
    </Pressable>
    <Text style={[s.sub, { marginLeft: 8 }]}>sample (not batch qty)</Text>
  </View>
)}
                  </View>
                  <TextInput value={r.kg || ''} editable={!!r.on} onChangeText={(x) => setRow(i.material_id, { kg: numeric(x) })} placeholder="kg" placeholderTextColor="#B8A99C"
                    keyboardType="decimal-pad" textAlign="center"
                    style={[s.input, !!errors[`m${i.material_id}`] && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />
                  <Text style={s.kg}>kg</Text>
                </View>
              );
            })}
            <View style={s.total}><Text style={s.totalT}>Total to test</Text><Text style={s.totalT}>{fmt(total)} kg</Text></View>
            <FormField label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={255} />
          </View>
        )}
        <ErrorBox text={errors.total || err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  err: { fontSize: 11.5, fontWeight: '700', color: COLORS.danger, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.border, paddingVertical: 10 },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  input: { width: 96, height: 44, borderWidth: 1, borderColor: '#E3D3C8', borderRadius: 8, backgroundColor: '#fff', fontSize: 15, fontWeight: '700', color: COLORS.text, outlineStyle: 'none' },
  kg: { width: 26, marginLeft: 6, fontWeight: '700', color: COLORS.grey },
  total: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: COLORS.okBg, borderRadius: 10, padding: 12, marginTop: 10, marginBottom: 10 },
  totalT: { fontWeight: '900', color: COLORS.ok },
});