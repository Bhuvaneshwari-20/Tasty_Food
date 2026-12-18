// Recipe Management > LAB TESTS OF THIS RECIPE. Independent checkboxes, in three groups. Same test codes as the server (recipeLabService).
// Every batch made from the recipe gets a copy (snapshot) of these ticks when it is created; changing them later affects new batches only.
import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { COLORS } from '../theme';

export const RECIPE_TEST_GROUPS = [
  { key: 'SENSORY', label: 'Sensory Tests', icon: 'pot-steam-outline', tests: [
    { code: 'PRE_SENSORY', label: 'Pre-Sensory Test', hint: 'Raw material sample, before Batching' },
    { code: 'POST_SENSORY', label: 'Post-Sensory Test', hint: 'After-blending sample, before Packing' },
  ] },
  { key: 'MOISTURE', label: 'Moisture Tests', icon: 'water-percent', tests: [
    { code: 'PRE_SENSORY_MOISTURE', label: 'Pre-Sensory Moisture Test', hint: 'Needs Pre-Sensory', needs: 'PRE_SENSORY' },
    { code: 'POST_SENSORY_MOISTURE', label: 'Post-Sensory Moisture Test', hint: 'Needs Post-Sensory', needs: 'POST_SENSORY' },
    { code: 'POST_BATCH_MOISTURE', label: 'Post-Batch Moisture Test', hint: 'Each material after Batching, before Filtering / Roasting' },
  ] },
  { key: 'AFTER_BLENDING', label: 'After-Blending Quality Tests', icon: 'blender', tests: [
    { code: 'MOISTURE', label: 'After-Blending Moisture Test' },
    { code: 'SIEVE', label: 'Sieve Test' },
    { code: 'BULK_DENSITY', label: 'Bulk Density' },
    { code: 'COLOUR', label: 'ASTA Colour Test' },
    { code: 'HEAT', label: 'Heat Test' },
    { code: 'CURCUMIN', label: 'Curcumin Test' },
    { code: 'PIPERINE', label: 'Piperine Test' },
  ] },
];
export const RECIPE_TEST_CODES = RECIPE_TEST_GROUPS.flatMap((g) => g.tests.map((t) => t.code));
export const emptyRecipeTests = () => Object.fromEntries(RECIPE_TEST_CODES.map((c) => [c, false]));

// a moisture test needs its sensory test: ticking it ticks the parent, unticking the parent unticks it
export function toggleRecipeTest(v, code) {
  const next = { ...v, [code]: !v[code] };
  RECIPE_TEST_GROUPS.forEach((g) => g.tests.forEach((t) => {
    if (t.needs && t.code === code && next[code]) next[t.needs] = true;
    if (t.needs && t.needs === code && !next[code]) next[t.code] = false;
  }));
  return next;
}

export default function RecipeLabTests({ value, onChange, disabled, loading }) {
  const v = value || emptyRecipeTests();
  const n = RECIPE_TEST_CODES.filter((c) => v[c]).length;
  return (
    <View style={s.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <MCI name="flask-outline" size={18} color={COLORS.primary} />
        <Text style={s.title}>LAB TESTS OF THIS RECIPE</Text>
        <View style={{ flex: 1 }} />
        <Text style={s.count}>{loading ? 'Loading…' : `${n} selected`}</Text>
      </View>
      <Text style={s.sub}>Only the ticked tests are required for batches of this recipe. A batch keeps the tests it was created with.</Text>
      {RECIPE_TEST_GROUPS.map((g) => (
        <View key={g.key} style={s.group}>
          <View style={s.gHead}><MCI name={g.icon} size={15} color={COLORS.textSoft} /><Text style={s.gT}>{g.label}</Text></View>
          <View style={s.grid}>
            {g.tests.map((t) => {
              const on = !!v[t.code];
              return (
                <Pressable key={t.code} disabled={disabled || loading} onPress={() => onChange(toggleRecipeTest(v, t.code))} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
                  style={({ hovered }) => [s.box, on && s.boxOn, hovered && !on && !disabled && { backgroundColor: COLORS.surface2 }]}>
                  <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={21} color={on ? COLORS.primary : COLORS.grey} />
                  <View style={{ flex: 1, marginLeft: 8 }}>
                    <Text style={[s.label, on && { color: COLORS.primary }]}>{t.label}</Text>
                    {!!t.hint && <Text style={s.hint}>{t.hint}</Text>}
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14, backgroundColor: '#fff', marginTop: 14 },
  title: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: COLORS.textSoft, marginLeft: 6 },
  count: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
  group: { marginTop: 12 },
  gHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  gT: { fontSize: 13, fontWeight: '800', color: COLORS.textSoft, marginLeft: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  box: { flexGrow: 1, flexBasis: 210, flexDirection: 'row', alignItems: 'center', margin: 4, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#fff' },
  boxOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  label: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  hint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
});
