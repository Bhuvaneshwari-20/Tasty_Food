import React from 'react';
import { ScrollView, Pressable, View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../theme';

// options: [{ value, label, count? }]  -  single select. `children` = extra chips shown after the options.
// Ink pill = selected. Counts sit in a small capsule.
export default function FilterChips({ options, value, onChange, children, style }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.row} style={[s.scroll, style]}>
      {options.map((o) => {
        const on = value === o.value;
        return (
          <Pressable key={String(o.value)} onPress={() => onChange(o.value)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={({ hovered }) => [s.chip, on && s.on, !on && hovered && s.hover]}>
            <Text style={[s.text, on && { color: '#fff' }]}>{o.label}</Text>
            {o.count !== undefined && o.count !== null && (
              <View style={[s.count, on && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
                <Text style={[s.countText, on && { color: '#fff' }]}>{o.count}</Text>
              </View>
            )}
          </Pressable>
        );
      })}
      {children}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 0 },
  row: { paddingVertical: 6, alignItems: 'center' },
  chip: { flexDirection: 'row', alignItems: 'center', height: 34, borderRadius: 17, paddingHorizontal: 14, marginRight: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border },
  hover: { borderColor: '#CFC6BC', backgroundColor: COLORS.surface2 },
  on: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  text: { fontSize: 13, fontWeight: '600', color: COLORS.textSoft },
  count: { marginLeft: 7, minWidth: 20, height: 19, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.greyBg },
  countText: { fontSize: 11, fontWeight: '700', color: COLORS.grey, fontVariant: ['tabular-nums'] },
});
