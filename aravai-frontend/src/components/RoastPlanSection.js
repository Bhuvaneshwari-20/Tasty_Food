import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import SelectField from './SelectField';
import { COLORS, RADIUS } from '../theme';
import { isPartnerItem, suggestPairs } from '../roastPairUtils';

// New Batch popup: Roasting partner pairs.
//   pairs : [{ a: material_id | null, b: material_id | null }]
// Only materials that the recipe marks "Roasting with Partner" (and that are in this batch) can be paired.
// A material that is marked but not paired simply roasts alone. The server validates everything again.
// Nothing is shown when fewer than two such materials are in the batch.
// (The Sequential / Simultaneous question was removed: every batch is Sequential, the server sets it.)

export { isPartnerItem, cleanPairs, pairError, suggestPairs } from '../roastPairUtils';

// mode / onMode / needsFiltering are still passed by the New Batch popup; they are ignored here.
export default function RoastPlanSection({ active, pairs, onPairs, error }) {
  const eligible = (active || []).filter(isPartnerItem);
  const maxRows = Math.floor(eligible.length / 2);
  const optionsFor = (n, side) => {
    const taken = new Set();
    pairs.forEach((p, j) => ['a', 'b'].forEach((k) => { if (p[k] && !(j === n && k === side)) taken.add(p[k]); }));
    return eligible.filter((i) => !taken.has(i.material_id)).map((i) => ({ value: i.material_id, label: i.material_name }));
  };
  const setCell = (n, side) => (v) => onPairs(pairs.map((p, j) => (j === n ? { ...p, [side]: v } : p)));

  if (eligible.length < 2) return null;
  return (
    <View style={t.wrap}>
      <View>
        <Text style={t.head}>ROASTING PARTNERS</Text>
        <Text style={t.note}>Pair materials that are roasted (and ground) together on one machine. The pairs are saved with the batch. A material left unpaired roasts alone.</Text>
        {pairs.map((p, n) => (
          <View key={n} style={t.pairRow}>
            <View style={{ flex: 1, minWidth: 0 }}><SelectField label="Material" value={p.a || null} options={optionsFor(n, 'a')} onChange={setCell(n, 'a')} /></View>
            <View style={t.link}><MCI name="link-variant" size={18} color={COLORS.primary} /></View>
            <View style={{ flex: 1, minWidth: 0 }}><SelectField label="Partner" value={p.b || null} options={optionsFor(n, 'b')} onChange={setCell(n, 'b')} /></View>
            <Pressable onPress={() => onPairs(pairs.filter((_, j) => j !== n))} hitSlop={8} accessibilityRole="button" accessibilityLabel="Remove pair"
              style={({ hovered }) => [t.remove, hovered && { backgroundColor: COLORS.dangerBg }]}>
              <MCI name="close" size={18} color={COLORS.danger} />
            </Pressable>
          </View>
        ))}
        <View style={t.actions}>
          {pairs.length < maxRows && (
            <Pressable onPress={() => onPairs([...pairs, { a: null, b: null }])} accessibilityRole="button"
              style={({ hovered }) => [t.add, hovered && { backgroundColor: COLORS.greenBg }]}>
              <MCI name="plus" size={16} color={COLORS.green} />
              <Text style={[t.addText, { color: COLORS.green }]}>Add roasting pair</Text>
            </Pressable>
          )}
          <Pressable onPress={() => onPairs(suggestPairs(active))} accessibilityRole="button"
            style={({ hovered }) => [t.add, hovered && { backgroundColor: COLORS.primarySoft }]}>
            <MCI name="auto-fix" size={16} color={COLORS.primary} />
            <Text style={[t.addText, { color: COLORS.primary }]}>Suggest pairs (recipe order)</Text>
          </Pressable>
        </View>
      </View>
      {!!error && <Text style={t.err}>{error}</Text>}
    </View>
  );
}

const t = StyleSheet.create({
  wrap: { marginBottom: 12, padding: 12, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface2 },
  head: { fontSize: 11, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 8 },
  note: { fontSize: 12.5, fontWeight: '500', color: COLORS.grey, marginBottom: 8, lineHeight: 18 },
  pairRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 2 },
  link: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft, marginHorizontal: 6, marginBottom: 18 },
  remove: { width: 32, height: 32, borderRadius: 8, alignItems: 'center', justifyContent: 'center', marginLeft: 6, marginBottom: 18 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginTop: 2 },
  add: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6, paddingHorizontal: 8, borderRadius: 8, marginRight: 8 },
  addText: { marginLeft: 4, fontSize: 13, fontWeight: '700' },
  err: { color: COLORS.danger, fontSize: 12.5, fontWeight: '700', marginTop: 6 },
});