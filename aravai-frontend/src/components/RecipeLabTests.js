// Recipe Management > LAB TESTS OF THIS RECIPE. Grouped by process, in factory order: 1 Pre Sensory, 2 Moisture Test, 3 Post Sensory.
// In each process the user picks what is done there. Same test codes as the server (recipeLabService): only the grouping / names are the screen's.
// Every batch made from the recipe gets a copy (snapshot) of these ticks when it is created; changing them later affects new batches only.
import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { COLORS } from '../theme';

export const RECIPE_TEST_GROUPS = [
  { key: 'PRE', label: 'Pre Sensory', when: 'Raw material sample, before Batching', basis: 420, grow: 2, tests: [
    { code: 'PRE_SENSORY', label: 'Cooking', hint: 'Taste, aroma, colour after cooking' },
    { code: 'PRE_SENSORY_MOISTURE', label: 'Moisture', hint: 'Same sample. Cooking is ticked with it', needs: 'PRE_SENSORY' },
  ] },
  { key: 'MOISTURE', label: 'Moisture Test', when: 'After Batching, before Filtering / Roasting', basis: 280, grow: 1, tests: [
    { code: 'POST_BATCH_MOISTURE', label: 'Moisture', hint: 'Every raw material of the batch' },
  ] },
  { key: 'POST', label: 'Post Sensory', when: 'After Blending, before Packing', basis: '100%', grow: 1, tests: [
    { code: 'POST_SENSORY', label: 'Cooking', hint: 'Taste, aroma, colour after cooking' },
    { code: 'POST_SENSORY_MOISTURE', label: 'Cooking sample moisture', hint: 'Entered in the Cooking test', needs: 'POST_SENSORY' },
    { code: 'MOISTURE', label: 'Powder moisture', hint: 'Blended powder' },
    { code: 'SIEVE', label: 'Sieve', hint: 'Mesh wise retained grams' },
    { code: 'BULK_DENSITY', label: 'Bulk Density', hint: 'BD value' },
    { code: 'COLOUR', label: 'ASTA Colour', hint: 'Colour value' },
    { code: 'HEAT', label: 'Heat', hint: 'Chilli' },
    { code: 'CURCUMIN', label: 'Curcumin', hint: 'Turmeric' },
    { code: 'PIPERINE', label: 'Piperine', hint: 'Pepper' },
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
      <Text style={s.sub}>Tick what must be done in each process. A batch keeps the tests it was created with.</Text>
      <View style={s.groups}>
      {RECIPE_TEST_GROUPS.map((g, i) => {
        const picked = g.tests.filter((t) => v[t.code]).length;
        const all = picked === g.tests.length;
        return (
        <View key={g.key} style={[s.group, { flexBasis: g.basis, flexGrow: g.grow }]}>
          <View style={s.gHead}>
            <View style={[s.no, picked > 0 && { backgroundColor: COLORS.primary }]}><Text style={[s.noT, picked > 0 && { color: '#fff' }]}>{i + 1}</Text></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.gT}>{g.label}</Text>
              <Text style={s.hint}>{g.when}</Text>
            </View>
            {g.tests.length > 1 && !disabled && !loading && (
              <Pressable hitSlop={8} accessibilityRole="button" onPress={() => onChange({ ...v, ...Object.fromEntries(g.tests.map((t) => [t.code, !all])) })}>
                <Text style={s.all}>{all ? 'Clear' : 'Select all'}</Text>
              </Pressable>
            )}
          </View>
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
        );
      })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 14, padding: 14, backgroundColor: '#fff', marginTop: 14 },
  title: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: COLORS.textSoft, marginLeft: 6 },
  count: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
  groups: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5, marginTop: 8 },
  group: { flexShrink: 1, margin: 5, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 12, backgroundColor: COLORS.surface2 },
  gHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  no: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.primarySoft, marginRight: 10 },
  noT: { fontSize: 13, fontWeight: '900', color: COLORS.primary },
  gT: { fontSize: 15, fontWeight: '800', color: COLORS.text },
  all: { fontSize: 12.5, fontWeight: '800', color: COLORS.primary, marginLeft: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  box: { flexGrow: 1, flexBasis: 180, flexDirection: 'row', alignItems: 'center', margin: 4, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, backgroundColor: '#fff' },
  boxOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  label: { fontSize: 13.5, fontWeight: '700', color: COLORS.text },
  hint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
});
