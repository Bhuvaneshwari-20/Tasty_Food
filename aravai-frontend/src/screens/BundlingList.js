import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, TextInput } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import { useAuth } from '../AuthContext';
import BundlingFormModal from '../components/BundlingFormModal';
import BundleSizesModal from '../components/BundleSizesModal';
import { COLORS, fmt } from '../theme';

const FILL = {
  EXACT: { label: 'Exact', color: COLORS.ok, bg: COLORS.okBg },
  OVER: { label: 'Overfill', color: COLORS.warn, bg: COLORS.warnBg },
  UNDER: { label: 'Underfill', color: COLORS.danger, bg: COLORS.dangerBg },
};
const day = (v) => (v ? String(v).slice(0, 10) : '-');

// Bundling screen (sidebar: Production > Bundling, right after Packing).
// If your other list screens use a shared screen wrapper (header / drawer button), wrap this return in it the same way PackingList does.
export default function BundlingList() {
  const { can } = useAuth();
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [form, setForm] = useState(false);
  const [sizes, setSizes] = useState(false);

  const load = useCallback(async (p = 1, q = search) => {
    setLoading(true); setErr('');
    try {
      const r = await api.get('/bundling', { params: { page: p, limit: 20, search: q || undefined } });
      const d = r.data.data;
      setItems((prev) => (p === 1 ? d.items : [...prev, ...d.items]));
      setPage(d.page); setPages(d.total_pages);
    } catch (e) { setErr(errMsg(e)); }
    setLoading(false);
  }, [search]);

  useEffect(() => { load(1, search); /* eslint-disable-next-line */ }, []);

  return (
    <View style={{ flex: 1, backgroundColor: COLORS.bg }}>
      <View style={{ padding: 16, paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
          <View style={{ flex: 1, minWidth: 200, marginRight: 8 }}>
            <Text style={{ fontSize: 20, fontWeight: '900', color: COLORS.text }}>Bundling</Text>
            <Text style={{ fontSize: 12.5, fontWeight: '600', color: COLORS.grey }}>Packed packets go into bundles of a fixed count per pack size</Text>
          </View>
          <Button mode="outlined" icon="format-list-numbered" onPress={() => setSizes(true)} textColor={COLORS.text}
            style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>Bundle sizes</Button>
          {can('bundling', 'create') && (
            <Button mode="contained" icon="plus" onPress={() => setForm(true)} buttonColor={COLORS.primary} style={{ borderRadius: 10 }}>New Bundling</Button>
          )}
        </View>
        <TextInput value={search} onChangeText={setSearch} onSubmitEditing={() => load(1, search)} returnKeyType="search"
          placeholder="Search batch, product or SKU" placeholderTextColor={COLORS.grey}
          style={{ marginTop: 12, height: 44, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface, paddingHorizontal: 12, fontSize: 15, color: COLORS.text }} />
      </View>

      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4 }}>
        {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600', marginBottom: 8 }}>{err}</Text>}
        {!loading && !items.length && !err && (
          <Text style={{ color: COLORS.grey, fontWeight: '600', padding: 24, textAlign: 'center' }}>No bundling entries yet</Text>
        )}
        {items.map((it) => {
          const fl = FILL[it.fill_status] || FILL.EXACT;
          return (
            <View key={it.id} style={{ backgroundColor: COLORS.surface, borderRadius: 14, borderWidth: 1, borderColor: COLORS.border, padding: 14, marginBottom: 10 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <MCI name="package-variant" size={18} color={COLORS.primary} />
                <Text style={{ flex: 1, marginLeft: 8, fontWeight: '900', color: COLORS.text }} numberOfLines={1}>{it.batch_no} · {it.product_name}</Text>
                <View style={{ backgroundColor: fl.bg, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}>
                  <Text style={{ color: fl.color, fontSize: 12, fontWeight: '800' }}>{fl.label}</Text>
                </View>
              </View>
              <Text style={{ marginTop: 6, fontWeight: '700', color: COLORS.text }}>
                {it.sku_code} · {it.packing_size_label}  —  {fmt(it.bundle_count)} bundle{Number(it.bundle_count) === 1 ? '' : 's'} × {fmt(it.pcs_per_bundle)} packets = {fmt(it.total_pcs)} packets
              </Text>
              <Text style={{ marginTop: 3, fontSize: 12.5, fontWeight: '600', color: COLORS.grey }}>
                One bundle: expected {fmt(it.expected_weight_kg)} kg, weighed {fmt(it.overall_weight_kg)} kg (sack {fmt(it.sack_weight_kg)} kg)
                {Number(it.difference_kg) !== 0 ? `, difference ${Number(it.difference_kg) > 0 ? '+' : ''}${fmt(it.difference_kg)} kg` : ''}
              </Text>
              <Text style={{ marginTop: 3, fontSize: 12, fontWeight: '600', color: COLORS.grey }}>{day(it.bundle_date)} · {it.operator_name}{it.remarks ? ` · ${it.remarks}` : ''}</Text>
            </View>
          );
        })}
        {loading && <ActivityIndicator color={COLORS.primary} style={{ margin: 16 }} />}
        {!loading && page < pages && (
          <Button mode="outlined" onPress={() => load(page + 1)} textColor={COLORS.text} style={{ borderRadius: 10, borderColor: COLORS.border }}>Load more</Button>
        )}
      </ScrollView>

      <BundlingFormModal visible={form} onDismiss={() => setForm(false)} onSaved={() => { setForm(false); load(1); }} />
      <BundleSizesModal visible={sizes} onDismiss={() => setSizes(false)} canEdit={can('bundling', 'create')} />
    </View>
  );
}
