import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, TextInput } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { COLORS, fmt } from '../theme';

const FIELDS = [['hsn_code', 'HNS'], ['pcs_per_bundle', 'pcs'], ['bag_kg', 'bag wt']];
const asText = (v) => (v == null ? '' : String(v));

// "Bundle sizes": packets per bag and bag in kg, set for every pack size (SKU).
// e.g. Sambar 50GM = 400 pcs, 20 kg (from the finished goods sheet). Leave blank = not bundled yet.
export default function BundleSizesModal({ visible, onDismiss, canEdit }) {
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState({});     // "rateId:field" -> text being typed
  const [busy, setBusy] = useState({});       // "rateId:field" -> saving
  const [rowErr, setRowErr] = useState({});   // "rateId:field" -> error
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');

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

  useEffect(() => { if (visible) { setQ(''); setRowErr({}); load(); } }, [visible, load]);

  const save = async (it, field) => {
    const k = `${it.id}:${field}`;
    const text = String(draft[k] || '').trim();
    if (text === asText(it[field])) return;   // unchanged
    setBusy((p) => ({ ...p, [k]: true })); setRowErr((p) => ({ ...p, [k]: '' }));
    try {
      const r = await api.put(`/bundling/bundle-sizes/${it.id}`, { [field]: text });
      const val = r.data.data[field];
      setItems((p) => p.map((x) => {
        if (x.id !== it.id) return x;
        const n = { ...x, [field]: val };
        n.bundle_kg = n.pcs_per_bundle ? Math.round(n.pcs_per_bundle * n.weight_grams) / 1000 : null;
        return n;
      }));
    } catch (e) { setRowErr((p) => ({ ...p, [k]: errMsg(e) })); }
    setBusy((p) => ({ ...p, [k]: false }));
  };

  const shown = items.filter((x) => !q.trim()
    || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="format-list-numbered" maxWidth={680}
      title="Bundle Sizes" subtitle="Packets and kg per bag for each pack size"
      footer={<Button mode="contained" onPress={onDismiss} buttonColor={COLORS.primary} style={{ borderRadius: 10 }}>Done</Button>}>
      <TextInput value={q} onChangeText={setQ} placeholder="Search product or pack size" placeholderTextColor={COLORS.grey}
        style={{ height: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 12, fontSize: 15, color: COLORS.text, marginBottom: 10 }} />
      {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
       <View style={{ flexDirection: 'row' }}>
        <Text style={{ flex: 1, fontSize: 12, fontWeight: '800', color: COLORS.grey }}>Pack size</Text>
        <Text style={{ width: 104, marginLeft: 8, textAlign: 'center', fontSize: 12, fontWeight: '800', color: COLORS.grey }}>HNS code</Text>
        <Text style={{ width: 82, marginLeft: 8, textAlign: 'center', fontSize: 12, fontWeight: '800', color: COLORS.grey }}>Pcs</Text>
        <Text style={{ width: 82, marginLeft: 8, textAlign: 'center', fontSize: 12, fontWeight: '800', color: COLORS.grey }}>Bag kg</Text>
      </View>
      {loading ? <View style={{ padding: 40 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <ScrollView style={{ maxHeight: 420 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {!shown.length && <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 12 }}>No pack sizes found</Text>}
          {shown.map((it) => (
            <View key={it.id} style={{ paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={{ flex: 1, paddingRight: 8 }}>
                  <Text style={{ fontWeight: '800', color: COLORS.text }} numberOfLines={1}>{it.product_name} · {it.packing_size_label}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey }}>
{it.sku_code}{it.bundle_kg ? `  •  packets ${fmt(it.bundle_kg)} kg${it.total_kg ? ` + bag = ${fmt(it.total_kg)} kg` : ''}` : ''}
                  </Text>
                </View>
                {FIELDS.map(([field, hint]) => {
                  const k = `${it.id}:${field}`;
const isKg = field === 'bag_kg';
                  return (
                    <TextInput key={field} value={draft[k] ?? ''} editable={!!canEdit && !busy[k]}
keyboardType={isKg ? 'decimal-pad' : 'number-pad'} maxLength={isKg ? 8 : 7}                      onChangeText={(t) => setDraft((p) => ({ ...p, [k]: t.replace(isKg ? /[^0-9.]/g : /[^0-9]/g, '') }))}
                      onBlur={() => save(it, field)} onSubmitEditing={() => save(it, field)}
                      placeholder={hint} placeholderTextColor={COLORS.grey}
                      style={{ width: field === 'hsn_code' ? 104 : 82, height: 42, marginLeft: 8,
                         borderRadius: 10, borderWidth: 1, borderColor: rowErr[k] ? COLORS.danger : COLORS.border, backgroundColor: COLORS.surface, textAlign: 'center', fontSize: 15, fontWeight: '700', color: COLORS.text }} />
                  );
                })}
              </View>
              {FIELDS.map(([f]) => !!rowErr[`${it.id}:${f}`] && (
                <Text key={f} style={{ color: COLORS.danger, fontSize: 12, fontWeight: '600', marginTop: 4 }}>{rowErr[`${it.id}:${f}`]}</Text>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
      {!canEdit && <Text style={{ color: COLORS.grey, fontSize: 12, fontWeight: '600', marginTop: 8 }}>You can view these sizes but not change them.</Text>}
    </ModalShell>
  );
}