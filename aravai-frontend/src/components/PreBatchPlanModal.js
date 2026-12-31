// New Pre Sensory Plan (before Batching). Product on top, three step tabs, the open step full width - switching steps never loses what was typed:
//   Sample (g)      : raw materials of the recipe + sample grams (taken out of stock when the plan is saved, oldest lot first)
//   Cooking process : cooking / sensory observations of each material
//   Moisture check  : empty dish, dish + sample before oven, dish + sample after oven -> moisture % worked out live
// Saving creates the plan, a NEW lab test for every lot (never reused from purchase or an earlier plan), deducts the samples and stores
// the observations / weights. Pass / Fail can be chosen here too: it is saved into the tests right after the plan is made, and when every
// test is Pass they are sent for approval. What is left open is filled later on the saved plan (PreSensoryPlanPage, same look).
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator, Button } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import { moistureCalc } from './lab/labStatus';
import ModalShell from './ModalShell';
import SelectField from './SelectField';
import LabField from './lab/LabField';
import { Hold, labStyles as L } from './lab/PurchaseTests';
import { PassFail, MatLine, CookBox, MoistBoxes } from './lab/PreSensoryParts';
import { useAuth } from '../AuthContext';
import useLayout from '../hooks/useLayout';
import ExcelBar from './lab/ExcelBar';
import { downloadNewPlan, readNewPlan } from './lab/newPlanExcel';
import { ErrorBox, InfoBox } from './FormBits';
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

// productId (optional) fixes the product
export default function PreBatchPlanModal({ visible, onDismiss, onSaved, productId: fixedProduct, page }) {   // page = fills the screen it is on, no popup
  const { can } = useAuth();
  const { isPhone } = useLayout();
  const products = useOptions('/products', { active: 'true' }, (p) => ({ value: p.id, label: p.product_name }), visible);
  const [productId, setProductId] = useState(null);
  const [recipe, setRecipe] = useState(null);
  const [need, setNeed] = useState({ pre_sensory: false, pre_sensory_moisture: true });
  const [rows, setRows] = useState({});     // material_id -> { on, g }
  const [cook, setCook] = useState({});     // material_id -> observations
  const [moist, setMoist] = useState({});   // material_id -> { tare_g, raw_g, dried_g } grams
  const [res, setRes] = useState({});       // material_id -> { cooking, moisture } : PASS / FAIL, nothing = not finished
  const [tab, setTab] = useState('sample');
  const [notes, setNotes] = useState('');
  const [filled, setFilled] = useState('');   // message after an Excel upload
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  useEffect(() => {
    if (visible) { setProductId(fixedProduct || null); setRecipe(null); setRows({}); setCook({}); setMoist({}); setRes({}); setNotes(''); setErrors({}); setErr(''); setSaving(false); savingRef.current = false; setTab('sample'); }
  }, [visible]); // eslint-disable-line

  useEffect(() => {
    setRecipe(null); setRows({}); setCook({}); setMoist({}); setRes({}); setErrors({}); setLoading(false); setFilled('');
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

  // typing in a box clears its own error
  const clear = (...keys) => setErrors((p) => (keys.some((k) => p[k]) ? { ...p, ...Object.fromEntries(keys.map((k) => [k, undefined])) } : p));
  const setRow = (id, patch) => { setRows((p) => ({ ...p, [id]: { ...p[id], ...patch } })); clear(`m${id}`, 'total'); };
  const setM = (id, k) => (v) => { setMoist((p) => ({ ...p, [id]: { ...p[id], [k]: numeric(v) } })); clear(`w${id}`); };
  const chosen = useMemo(() => (recipe ? recipe.ingredients.filter((i) => rows[i.material_id] && rows[i.material_id].on) : []), [recipe, rows]);
  const withMoist = need.pre_sensory_moisture;   // the recipe can switch the moisture test off
  const mayResult = { cooking: can('lab_pre_cooking', 'create'), moisture: can('lab_pre_moisture', 'create') };
  const resOf = (id, k) => (res[id] && res[id][k]) || 'PENDING';
  const setR = (id, k) => (v) => { setRes((p) => ({ ...p, [id]: { ...p[id], [k]: v } })); clear(k === 'cooking' ? `c${id}` : `w${id}`); };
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
        setFilled(ids.length ? `${ids.length} material${ids.length > 1 ? 's' : ''} filled from ${file.name}. Check the steps, then press Save plan & take sample.` : 'The file has no values yet. Fill it and upload again.');
      } catch (e) { setErr(e.message); }
    };
    input.click();
  };

  // every test of the plan is Pass: Save also sends them for approval
  const allPass = chosen.length > 0 && mayResult.cooking && (!withMoist || mayResult.moisture)
    && chosen.every((i) => resOf(i.material_id, 'cooking') === 'PASS' && (!withMoist || resOf(i.material_id, 'moisture') === 'PASS'));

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
      if (resOf(i.material_id, 'cooking') === 'PASS' && !(cook[i.material_id] || '').trim()) e[`c${i.material_id}`] = 'Write the cooking observations first';
      if (withMoist && !m && resOf(i.material_id, 'moisture') !== 'PENDING' && moistPct(moist[i.material_id]) == null) e[`w${i.material_id}`] = 'Enter the three weights first';
    });
    setErrors(e);
    const keys = Object.keys(e);
    if (keys.length) { setTab(keys.some((k) => k.startsWith('m') || k === 'total') ? 'sample' : keys.some((k) => k.startsWith('c')) ? 'cook' : 'moist'); return; }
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
      // the plan is made and the sample is out of stock. From here a problem never repeats the plan: it is shown on the saved plan.
      const plan = r.data.data;
      let notice = '';
      try {
        for (const it of plan.items || []) for (const a of it.allocations) for (const k of ['cooking', 'moisture']) {
          const lab = a.lab[k]; const id = it.material_id;
          const m = moist[id] || {};
          const part = k === 'moisture' && [m.tare_g, m.raw_g, m.dried_g].some(Boolean) && moistPct(m) == null;   // first two weights only: kept too
          if (!lab || !lab.test_id || !mayResult[k] || (resOf(id, k) === 'PENDING' && !part)) continue;
          await api.put(`/lab-tests/${lab.test_id}/results`, { ...(k === 'moisture' ? m : { observations: (cook[id] || '').trim() }), result: resOf(id, k), submit: allPass })   // eslint-disable-line no-await-in-loop
            .catch((x) => { throw new Error(`${it.material_name}, ${k === 'cooking' ? 'Cooking' : 'Moisture'}: ${errMsg(x)}`); });
        }
      } catch (x) { notice = `The plan is saved, but not every result. ${x.message}`; }
      setSaving(false); savingRef.current = false;
      onSaved && onSaved(plan, notice);
    } catch (x) { setErr(errMsg(x)); setSaving(false); savingRef.current = false; }
  };

  const passText = (k) => { const l = chosen.map((i) => resOf(i.material_id, k)); return l.includes('FAIL') ? 'Fail' : l.length && l.every((x) => x === 'PASS') ? 'Pass' : null; };
  const stepState = (k, done) => { const x = passText(k); return x === 'Fail' ? 'FAIL' : x === 'Pass' || (!mayResult[k] && done) ? 'PASS' : 'PENDING'; };
  const count = (f) => chosen.filter(f).length;
  const STEPS = [
    { key: 'sample', name: 'Sample', done: sampleDone, text: chosen.length ? `${count((i) => Number(rows[i.material_id].g) > 0)} of ${chosen.length} entered` : 'Select the materials' },
    { key: 'cook', name: 'Cooking process', done: stepState('cooking', cookDone) !== 'PENDING', state: stepState('cooking', cookDone), text: passText('cooking') || (cookDone ? 'Choose Pass or Fail' : `${count((i) => (cook[i.material_id] || '').trim())} of ${chosen.length} · can do later`) },
    ...(withMoist ? [{ key: 'moist', name: 'Moisture check', done: stepState('moisture', moistDone) !== 'PENDING', state: stepState('moisture', moistDone), text: passText('moisture') || (moistDone ? 'Choose Pass or Fail' : `${count((i) => moistPct(moist[i.material_id]) != null)} of ${chosen.length} · can do later`) }] : []),
  ];
  const idx = STEPS.findIndex((x) => x.key === tab);
  const next = STEPS[idx + 1];
  const errKeys = Object.keys(errors).filter((k) => errors[k]);
  const bad = (k) => errKeys.some((e) => (k === 'sample' ? e.startsWith('m') || e === 'total' : k === 'cook' ? e.startsWith('c') : e.startsWith('w')));
  const who = (i) => [i.material_code, Number(rows[i.material_id].g) > 0 ? `Sample ${rows[i.material_id].g} g` : null].filter(Boolean).join(' · ');
  const top = (
    <View style={s.top}>
      <View style={{ width: isPhone ? '100%' : 340 }}>
        <SelectField label="Product *" value={productId} options={products} onChange={setProductId} error={errors.product} disabled={!!fixedProduct} />
      </View>
      {!!recipe && (
        <View style={s.recipe}>
          <MCI name="book-open-variant" size={16} color={COLORS.textSoft} />
          <View style={{ flexShrink: 1, marginLeft: 8 }}>
            <Text style={s.recipeT}>{`${recipe.recipe_no}${recipe.version_no ? ` v${recipe.version_no}` : ''}`}</Text>
            <Text style={s.sub}>{[need.pre_sensory ? 'Pre-Sensory required' : 'Pre-Sensory optional', need.pre_sensory_moisture && 'moisture needed for PASS'].filter(Boolean).join(', ')}</Text>
          </View>
        </View>
      )}
    </View>
  );
  const tabs = (
    <View style={s.tabs} accessibilityRole="tablist">
      {STEPS.map((x, i) => {
        const on = tab === x.key;
        const state = bad(x.key) ? 'FAIL' : x.state || (x.done ? 'PASS' : 'PENDING');
        const color = state === 'FAIL' ? COLORS.danger : state === 'PASS' ? COLORS.ok : on ? COLORS.primary : COLORS.grey;
        return (
          <Pressable key={x.key} onPress={() => setTab(x.key)} accessibilityRole="tab" accessibilityState={{ selected: on }} style={[s.tab, isPhone && { flexBasis: '100%' }, on && s.tabOn]}>
            <View style={[s.no, { backgroundColor: color }]}>
              {state === 'PENDING' ? <Text style={s.noT}>{i + 1}</Text> : <MCI name={state === 'FAIL' ? 'close' : 'check'} size={16} color="#fff" />}
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{x.name}</Text>
              <Text style={s.sub} numberOfLines={1}>{x.text}</Text>
            </View>
          </Pressable>
        );
      })}
    </View>
  );

  const sampleStep = () => (
    <>
      <View style={L.card}>
        {recipe.ingredients.map((i, k) => {
          const r = rows[i.material_id] || {};
          const key = `m${i.material_id}`;
          const locked = need.pre_sensory;
          return (
            <View key={i.material_id} style={[s.sampleRow, k === recipe.ingredients.length - 1 && { borderBottomWidth: 0 }]}>
              <Pressable disabled={locked} onPress={() => setRow(i.material_id, { on: !r.on })} accessibilityRole="checkbox" accessibilityState={{ checked: !!r.on, disabled: locked }} accessibilityLabel={`Test ${i.material_name}`}
                style={[{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center' }, !r.on && { opacity: 0.6 }]}>
                {!locked && <MCI name={r.on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={26} color={r.on ? COLORS.primary : COLORS.grey} style={{ marginRight: 10 }} />}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.name} numberOfLines={2}>{i.material_name}</Text>
                  <Text style={s.sub}>{`${i.material_code} · Stock ${fmt(stockG(i))} g`}</Text>
                  {!!errors[key] && <Text style={s.err}>{errors[key]}</Text>}
                </View>
              </Pressable>
              {!!r.on && (
                <View style={[s.gBox, !!errors[key] && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]}>
                  <TextInput value={r.g || ''} onChangeText={(x) => setRow(i.material_id, { g: numeric(x) })}
                    placeholder="0" placeholderTextColor={COLORS.greyLight} keyboardType="decimal-pad" textAlign="right" selectTextOnFocus style={s.gInput} accessibilityLabel={`Sample grams of ${i.material_name}`} />
                  <Text style={s.gUnit}>g</Text>
                </View>
              )}
            </View>
          );
        })}
      </View>
      {need.pre_sensory && <Text style={[s.hint, { marginBottom: 14 }]}>The recipe needs this test for every material, so all of them are included.</Text>}
      <LabField compact label="Notes (optional)" value={notes} onChangeText={setNotes} maxLength={255} />
    </>
  );
  const cookStep = () => (
    <View style={L.card}>
      {chosen.map((i, k) => (
        <MatLine compact key={i.material_id} name={i.material_name} sub={who(i)} isPhone={isPhone} last={k === chosen.length - 1} state={resOf(i.material_id, 'cooking')} error={errors[`c${i.material_id}`]}>
          <CookBox compact name={i.material_name} value={cook[i.material_id]} isPhone={isPhone} onChange={(v) => { setCook((p) => ({ ...p, [i.material_id]: v })); clear(`c${i.material_id}`); }} />
          {mayResult.cooking && <PassFail compact name={`${i.material_name} Cooking`} value={resOf(i.material_id, 'cooking')} onChange={setR(i.material_id, 'cooking')} />}
        </MatLine>
      ))}
    </View>
  );
  const moistStep = () => (
    <View style={L.card}>
      {chosen.map((i, k) => {
        const m = moist[i.material_id] || {};
        return (
          <MatLine compact key={i.material_id} name={i.material_name} sub={who(i)} isPhone={isPhone} last={k === chosen.length - 1} state={resOf(i.material_id, 'moisture')} error={moistError(m) || errors[`w${i.material_id}`]}>
            <MoistBoxes compact name={i.material_name} value={m} set={(key) => setM(i.material_id, key)} pct={moistPct(m)} isPhone={isPhone} />
            {mayResult.moisture && <PassFail compact name={`${i.material_name} Moisture`} value={resOf(i.material_id, 'moisture')} onChange={setR(i.material_id, 'moisture')} />}
          </MatLine>
        );
      })}
    </View>
  );

  const TITLE = { sample: ['How many grams are taken for the test?', 'Taken out of stock (oldest lot first) when you save.'],
    cook: ['Cook the sample and write what you see', 'Then choose Pass or Fail. You can also do this later.'],
    moist: ['Weigh, dry, weigh again', 'Then choose Pass or Fail. You can also do this later.'] };
  const main = (
    <View>
      {top}
      {loading && <View style={{ alignItems: 'center', margin: 40 }}><ActivityIndicator color={COLORS.primary} /><Text style={s.sub}>Loading recipe…</Text></View>}
      {!recipe && !loading && (
        <View style={s.start}>
          <MCI name="flask-outline" size={34} color={COLORS.greyLight} />
          <Text style={s.startT}>{err ? 'This product cannot be tested yet' : 'Choose the product first'}</Text>
          <Text style={s.sub}>{err || 'The raw materials of its recipe are shown here.'}</Text>
        </View>
      )}
      {!!recipe && (
        <>
          {tabs}
          {!!filled && <InfoBox tone="ok" text={filled} />}
          <Text style={[L.title, { marginBottom: 2, fontSize: 15 }]}>{TITLE[tab][0]}</Text>
          <Text style={[s.sub, { marginBottom: 10 }]}>{TITLE[tab][1]}</Text>
          {tab !== 'sample' && !chosen.length ? <InfoBox text="Select the raw materials in Sample first." /> : tab === 'sample' ? sampleStep() : tab === 'cook' ? cookStep() : moistStep()}
          <ExcelBar onTemplate={template} onUpload={upload} style={{ borderTopWidth: 1, borderTopColor: COLORS.border, paddingTop: 12, marginTop: 6 }} />
        </>
      )}
    </View>
  );
  const msg = errors.total || err || (errKeys.some((k) => k.startsWith('m')) ? 'Check the sample grams' : errKeys.some((k) => k.startsWith('c')) ? 'Write the cooking observations' : errKeys.some((k) => k.startsWith('w')) ? 'Check the moisture weights' : '');
  const canSave = !!recipe && !!chosen.length;
  const footer = (
    <View style={{ flex: 1 }}>
      {!!msg && <View style={{ marginTop: -12, marginBottom: 12 }}><ErrorBox text={msg} /></View>}
      <View style={[L.foot, isPhone && { flexWrap: 'wrap', gap: 8 }]}>
        {!isPhone && !!recipe && <Text style={L.footT}>{`${STEPS.filter((x) => x.done).length} of ${STEPS.length} steps finished`}</Text>}
        <View style={{ flex: 1 }} />
        {idx === 0 || !recipe
          ? <Button mode="outlined" disabled={saving} onPress={onDismiss} style={L.back} contentStyle={{ height: 44 }}>Cancel</Button>
          : <Button mode="outlined" icon="arrow-left" disabled={saving} onPress={() => setTab(STEPS[idx - 1].key)} style={L.back} contentStyle={{ height: 44 }}>Back</Button>}
        {!!next && !!recipe && <Button mode="outlined" icon="arrow-right" disabled={saving || !chosen.length} onPress={() => setTab(next.key)} style={L.back} contentStyle={{ height: 44, flexDirection: 'row-reverse' }}>{isPhone ? 'Next' : `Next: ${next.name}`}</Button>}
        <Button mode="contained" icon="content-save-check-outline" buttonColor={COLORS.primary} loading={saving} disabled={saving || !canSave} onPress={save} style={[L.save, isPhone && { flexGrow: 1 }]} contentStyle={{ height: 44 }} labelStyle={L.saveT}>{allPass ? 'Save and send for approval' : 'Save plan & take sample'}</Button>
      </View>
    </View>
  );

  return (
    <ModalShell page={page} visible={visible} onDismiss={onDismiss} busy={saving} icon="flask-outline" maxWidth={960} title="New Pre Sensory Plan"
      subtitle="Sample, cooking and moisture of the raw materials before Batching" footer={<Hold node={footer} />}>
      <Hold node={main} />
    </ModalShell>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12 },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 16, borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, backgroundColor: '#fff', overflow: 'hidden' },
  tab: { flexGrow: 1, flexBasis: 0, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 10, borderBottomWidth: 4, borderBottomColor: 'transparent' },
  tabOn: { borderBottomColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  no: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center' },
  noT: { color: '#fff', fontSize: 12, fontWeight: '800' },
  sub: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  err: { fontSize: 11.5, fontWeight: '700', color: COLORS.danger, marginTop: 4 },
  hint: { fontSize: 11.5, fontWeight: '600', color: COLORS.grey },
  recipe: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, paddingHorizontal: 12, paddingVertical: 9, marginBottom: 12 },
  recipeT: { fontSize: 12, fontWeight: '800', color: COLORS.textSoft },
  start: { alignItems: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: COLORS.border, borderRadius: 14, paddingVertical: 48, paddingHorizontal: 16 },
  startT: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft, marginTop: 8, marginBottom: 2 },
  sampleRow: { flexDirection: 'row', alignItems: 'center', minHeight: 72, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  name: { fontSize: 13.5, fontWeight: '800', color: COLORS.text },
  gBox: { width: 150, height: 52, flexDirection: 'row', alignItems: 'center', borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 11, backgroundColor: '#fff', paddingHorizontal: 14, marginLeft: 12 },
  gInput: { flex: 1, minWidth: 0, height: 48, fontSize: 15, fontWeight: '800', color: COLORS.text, outlineStyle: 'none' },
  gUnit: { marginLeft: 6, fontSize: 12, fontWeight: '700', color: COLORS.grey },
});