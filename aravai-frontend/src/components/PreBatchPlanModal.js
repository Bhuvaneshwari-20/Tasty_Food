// New Pre Sensory Plan (before Batching). Three tabs that are filled at the same time - switching tabs never loses what was typed:
//   Sample (g)      : raw materials of the recipe + sample grams (taken out of stock when the plan is saved, oldest lot first)
//   Cooking process : cooking / sensory observations of each material
//   Moisture check  : empty dish, dish + sample before oven, dish + sample after oven -> moisture % worked out live
// Saving creates the plan, a NEW lab test for every lot (never reused from purchase or an earlier plan), deducts the samples and stores
// the observations / weights. The result stays PENDING: PASS is chosen later in "Open test" and then needs approval.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import { moistureCalc } from './lab/labStatus';
import ModalShell from './ModalShell';
import SelectField from './SelectField';
import FormField from './FormField';
import SegTabs from './ui/SegTabs';
import ExcelBar from './lab/ExcelBar';
import { downloadNewPlan, readNewPlan } from './lab/newPlanExcel';
import { ErrorBox, InfoBox, Label, ModalFooter } from './FormBits';
import useOptions from '../hooks/useOptions';
import { COLORS, fmt } from '../theme';

const stockG = (i) => Number(i.current_stock || 0) * (String(i.unit || '').toUpperCase() === 'GRAM' ? 1 : 1000);
const numeric = (t) => { let x = String(t).replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i === -1 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };
const fetchRecipe = async (productId) => {
  const l = (await api.get('/recipes', { params: { product_id: productId, active: 'true', limit: 1 } })).data.data.items;
  if (!l.length) return null;
  return (await api.get(`/recipes/${l[0].id}`)).data.data;
};
// the standard Moisture Test (same as every other stage): Tare (dish + raw material), Raw material weight, After drying tare (dish + dried material)
export const moistPct = (m = {}) => { const c = moistureCalc(m); return c.result ? c.result.moisture_pct : null; };
const moistError = (m = {}) => moistureCalc(m).error || '';

function Weigh({ label, hint, value, onChange }) {
  return (
    <View style={s.wRow}>
      <View style={{ flex: 1 }}>
        <Text style={s.wLabel}>{label}</Text>
        {!!hint && <Text style={s.wHint}>{hint}</Text>}
      </View>
      <TextInput value={value || ''} onChangeText={onChange} keyboardType="decimal-pad" placeholder="0.000" placeholderTextColor="#B8A99C" textAlign="right" selectTextOnFocus style={s.wInput} />
      <Text style={s.wUnit}>g</Text>
    </View>
  );
}

// productId (optional) fixes the product
export default function PreBatchPlanModal({ visible, onDismiss, onSaved, productId: fixedProduct }) {
  const products = useOptions('/products', { active: 'true' }, (p) => ({ value: p.id, label: p.product_name }), visible);
  const [productId, setProductId] = useState(null);
  const [recipe, setRecipe] = useState(null);
  const [need, setNeed] = useState({ pre_sensory: false, pre_sensory_moisture: true });
  const [rows, setRows] = useState({});     // material_id -> { on, g }
  const [cook, setCook] = useState({});     // material_id -> observations
  const [moist, setMoist] = useState({});   // material_id -> { tare_g, raw_g, dried_g } grams
  const [tab, setTab] = useState('sample');
  const [notes, setNotes] = useState('');
  const [filled, setFilled] = useState('');   // message after an Excel upload
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (visible) { setProductId(fixedProduct || null); setRecipe(null); setRows({}); setCook({}); setMoist({}); setNotes(''); setErrors({}); setErr(''); setSaving(false); savingRef.current = false; setTab('sample'); }
  }, [visible]); // eslint-disable-line

  useEffect(() => {
    setRecipe(null); setRows({}); setCook({}); setMoist({}); setErrors({}); setLoading(false); setFilled('');
    if (!visible || !productId) return undefined;
    let live = true;
    (async () => {
      setLoading(true); setErr('');
      try {
        const r = await fetchRecipe(productId);
        if (!live) return;
        if (!r) setErr('This product has no active recipe. Create the recipe first.');
        else {
          const rq = (await api.get('/prebatch/required-materials', { params: { recipe_id: r.id } })).data.data;
          if (!live) return;
          setRecipe(r);
          setNeed({ pre_sensory: !!rq.pre_sensory, pre_sensory_moisture: rq.pre_sensory_moisture !== false });
          // Pre-Sensory ON in the recipe: every material must be checked; OFF: tick the ones you want to check
          setRows(Object.fromEntries(r.ingredients.map((i) => [i.material_id, { on: !!rq.pre_sensory, g: '' }])));
        }
      } catch (e) { if (live) setErr(errMsg(e)); }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [productId, visible]); // eslint-disable-line

  const setRow = (id, patch) => setRows((p) => ({ ...p, [id]: { ...p[id], ...patch } }));
  const setM = (id, k) => (v) => setMoist((p) => ({ ...p, [id]: { ...p[id], [k]: numeric(v) } }));
  const chosen = useMemo(() => (recipe ? recipe.ingredients.filter((i) => rows[i.material_id] && rows[i.material_id].on) : []), [recipe, rows]);
  const cookDone = chosen.length > 0 && chosen.every((i) => (cook[i.material_id] || '').trim());
  const moistDone = chosen.length > 0 && chosen.every((i) => moistPct(moist[i.material_id]) != null);
  const sampleDone = chosen.length > 0 && chosen.every((i) => Number(rows[i.material_id].g) > 0);

  // Excel: the file only fills the form (blank cells keep what is typed); Save plan stores it
  const template = () => { try { downloadNewPlan(recipe, rows, moist, cook); } catch (e) { setErr(e.message); } };
  const upload = () => {   // web only
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.xlsx';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      setErr(''); setFilled('');
      try {
        const got = readNewPlan(await file.arrayBuffer(), recipe);
        const ids = Object.keys(got);
        setRows((p) => ({ ...p, ...Object.fromEntries(ids.map((id) => [id, { ...p[id], on: true, ...(got[id].g ? { g: got[id].g } : {}) }])) }));
        setCook((p) => ({ ...p, ...Object.fromEntries(ids.filter((id) => got[id].cook).map((id) => [id, got[id].cook])) }));
        setMoist((p) => ({ ...p, ...Object.fromEntries(ids.map((id) => { const { g, cook: c, ...m } = got[id]; return [id, { ...p[id], ...m }]; })) }));   // eslint-disable-line no-unused-vars
        setErrors({});
        setFilled(ids.length ? `${ids.length} material${ids.length > 1 ? 's' : ''} filled from ${file.name}. Check the tabs, then press Save plan & take sample.` : 'The file has no values yet. Fill it and upload again.');
      } catch (e) { setErr(e.message); }
    };
    input.click();
  };

  const save = async () => {
    if (savingRef.current) return;
    const e = {};
    if (!productId) e.product = 'Select the product';
    if (!chosen.length) e.total = 'Select at least one raw material';
    chosen.forEach((i) => {
      const g = Number(rows[i.material_id].g);
      if (!(g > 0)) e[`m${i.material_id}`] = 'Enter the sample grams';
      else if (g > stockG(i) + 0.0005) e[`m${i.material_id}`] = `Only ${fmt(stockG(i))} g in stock`;
      const m = moistError(moist[i.material_id]); if (m) e[`w${i.material_id}`] = m;
    });
    setErrors(e);
    const keys = Object.keys(e);
    if (keys.length) { setTab(keys.some((k) => k.startsWith('m') || k === 'total') ? 'sample' : 'moist'); return; }
    if (!recipe) return;
    savingRef.current = true; setSaving(true); setErr('');
    try {
      const r = await api.post('/prebatch', {
        product_id: productId, recipe_id: recipe.id, notes: notes.trim() || undefined, take_sample: true,
        items: chosen.map((i) => {
          const m = moist[i.material_id] || {};
          return { material_id: i.material_id, sample_qty: Number(rows[i.material_id].g), sample_unit: 'GRAM',
            observations: (cook[i.material_id] || '').trim() || undefined,
            tare_g: m.tare_g || undefined, raw_g: m.raw_g || undefined, dried_g: m.dried_g || undefined };
        }),
      });
      setSaving(false); savingRef.current = false;
      onSaved && onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); savingRef.current = false; }
  };

  const tabs = [
    { key: 'sample', label: 'Sample (g)', icon: 'scale-balance', badge: chosen.length || '', dot: chosen.length ? (sampleDone ? 'ok' : 'warn') : undefined },
    { key: 'cook', label: 'Cooking process', icon: 'pot-steam-outline', dot: chosen.length ? (cookDone ? 'ok' : 'grey') : undefined },
    { key: 'moist', label: 'Moisture check', icon: 'water-percent', dot: chosen.length ? (moistDone ? 'ok' : 'grey') : undefined },
  ];
  const nameRow = (i, right) => (
    <View style={s.head}>
      <View style={s.av}><Text style={s.avT}>{String(i.material_name).trim().charAt(0).toUpperCase()}</Text></View>
      <View style={{ flex: 1, marginLeft: 10 }}>
        <Text style={s.name} numberOfLines={1}>{i.material_name}</Text>
        <Text style={s.sub}>{`${i.material_code} · Sample ${rows[i.material_id] && rows[i.material_id].g ? `${rows[i.material_id].g} g` : '-'}`}</Text>
      </View>
      {right}
    </View>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="flask-outline" maxWidth={780} title="New Pre Sensory Plan"
      subtitle="Sample, cooking and moisture of the raw materials before Batching"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!recipe || !chosen.length} label="Save plan & take sample" icon="content-save-check-outline" />}>
      <View>
        <Label>Product</Label>
        <SelectField label="Product *" value={productId} options={products} onChange={setProductId} error={errors.product} disabled={!!fixedProduct} />
        {loading && <View style={{ alignItems: 'center', margin: 16 }}><ActivityIndicator color={COLORS.primary} /><Text style={s.sub}>Loading recipe…</Text></View>}
        {!!recipe && (
          <View>
            <View style={s.recipe}>
              <MCI name="book-open-variant" size={16} color={COLORS.textSoft} />
              <Text style={s.recipeT}>{`${recipe.recipe_no}${recipe.version_no ? ` v${recipe.version_no}` : ''}`}</Text>
              <View style={[s.pill, need.pre_sensory ? s.pillOn : null]}><Text style={[s.pillT, need.pre_sensory && { color: COLORS.primary }]}>{need.pre_sensory ? 'Pre-Sensory required' : 'Pre-Sensory optional'}</Text></View>
              {need.pre_sensory_moisture && <View style={s.pill}><Text style={s.pillT}>Moisture needed for PASS</Text></View>}
            </View>

            <ExcelBar onTemplate={template} onUpload={upload} style={{ marginBottom: 12 }} />
            {!!filled && <InfoBox tone="ok" text={filled} />}
            <SegTabs tabs={tabs} value={tab} onChange={setTab} />

            {tab === 'sample' && (<>
              <InfoBox text="Enter the sample grams. The sample is taken out of stock (oldest lot first) when you save. Cooking and moisture can be filled now or later in Open test." />
              {recipe.ingredients.map((i) => {
                const r = rows[i.material_id] || {};
                const key = `m${i.material_id}`;
                const locked = need.pre_sensory;
                return (
                  <View key={i.material_id} style={[s.card, !r.on && { opacity: 0.6 }, !!errors[key] && { borderColor: COLORS.danger }]}>
                    <View style={s.head}>
                      <Pressable disabled={locked} onPress={() => setRow(i.material_id, { on: !r.on })} hitSlop={8} accessibilityRole="checkbox" accessibilityState={{ checked: !!r.on, disabled: locked }}>
                        <MCI name={r.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={r.on ? COLORS.primary : COLORS.grey} />
                      </Pressable>
                      <View style={{ flex: 1, marginLeft: 10 }}>
                        <Text style={s.name} numberOfLines={1}>{i.material_name}</Text>
                        <Text style={s.sub}>{`${i.material_code} · Stock ${fmt(stockG(i))} g`}</Text>
                      </View>
                      {!!r.on && (
                        <View style={s.gBox}>
                          <TextInput value={r.g || ''} onChangeText={(x) => setRow(i.material_id, { g: numeric(x) })} placeholder="0" placeholderTextColor="#B8A99C"
                            keyboardType="decimal-pad" textAlign="right" style={[s.gInput, !!errors[key] && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]}
                            accessibilityLabel={`Sample grams of ${i.material_name}`} />
                          <Text style={s.gUnit}>g</Text>
                        </View>
                      )}
                    </View>
                    {!!errors[key] && <Text style={s.err}>{errors[key]}</Text>}
                  </View>
                );
              })}
              {need.pre_sensory && <Text style={s.hint}>This recipe needs the Pre-Sensory Test for every material, so all of them are selected.</Text>}
            </>)}

            {tab === 'cook' && (<>
              {!chosen.length && <InfoBox text="Select the raw materials in Sample (g) first." />}
              {chosen.map((i) => (
                <View key={i.material_id} style={s.card}>
                  {nameRow(i, (cook[i.material_id] || '').trim() ? <MCI name="check-circle" size={20} color={COLORS.ok} /> : null)}
                  <View style={{ marginTop: 10 }}>
                    <FormField label="Cooking / sensory observations" multiline value={cook[i.material_id] || ''} maxLength={500}
                      onChangeText={(v) => setCook((p) => ({ ...p, [i.material_id]: v }))} hint="Taste, aroma, colour, texture after cooking" />
                  </View>
                </View>
              ))}
            </>)}

            {tab === 'moist' && (<>
              {!chosen.length && <InfoBox text="Select the raw materials in Sample (g) first." />}
              {chosen.map((i) => {
                const m = moist[i.material_id] || {};
                const pct = moistPct(m);
                const we = errors[`w${i.material_id}`] || moistError(m);
                return (
                  <View key={i.material_id} style={[s.card, !!we && { borderColor: COLORS.danger }]}>
                    {nameRow(i, <View style={[s.pctBox, pct != null && { backgroundColor: COLORS.okBg }]}><Text style={[s.pct, pct == null && { color: COLORS.grey }]}>{pct != null ? `${pct} %` : '- %'}</Text></View>)}
                    <View style={s.sheet}>
                      <Weigh label="Tare Weight" hint="Empty dish + raw material" value={m.tare_g} onChange={setM(i.material_id, 'tare_g')} />
                      <Weigh label="Raw Material Weight" hint="The sample alone" value={m.raw_g} onChange={setM(i.material_id, 'raw_g')} />
                      <Weigh label="After Drying Tare Weight" hint="Empty dish + dried material" value={m.dried_g} onChange={setM(i.material_id, 'dried_g')} />
                    </View>
                    {!!we && <Text style={s.err}>{we}</Text>}
                  </View>
                );
              })}
              {!!chosen.length && <Text style={s.hint}>Moisture % = (Tare − After drying tare) ÷ Raw material weight × 100. Saved to the separate Pre-Sensory Moisture test (submit it for approval in the plan).</Text>}
            </>)}

            <View style={{ marginTop: 12 }}>
              <FormField label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={255} />
            </View>
          </View>
        )}
        <ErrorBox text={errors.total || err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  err: { fontSize: 12, fontWeight: '700', color: COLORS.danger, marginTop: 6 },
  hint: { fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 8 },
  recipe: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', backgroundColor: COLORS.surface2, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12 },
  recipeT: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft, marginLeft: 6, marginRight: 8 },
  pill: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 3, backgroundColor: COLORS.greyBg, marginRight: 6, marginVertical: 2 },
  pillOn: { backgroundColor: COLORS.primarySoft },
  pillT: { fontSize: 11.5, fontWeight: '800', color: COLORS.textSoft },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginBottom: 10, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center' },
  av: { width: 34, height: 34, borderRadius: 10, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avT: { fontSize: 15, fontWeight: '900', color: COLORS.primary },
  name: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  gBox: { flexDirection: 'row', alignItems: 'center', marginLeft: 10 },
  gInput: { width: 110, height: 44, borderWidth: 1, borderColor: '#E3D3C8', borderRadius: 10, backgroundColor: '#fff', fontSize: 16, fontWeight: '800', color: COLORS.text, paddingHorizontal: 10, outlineStyle: 'none' },
  gUnit: { width: 22, marginLeft: 6, fontSize: 14, fontWeight: '800', color: COLORS.grey },
  sheet: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, marginTop: 10, backgroundColor: COLORS.surface2 },
  wRow: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  wLabel: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  wHint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
  wInput: { width: 120, height: 40, borderWidth: 1, borderColor: COLORS.border, borderRadius: 8, backgroundColor: '#fff', paddingHorizontal: 10, fontSize: 15, fontWeight: '800', color: COLORS.text, outlineStyle: 'none' },
  wUnit: { width: 22, marginLeft: 6, fontSize: 13, fontWeight: '700', color: COLORS.grey },
  pctBox: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6, backgroundColor: COLORS.greyBg, marginLeft: 8 },
  pct: { fontSize: 18, fontWeight: '900', color: COLORS.ok },
});
