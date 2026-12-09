import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, ScrollView, TextInput } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { COLORS, fmt } from '../../theme';

// Bundle Sizes: every pack size (gram) added in Product & MRP, with the FIXED number of packets that goes into one bundle.
// You type the number here; the Bundling entry reads it from this page. Nothing is guessed: a size with no number cannot be bundled.
export default function BundleSizeListScreen() {
  const { can } = useAuth();
  const canEdit = can('bundling', 'create');
  const [items, setItems] = useState([]);
  const [draft, setDraft] = useState({});     // rateId -> text in the box
  const [busy, setBusy] = useState({});
  const [msg, setMsg] = useState({});         // rateId -> { ok, text }
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [onlyMissing, setOnlyMissing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setErr('');
    try {
      const r = await api.get('/bundling/bundle-sizes');
      const rows = r.data.data.items || [];
      setItems(rows);
      setDraft(Object.fromEntries(rows.map((x) => [x.id, x.pcs_per_bundle == null ? '' : String(x.pcs_per_bundle)])));
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const save = async (it) => {
    const text = String(draft[it.id] || '').trim();
    setBusy((p) => ({ ...p, [it.id]: true })); setMsg((p) => ({ ...p, [it.id]: null }));
    try {
      const r = await api.put(`/bundling/bundle-sizes/${it.id}`, { pcs_per_bundle: text });
      const pcs = r.data.data.pcs_per_bundle;
      setItems((p) => p.map((x) => (x.id === it.id
        ? { ...x, pcs_per_bundle: pcs, bundle_kg: pcs ? Math.round(pcs * x.weight_grams) / 1000 : null } : x)));
      setMsg((p) => ({ ...p, [it.id]: { ok: true, text: pcs ? 'Saved' : 'Cleared' } }));
    } catch (e) { setMsg((p) => ({ ...p, [it.id]: { ok: false, text: errMsg(e) } })); }
    setBusy((p) => ({ ...p, [it.id]: false }));
  };

  const missing = items.filter((x) => !x.pcs_per_bundle).length;

  // group by product, pack sizes in gram order
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const map = new Map();
    items.forEach((x) => {
      if (onlyMissing && x.pcs_per_bundle) return;
      if (needle && !`${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(needle)) return;
      if (!map.has(x.product_name)) map.set(x.product_name, []);
      map.get(x.product_name).push(x);
    });
    return [...map.entries()];
  }, [items, q, onlyMissing]);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.text }}>Bundle Sizes</Text>
        <Text style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.grey }}>
          Pack sizes from Product & MRP. Enter the fixed number of packets that goes into ONE bundle; Bundling uses it.
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 12 }}>
          <TextInput value={q} onChangeText={setQ} placeholder="Search product or pack size" placeholderTextColor={COLORS.grey}
            style={{ flex: 1, height: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 12, fontSize: 15, color: COLORS.text }} />
          <Button mode={onlyMissing ? 'contained' : 'outlined'} onPress={() => setOnlyMissing((v) => !v)} compact
            buttonColor={onlyMissing ? COLORS.warn : undefined} textColor={onlyMissing ? '#fff' : COLORS.text}
            style={{ borderRadius: 10, marginLeft: 8, borderColor: COLORS.border }}>
            Not set ({missing})
          </Button>
        </View>
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4 }} keyboardShouldPersistTaps="handled">
        {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
        {loading && <ActivityIndicator color={COLORS.primary} style={{ margin: 24 }} />}
        {!loading && !groups.length && !err && (
          <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 24, textAlign: 'center' }}>
            {onlyMissing ? 'Every pack size has a bundle count' : 'No pack sizes found. Add them in Product & MRP'}
          </Text>
        )}
        {!canEdit && !loading && (
          <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 8 }}>You can view these counts but not change them.</Text>
        )}

        {groups.map(([product, rows]) => (
          <View key={product} style={{ backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, marginBottom: 12, overflow: 'hidden' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 12, backgroundColor: COLORS.bg, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
              <MCI name="tag-multiple" size={16} color={COLORS.primary} />
              <Text style={{ marginLeft: 8, fontWeight: '900', color: COLORS.text }}>{product}</Text>
            </View>
            {rows.map((it) => {
              const text = draft[it.id] ?? '';
              const saved = it.pcs_per_bundle == null ? '' : String(it.pcs_per_bundle);
              const dirty = text.trim() !== saved;
              const m = msg[it.id];
              const kg = text && Number(text) > 0 ? Math.round(Number(text) * it.weight_grams) / 1000 : null;
              return (
                <View key={it.id} style={{ paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <View style={{ flex: 1, paddingRight: 8 }}>
                      <Text style={{ fontWeight: '900', fontSize: 15, color: COLORS.text }}>{it.packing_size_label}</Text>
                      <Text style={{ fontSize: 12, fontWeight: '600', color: COLORS.grey }}>
                        {it.sku_code}{kg ? `  •  ${fmt(kg)} kg of packets per bundle` : ''}
                      </Text>
                    </View>
                    {!it.pcs_per_bundle && (
                      <View style={{ backgroundColor: COLORS.warnBg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, marginRight: 8 }}>
                        <Text style={{ color: COLORS.warn, fontSize: 11, fontWeight: '800' }}>NOT SET</Text>
                      </View>
                    )}
                    <TextInput value={text} editable={canEdit && !busy[it.id]} keyboardType="number-pad" maxLength={7}
                      onChangeText={(t) => { setDraft((p) => ({ ...p, [it.id]: t.replace(/[^0-9]/g, '') })); setMsg((p) => ({ ...p, [it.id]: null })); }}
                      onSubmitEditing={() => dirty && save(it)} placeholder="Packets" placeholderTextColor={COLORS.grey}
                      style={{ width: 100, height: 42, borderRadius: 10, borderWidth: 1, borderColor: dirty ? COLORS.primary : COLORS.border, backgroundColor: COLORS.surface, textAlign: 'center', fontSize: 15, fontWeight: '800', color: COLORS.text }} />
                    {canEdit && (
                      <Button compact mode="contained" onPress={() => save(it)} loading={!!busy[it.id]} disabled={!dirty || !!busy[it.id]}
                        buttonColor={COLORS.green} style={{ borderRadius: 10, marginLeft: 8 }}>Save</Button>
                    )}
                  </View>
                  {!!m && <Text style={{ marginTop: 4, fontSize: 12, fontWeight: '700', color: m.ok ? COLORS.ok : COLORS.danger }}>{m.text}</Text>}
                </View>
              );
            })}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}
