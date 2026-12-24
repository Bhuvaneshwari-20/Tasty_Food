import React, { useEffect, useState } from 'react';
import { View, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import { ModalFooter } from './FormBits';
import { COLORS, fmt } from '../theme';
import { num, r3 } from '../productionUtils';

// Keep some powder of a batch as remaining masala without packing it (sold loose, e.g. to a college).
// It leaves "left to pack" at once and shows in Finished Goods > Remaining masala, where it is given out.
export default function RemainingMasalaModal({ batch, onDismiss, onSaved, onUndone }) {
  const [kg, setKg] = useState('');
  const [remarks, setRemarks] = useState('');
  const [error, setError] = useState('');
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (batch) { setKg(''); setRemarks(''); setError(''); setErr(''); setSaving(false); } }, [batch && batch.batch_id]);

  const leftKg = batch ? batch.left_kg : 0;
  const qty = r3(num(kg));
  const after = r3(leftKg - qty);
  const canKeep = !!batch && (batch.status === 'PENDING' || batch.status === 'IN_PROGRESS') && leftKg > 0.001;
  const entries = (batch && batch.aside_entries) || [];

  const putBack = async (x) => {
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/packing/batches/${batch.batch_id}/remaining/${x.id}/put-back`);
      setSaving(false);
      onUndone(r.data.data);
    } catch (e) { setErr(errMsg(e)); setSaving(false); }
  };

  const save = async () => {
    if (!(qty > 0)) { setError('Enter the kg to keep'); return; }
    if (qty > leftKg + 0.0005) { setError(`Only ${fmt(leftKg)} kg is left in this batch`); return; }
    setSaving(true); setErr('');
    try {
      const r = await api.post(`/packing/batches/${batch.batch_id}/remaining`, { quantity_kg: qty, remarks: remarks.trim() });
      setSaving(false);
      onSaved(r.data.data);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={!!batch} onDismiss={onDismiss} busy={saving} icon="scale" maxWidth={480}
      title="Keep as remaining masala" subtitle={batch ? `${batch.product_name} · ${batch.batch_no}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!canKeep} label="Save" />}>
      <View>
        {canKeep && <Text style={{ color: COLORS.grey, fontSize: 12.5, fontWeight: '600', marginBottom: 10 }}>
          {`${fmt(leftKg)} kg left to pack. The kg you enter here will not be packed.`}
        </Text>}
        {canKeep && <FormField label="Quantity (kg) *" numeric value={kg} onChangeText={(t) => { setKg(t); setError(''); }} error={error}
          hint={qty > 0 ? `= ${fmt(Math.round(qty * 1000))} g` : 'e.g. 1.5'} />}
        {canKeep && <FormField label="Remarks" value={remarks} onChangeText={setRemarks} maxLength={255} hint="Optional, e.g. for college" />}
        {canKeep && qty > 0 && after >= 0 && (
          <View style={{ backgroundColor: COLORS.accentSoft, borderRadius: 12, padding: 12, borderWidth: 1, borderColor: COLORS.line }}>
            <Text style={{ fontWeight: '700' }}>{`Remaining masala: ${fmt(qty)} kg   |   Left to pack: ${fmt(after)} kg`}</Text>
            {after <= 0.001 && (
              <Text style={{ color: COLORS.warn, marginTop: 3, fontSize: 12.5, fontWeight: '600' }}>Nothing is left to pack, so this batch will be completed.</Text>
            )}
          </View>
        )}
        {entries.length > 0 && (
          <View style={{ marginTop: 12 }}>
            <Text style={{ fontSize: 11, fontWeight: '900', letterSpacing: 1.4, color: COLORS.grey, marginBottom: 4 }}>ALREADY KEPT</Text>
            {entries.map((x) => (
              <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 8, borderTopWidth: 1, borderTopColor: COLORS.line }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={{ fontWeight: '700' }}>{`${fmt(x.quantity_kg)} kg`}</Text>
                  <Text style={{ color: COLORS.grey, fontSize: 12.5 }} numberOfLines={1}>
                    {[x.kept_on.split('-').reverse().join('/'), x.sold_kg > 0 ? `${fmt(x.sold_kg)} kg given out` : null, x.remarks].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {!(x.sold_kg > 0) && (
                  <Pressable onPress={() => putBack(x)} disabled={saving} accessibilityRole="button" accessibilityLabel={`Put back ${fmt(x.quantity_kg)} kg`}
                    style={{ paddingHorizontal: 12, height: 36, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, flexDirection: 'row', alignItems: 'center' }}>
                    <MCI name="undo" size={16} color={COLORS.warn} />
                    <Text style={{ color: COLORS.warn, fontWeight: '700', marginLeft: 6 }}>Put back</Text>
                  </Pressable>
                )}
              </View>
            ))}
          </View>
        )}
        {!!err && (
          <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.dangerBg, borderRadius: 10, padding: 10, marginTop: 8 }}>
            <MCI name="alert-circle" size={16} color={COLORS.danger} />
            <Text style={{ color: COLORS.danger, marginLeft: 8, flex: 1, fontWeight: '600' }}>{err}</Text>
          </View>
        )}
      </View>
    </ModalShell>
  );
}
