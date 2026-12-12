// Change stock lot (replacement stock) of ONE pre sensory plan material: pick other lots, kg per lot, total must equal the planned kg.
// The new lots get their own lab test request. Props: item (plan item, null = closed), onDismiss, onSaved.
import React, { useEffect, useState } from 'react';
import { View, TextInput, Pressable, StyleSheet } from 'react-native';
import { Text, ActivityIndicator } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import { ErrorBox, InfoBox, ModalFooter } from './FormBits';
import { LabStateBadge } from './LabStateBadge';
import { COLORS, fmt } from '../theme';

const r3 = (n) => Math.round(n * 1000) / 1000;
const fac = (u) => (String(u || '').toUpperCase() === 'GRAM' ? 1000 : 1);
const numeric = (t) => { const x = String(t).replace(/[^0-9.]/g, ''); const i = x.indexOf('.'); return i === -1 ? x : x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, ''); };

export default function LotPickerModal({ item, onDismiss, onSaved }) {
  const visible = !!item;
  const [lots, setLots] = useState([]);
  const [sel, setSel] = useState({});       // lot_id -> kg (text)
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const f = item ? fac(item.unit) : 1;
  const need = item ? Number(item.required_kg) : 0;

  useEffect(() => {
    if (!item) return undefined;
    let live = true;
    setLots([]); setReason(''); setErr(''); setSaving(false); setLoading(true);
    // start from the lots the plan uses now
    setSel(Object.fromEntries((item.allocations || []).map((a) => [a.lot_id, String(r3(a.qty / f))])));
    (async () => {
      try {
        const r = (await api.get('/prebatch/lots', { params: { material_id: item.material_id } })).data.data.items;
        if (live) setLots(r);
      } catch (e) { if (live) setErr(errMsg(e)); }
      if (live) setLoading(false);
    })();
    return () => { live = false; };
  }, [item]); // eslint-disable-line

  const kgOf = (l) => r3(Number(l.remaining_qty) / f);
  const total = r3(Object.values(sel).reduce((a, x) => a + (Number(x) || 0), 0));
  const diff = r3(need - total);
  const toggle = (l) => setSel((p) => {
    const n = { ...p };
    if (n[l.id] !== undefined) { delete n[l.id]; return n; }
    const others = Object.values(n).reduce((a, x) => a + (Number(x) || 0), 0);
    n[l.id] = String(r3(Math.min(kgOf(l), Math.max(need - others, 0))));
    return n;
  });
  const setKg = (l, x) => setSel((p) => ({ ...p, [l.id]: numeric(x) }));

  const save = async () => {
    if (saving) return;
    if (!reason.trim()) { setErr('Enter the reason for changing the stock lot'); return; }
    if (Math.abs(diff) > 0.0005) { setErr(`Selected lots give ${fmt(total)} kg, the plan needs ${fmt(need)} kg`); return; }
    const chosen = lots.filter((l) => sel[l.id] !== undefined);
    const bad = chosen.find((l) => !(Number(sel[l.id]) > 0) || Number(sel[l.id]) > kgOf(l) + 0.0005);
    if (bad) { setErr(`Lot ${bad.lot_no}: enter a quantity up to ${fmt(kgOf(bad))} kg`); return; }
    setSaving(true); setErr('');
    try {
      await api.put(`/prebatch/items/${item.id}/allocations`, { reason: reason.trim(), allocations: chosen.map((l) => ({ lot_id: l.id, qty_kg: Number(sel[l.id]) })) });
      setSaving(false);
      onSaved && onSaved();
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="swap-horizontal" maxWidth={640}
      title="Change stock lot" subtitle={item ? `${item.material_name} · plan needs ${fmt(need)} kg` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save lots" />}>
      <View>
        <InfoBox text="Pick the lots to use and the kg from each. A lot that is not lab-approved yet gets a new lab test request." />
        {loading && <View style={{ alignItems: 'center', margin: 16 }}><ActivityIndicator color={COLORS.primary} /></View>}
        {!loading && !lots.length && <Text style={s.sub}>No stock lot with quantity left for this material.</Text>}
        {lots.map((l) => {
          const on = sel[l.id] !== undefined;
          return (
            <View key={l.id} style={[s.card, on && { borderColor: COLORS.primary }]}>
              <Pressable onPress={() => toggle(l)} hitSlop={8} style={s.head} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={24} color={on ? COLORS.primary : COLORS.grey} />
                <View style={{ flex: 1, marginLeft: 10 }}>
                  <Text style={s.name}>{l.lot_no}{l.grn_no ? ` · ${l.grn_no}` : l.source === 'OPENING' ? ' · opening stock' : ''}</Text>
                  <Text style={s.sub}>{`${fmt(kgOf(l))} kg left`}</Text>
                </View>
                <LabStateBadge lab={l.lab} />
              </Pressable>
              {on && (
                <View style={s.qtyRow}>
                  <Text style={s.lbl}>Use from this lot</Text>
                  <TextInput value={sel[l.id]} onChangeText={(x) => setKg(l, x)} keyboardType="decimal-pad" textAlign="center" style={s.input} />
                  <Text style={s.sub}> kg</Text>
                </View>
              )}
            </View>
          );
        })}
        <View style={[s.total, Math.abs(diff) > 0.0005 && { backgroundColor: COLORS.warnBg }]}>
          <Text style={[s.totalT, Math.abs(diff) > 0.0005 && { color: COLORS.warn }]}>Selected</Text>
          <Text style={[s.totalT, Math.abs(diff) > 0.0005 && { color: COLORS.warn }]}>{`${fmt(total)} / ${fmt(need)} kg`}</Text>
        </View>
        <FormField label="Reason *" value={reason} onChangeText={setReason} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}

const s = StyleSheet.create({
  sub: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  name: { fontSize: 14.5, fontWeight: '800', color: COLORS.text },
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, marginTop: 8, backgroundColor: '#fff' },
  head: { flexDirection: 'row', alignItems: 'center' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  lbl: { flex: 1, fontSize: 12.5, fontWeight: '800', color: COLORS.textSoft },
  input: { width: 110, height: 40, borderWidth: 1, borderColor: '#E3D3C8', borderRadius: 8, backgroundColor: '#fff', fontSize: 15, fontWeight: '700', color: COLORS.text, outlineStyle: 'none' },
  total: { flexDirection: 'row', justifyContent: 'space-between', backgroundColor: COLORS.okBg, borderRadius: 10, padding: 12, marginTop: 10, marginBottom: 10 },
  totalT: { fontWeight: '900', color: COLORS.ok },
});