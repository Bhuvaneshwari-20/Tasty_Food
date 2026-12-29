import React, { useCallback, useEffect, useState } from 'react';
import { View, TextInput, Pressable } from 'react-native';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import FilterChips from './FilterChips';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { COLORS, fmt } from '../theme';

const FIELDS = [['hsn_code', 'HSN'], ['pcs_per_bundle', 'Packets'], ['bag_kg', 'Kg'], ['sack_weight_g', 'Empty bag grams']];
const asText = (v) => (v == null ? '' : String(v));

// "Bundle sizes": packets per bag and bag in kg, set for every pack size (SKU).
// e.g. Sambar 50GM = 400 pcs, 20 kg (from the finished goods sheet). Leave blank = not bundled yet.
export default function BundleSizesModal({ visible, onDismiss, canEdit }) {
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState({});     // "rateId:field" -> text being typed
  const [rowErr, setRowErr] = useState({});   // "rateId:field" -> error
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [missing, setMissing] = useState(false);
  const [open, setOpen] = useState({});       // product name -> expanded
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const r = await api.get('/bundling/bundle-sizes');
      const rows = r.data.data.items || [];
      setItems(rows);
      setDraft(Object.fromEntries(rows.flatMap((x) => FIELDS.map(([f]) => [`${x.id}:${f}`, asText(x[f])]))));
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);

  useEffect(() => { if (visible) { setQ(''); setMissing(false); setOpen({}); setRowErr({}); load(); } }, [visible, load]);

  const changedFields = (it) => FIELDS.map(([f]) => f).filter((f) => String(draft[`${it.id}:${f}`] ?? '').trim() !== asText(it[f]));

  const saveAll = async () => {
    // 1) check only the boxes you changed
    const errs = {};
items.forEach((it) => {
  if (!changedFields(it).length) return;
  const pcs = Number(draft[`${it.id}:pcs_per_bundle`]);
  const kg = Number(draft[`${it.id}:bag_kg`]);
  if (!pcs || !kg) return;
  const w = Math.round(pcs * it.weight_grams) / 1000;
  if (Math.abs(kg - w) >= 0.001) errs[`${it.id}:bag_kg`] = `Bag kg must be ${w} (${fmt(pcs)} × ${it.weight_grams} g)`;
});

    items.forEach((it) => {
  if (!changedFields(it).length) return;
  const pcs = Number(draft[`${it.id}:pcs_per_bundle`]);
  const kg = Number(draft[`${it.id}:bag_kg`]);
  if (!pcs || !kg) return;
  const w = Math.round(pcs * it.weight_grams) / 1000;
  if (Math.abs(kg - w) >= 0.001) errs[`${it.id}:bag_kg`] = `Bag kg must be ${w} (${fmt(pcs)} × ${it.weight_grams} g)`;
});

    setRowErr(errs);
    if (Object.keys(errs).length) return;   // stay open, nothing saved

    // 2) save row by row
    setSaving(true);
    const serverErrs = {};
    for (const it of items) {
      const fs = changedFields(it);
      if (!fs.length) continue;
      const body = {};
      fs.forEach((f) => { body[f] = String(draft[`${it.id}:${f}`] ?? '').trim(); });
      try { await api.put(`/bundling/bundle-sizes/${it.id}`, body); }
      catch (e) { serverErrs[`${it.id}:${fs[0]}`] = errMsg(e); }
    }
    setSaving(false);
    if (Object.keys(serverErrs).length) { setRowErr(serverErrs); return; }
       // stay open, show the errors
    onDismiss();
  };

  const unfilled = (x) => !x.pcs_per_bundle || !x.bag_kg;
  const shown = items.filter((x) => (!missing || unfilled(x)) && (!q.trim()
    || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase())))
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.weight_grams - b.weight_grams);
  const changed = items.filter((it) => changedFields(it).length).length;
  // live line under each size: what the typed packets weigh, and whether "Bag kg" matches
  const note = (it) => {
    const pcs = Number(draft[`${it.id}:pcs_per_bundle`]); const kg = Number(draft[`${it.id}:bag_kg`]);
    if (!pcs) return { text: 'Enter packets per bag', color: COLORS.grey };
    const w = Math.round(pcs * it.weight_grams) / 1000;
const ok = !kg || Math.abs(kg - w) < 0.001;
const sack = Number(draft[`${it.id}:sack_weight_g`]) || 0;   // empty bag, in grams
const scale = sack ? ` · with bag ${Math.round(w * 1000 + sack) / 1000} kg` : '';
return { text: `${fmt(pcs)} × ${it.weight_grams} g = ${w} kg${ok ? '' : ` · Bag kg says ${kg}`}${scale}`, color: ok ? COLORS.grey : COLORS.warn };
};  // typing packets fills "Bag kg" while it is empty or still the old automatic value
  const type = (it, field, text) => setDraft((p) => {
    const next = { ...p, [`${it.id}:${field}`]: text };
    if (field === 'pcs_per_bundle') {
      const auto = (v) => (Number(v) ? String(Math.round(Number(v) * it.weight_grams) / 1000) : '');
      const kg = p[`${it.id}:bag_kg`] || '';
      if (!kg || kg === auto(p[`${it.id}:pcs_per_bundle`])) next[`${it.id}:bag_kg`] = auto(text);
    }
    return next;
  });

  const groups = [...new Set(shown.map((x) => x.product_name))].map((name) => ({ name, rows: shown.filter((x) => x.product_name === name) }));
  // searching or "Not filled" shows everything that matched; so does a short list
  const forced = !!q.trim() || missing || groups.length <= 3;
  const input = { height: 40, borderRadius: 10, borderWidth: 1, backgroundColor: '#fff', textAlign: 'center', fontSize: 15, fontWeight: '700', color: COLORS.text, width: '100%' };
  const col = { flex: 1, marginLeft: 8, minWidth: 0 };
  const head = { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, textAlign: 'center' };

  const row = (it) => (
    <View key={it.id} style={{ paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ width: 64, fontWeight: '800', color: COLORS.text }}>{it.packing_size_label}</Text>
        {FIELDS.map(([field, hint]) => {
          const k = `${it.id}:${field}`;
          const isKg = field === 'bag_kg';
          const edited = String(draft[k] ?? '').trim() !== asText(it[field]);
          return (
            <View key={field} style={col}>
              <TextInput value={draft[k] ?? ''} editable={!!canEdit && !saving} keyboardType={isKg ? 'decimal-pad' : 'number-pad'} maxLength={8}
                onChangeText={(t) => type(it, field, t.replace(isKg ? /[^0-9.]/g : /[^0-9]/g, ''))}
                accessibilityLabel={`${it.product_name} ${it.packing_size_label} ${hint}`} placeholder="–" placeholderTextColor={COLORS.greyLight}
                style={[input, { borderColor: rowErr[k] ? COLORS.danger : edited ? COLORS.primary : COLORS.border }]} />
            </View>
          );
        })}
      </View>
      <Text style={{ fontSize: 12, fontWeight: '600', color: note(it).color, marginTop: 4, marginLeft: 72 }}>{note(it).text}</Text>
      {FIELDS.map(([f]) => !!rowErr[`${it.id}:${f}`] && (
        <Text key={f} style={{ color: COLORS.danger, fontSize: 12, fontWeight: '600', marginTop: 4 }}>{rowErr[`${it.id}:${f}`]}</Text>
      ))}
    </View>
  );

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="format-list-numbered" maxWidth={720}
      title="Bundle Sizes" subtitle="How many packets go in one bag"
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>
            {canEdit ? 'Cancel' : 'Close'}
          </Button>
          {!!canEdit && (
            <Button mode="contained" onPress={saveAll} loading={saving} disabled={saving || !changed} buttonColor={COLORS.primary} textColor={changed ? '#fff' : undefined} style={{ borderRadius: 10 }}>
              {changed ? `Save ${changed} change${changed === 1 ? '' : 's'}` : 'Save'}
            </Button>
          )}
        </View>
      )}>
      <View>
        <TextInput value={q} onChangeText={setQ} placeholder="Search product or pack size" placeholderTextColor={COLORS.grey}
          style={{ height: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 12, fontSize: 15, color: COLORS.text }} />
        <FilterChips value={missing ? 'missing' : ''} onChange={(v) => setMissing(v === 'missing')} style={{ marginVertical: 10 }}
          options={[{ value: '', label: 'All sizes', count: items.length }, { value: 'missing', label: 'Not filled', count: items.filter(unfilled).length }]} />
        {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
        {loading && <View style={{ padding: 40 }}><ActivityIndicator color={COLORS.primary} /></View>}
        {!loading && !groups.length && <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 12 }}>{missing && !q.trim() ? 'Every size is filled' : 'No pack sizes found'}</Text>}
        {!loading && groups.map((g) => {
          const dirty = g.rows.some((it) => changedFields(it).length || FIELDS.some(([f]) => rowErr[`${it.id}:${f}`]));
          const isOpen = forced || !!open[g.name] || dirty;
          const left = g.rows.filter(unfilled).length;
          return (
            <View key={g.name} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, marginBottom: 8, overflow: 'hidden' }}>
              <Pressable onPress={() => setOpen((p) => ({ ...p, [g.name]: !p[g.name] }))} disabled={forced} accessibilityRole="button" accessibilityState={{ expanded: isOpen }}
                style={{ flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: COLORS.surface2 }}>
                <Text style={{ flex: 1, fontWeight: '800', fontSize: 14, color: COLORS.text }}>{g.name}</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: left ? COLORS.warn : COLORS.ok, marginRight: 8 }}>
                  {left ? `${left} of ${g.rows.length} not filled` : `${g.rows.length} size${g.rows.length === 1 ? '' : 's'} filled`}
                </Text>
                {!forced && <MCI name={isOpen ? 'chevron-up' : 'chevron-down'} size={20} color={COLORS.grey} />}
              </Pressable>
              {isOpen && (
                <View>
                  <View style={{ flexDirection: 'row', paddingHorizontal: 12, paddingVertical: 6 }}>
                    <Text style={[head, { width: 64, textAlign: 'left' }]}>Size</Text>
                    {['HSN code', 'Packets / bag', 'Bag kg', 'Empty bag (g)'].map((t) => <View key={t} style={col}><Text style={head}>{t}</Text></View>)}
                  </View>
                  {g.rows.map(row)}
                </View>
              )}
            </View>
          );
        })}
        {!canEdit && <Text style={{ color: COLORS.grey, fontSize: 12, fontWeight: '600', marginTop: 8 }}>You can view these sizes but not change them.</Text>}
      </View>
    </ModalShell>
  );
}
