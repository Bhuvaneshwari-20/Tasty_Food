import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView, TextInput } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { COLORS, fmt } from '../theme';

const FIELDS = [['hsn_code', 'HNS'], ['pcs_per_bundle', 'pcs'], ['bag_kg', 'bag kg']];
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

  useEffect(() => { if (visible) { setQ(''); setRowErr({}); load(); } }, [visible, load]);

  const changedFields = (it) => FIELDS.map(([f]) => f).filter((f) => String(draft[`${it.id}:${f}`] ?? '').trim() !== asText(it[f]));

  const saveAll = async () => {
    // 1) check only the boxes you changed
    const errs = {};
    items.forEach((it) => {
      changedFields(it).forEach((f) => {
        const k = `${it.id}:${f}`;
        const t = String(draft[k] ?? '').trim();
        if (!t) return;   // blank = clear the value
        if (f === 'hsn_code') {
          if (!/^\d{7}$/.test(t)) errs[k] = 'HNS code must be exactly 7 digits';
          else {
            const other = items.find((x) => x.id !== it.id && String(draft[`${x.id}:hsn_code`] ?? '').trim() === t);
            if (other) errs[k] = `HNS code ${t} is already used by ${other.sku_code}`;
          }
        }
        if (f === 'pcs_per_bundle' && !(Number(t) >= 1)) errs[k] = 'Pcs must be 1 or more';
        if (f === 'bag_kg' && !(Number(t) > 0 && Number(t) <= 100)) errs[k] = 'Bag kg must be more than 0 and up to 100';
      });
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

  const shown = items.filter((x) => !q.trim()
    || `${x.product_name} ${x.sku_code} ${x.packing_size_label}`.toLowerCase().includes(q.trim().toLowerCase()));

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="format-list-numbered" maxWidth={680}
      title="Bundle Sizes" subtitle="Packets and kg per bag for each pack size"
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onDismiss} disabled={saving} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>
            {canEdit ? 'Cancel' : 'Close'}
          </Button>
          {!!canEdit && <Button mode="contained" onPress={saveAll} loading={saving} disabled={saving} buttonColor={COLORS.primary} style={{ borderRadius: 10 }}>Save</Button>}
        </View>
      )}>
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
                    {it.sku_code}{it.bundle_kg ? `  •  pcs × size = ${fmt(it.bundle_kg)} kg` : ''}
                  </Text>
                </View>
                {FIELDS.map(([field, hint]) => {
                  const k = `${it.id}:${field}`;
const isKg = field === 'bag_kg';
                  return (
                    <TextInput key={field} value={draft[k] ?? ''} editable={!!canEdit && !saving}
keyboardType={isKg ? 'decimal-pad' : 'number-pad'} maxLength={isKg ? 8 : 7}                      onChangeText={(t) => setDraft((p) => ({ ...p, [k]: t.replace(isKg ? /[^0-9.]/g : /[^0-9]/g, '') }))}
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