// New pre sensory process plan: product -> recipe materials -> SAMPLE quantity for each (no batch quantity; that is entered later in Batching). Saving allocates stock lots (FIFO) and creates the lab test requests.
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
  const [reqIds, setReqIds] = useState(null);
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
    setRecipe(null); setRows({}); setReqIds(null); setErrors({}); setLoading(false);
    if (!visible || !productId) return undefined;
    let live = true;
    (async () => {
      setLoading(true); setErr('');
      try {
        const r = await fetchRecipe(productId);
        if (!live) return;
        if (!r) { setErr('This product has no active recipe. Create the recipe first.'); } else {
          setRecipe(r);

          const rq = (await api.get('/prebatch/required-materials', {
            params: { recipe_id: r.id }
          })).data.data.material_ids;

          if (!live) return;
          setReqIds(rq);

          setRows(Object.fromEntries(r.ingredients.map((i) => [
            i.material_id,
            {
              on: rq.includes(i.material_id),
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

  const save = async () => {
    if (savingRef.current) return;
    const e = {};
    if (!productId) e.product = 'Select the product';
    if (!chosen.length) e.total = 'Select at least one raw material';
    chosen.forEach((i) => {
      const sq = Number(rows[i.material_id].sample);
      const sampleKg = rows[i.material_id].unit === 'GRAM' ? sq / 1000 : sq;
      if (!(sq > 0)) e[`m${i.material_id}`] = 'Enter the sample quantity';
      else if (sampleKg > stockKg(i) + 0.0005) e[`m${i.material_id}`] = `Only ${fmt(stockKg(i))} kg in stock`;
    });
    setErrors(e);
    if (Object.keys(e).length || !recipe) return;
    savingRef.current = true; setSaving(true); setErr('');
    try {
      const r = await api.post('/prebatch', {
        product_id: productId, recipe_id: recipe.id, notes: notes.trim() || undefined,
        items: chosen.map((i) => {
          const x = rows[i.material_id];
          return { material_id: i.material_id, sample_qty: Number(x.sample), sample_unit: x.unit };
        })
      });
      setSaving(false); savingRef.current = false;
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); savingRef.current = false; }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="flask-outline" maxWidth={760} title="New Pre Sensory Plan"
      subtitle="Raw materials are checked on a sample before Batching starts"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!recipe || !chosen.length} label="Create plan & request check" />}>
      <View>
        <SelectField label="Product *" value={productId} options={products} onChange={setProductId} error={errors.product} disabled={!!fixedProduct} />
        {loading && <View style={{ alignItems: 'center', margin: 16 }}><ActivityIndicator color={COLORS.primary} /><Text style={s.sub}>Loading recipe…</Text></View>}
        {!!recipe && (
          <View>
            <InfoBox text="Enter only the sample quantity. The sample is taken from the oldest stock lot (first-in-first-out) and a pre sensory process is requested for that lot. After the check is approved, enter the batch quantity in Batching." />
            {recipe.ingredients.map((i) => {
             const r = rows[i.material_id] || {};
const key = `m${i.material_id}`;
const notReq = !!reqIds && !reqIds.includes(i.material_id);
              return (
                <View key={i.material_id} style={[s.card, !r.on && { opacity: 0.55 }, !!errors[key] && { borderColor: COLORS.danger }]}>
                  <View style={s.head}>
                    <Pressable disabled={notReq} onPress={() => setRow(i.material_id, { on: !r.on })} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!r.on }}>
                      <MCI name={r.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={r.on ? COLORS.primary : COLORS.grey} />
                    </Pressable>
                    <View style={{ flex: 1, marginLeft: 10 }}>
                      <Text style={s.name} numberOfLines={1}>{i.material_name}</Text>
<Text style={s.sub}>{`${i.material_code} · Stock ${fmt(stockKg(i))} kg`}</Text>
{notReq && <Text style={s.sub}>Pre sensory not required (Material Master setting)</Text>}
                    </View>
                  </View>
                  {!!r.on && (
                    <View style={s.fields}>
                      <View style={s.field}>
                        <Text style={s.lbl}>Sample quantity for the check (taken out of stock) *</Text>
                        <View style={s.inRow}>
                          <TextInput value={r.sample || ''} onChangeText={(x) => setRow(i.material_id, { sample: numeric(x) })} placeholder="0" placeholderTextColor="#B8A99C"
                            keyboardType="decimal-pad" style={[s.input, !!errors[key] && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]} />
                          <Pressable onPress={() => setRow(i.material_id, { unit: r.unit === 'KG' ? 'GRAM' : 'KG' })} hitSlop={6} style={[s.unit, { backgroundColor: COLORS.primarySoft }]} accessibilityLabel="Change sample unit">
                            <Text style={[s.unitT, { color: COLORS.primary }]}>{r.unit === 'KG' ? 'kg' : 'g'}</Text>
                            <MCI name="swap-horizontal" size={13} color={COLORS.primary} style={{ marginLeft: 3 }} />
                          </Pressable>
                        </View>
                      </View>
                    </View>
                  )}
                  {!!errors[key] && <Text style={s.err}>{errors[key]}</Text>}
                </View>
              );
            })}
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
  err: { fontSize: 12, fontWeight: '700', color: COLORS.danger, marginTop: 6 },
  hint: { fontSize: 12, fontWeight: '700', color: COLORS.ok, marginTop: 8 },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 10, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center' },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  fields: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -6 },
  field: { flexGrow: 1, flexBasis: 220, paddingHorizontal: 6, marginBottom: 4 },
  lbl: { fontSize: 11.5, fontWeight: '800', color: COLORS.grey, marginBottom: 4 },
  inRow: { flexDirection: 'row', alignItems: 'center' },
  input: { flex: 1, minWidth: 0, height: 44, borderWidth: 1, borderColor: '#E3D3C8', borderRadius: 8, backgroundColor: '#fff', fontSize: 15, fontWeight: '700', color: COLORS.text, paddingHorizontal: 10, outlineStyle: 'none' },
  unit: { height: 44, minWidth: 46, marginLeft: 6, paddingHorizontal: 10, borderRadius: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.greyBg },
  unitT: { fontWeight: '800', color: COLORS.grey },
  total: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: COLORS.okBg, borderRadius: 10, padding: 12, marginTop: 10, marginBottom: 10 },
  totalT: { fontWeight: '900', color: COLORS.ok },
});