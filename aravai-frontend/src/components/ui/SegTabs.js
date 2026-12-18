// Segmented tabs, same look as the "Existing product / New product" switch in Product & MRP.
// tabs: [{ key, label, icon?, dot?: 'ok' | 'warn' | 'danger' | 'grey', badge?: string|number, disabled?: bool }]
// Switching tabs only changes what is shown: the parent keeps every tab's values, so nothing typed is lost.
import React from 'react';
import { View, Pressable, ScrollView, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { COLORS } from '../../theme';

const DOT = { ok: COLORS.ok, warn: COLORS.warn, danger: COLORS.danger, grey: COLORS.greyLight };

export default function SegTabs({ tabs, value, onChange, scroll, style }) {
  const body = (
    <View style={[s.wrap, scroll && { alignSelf: 'flex-start' }, style]}>
      {tabs.map((t) => {
        const on = t.key === value;
        return (
          <Pressable key={t.key} disabled={t.disabled} onPress={() => onChange(t.key)} accessibilityRole="tab"
            accessibilityState={{ selected: on, disabled: !!t.disabled }}
            style={({ hovered }) => [s.tab, scroll ? { paddingHorizontal: 16 } : { flex: 1 }, on && s.on, !on && hovered && !t.disabled && { backgroundColor: COLORS.greyBg }, t.disabled && { opacity: 0.45 }]}>
            {!!t.icon && <MCI name={t.icon} size={16} color={on ? '#fff' : COLORS.textSoft} style={{ marginRight: 6 }} />}
            <Text style={[s.t, on && { color: '#fff' }]} numberOfLines={1}>{t.label}</Text>
            {t.badge != null && t.badge !== '' && (
              <View style={[s.badge, on && { backgroundColor: 'rgba(255,255,255,0.25)' }]}><Text style={[s.badgeT, on && { color: '#fff' }]}>{String(t.badge)}</Text></View>
            )}
            {!!t.dot && <View style={[s.dot, { backgroundColor: DOT[t.dot] || DOT.grey }, on && { borderColor: '#fff' }]} />}
            {t.disabled && <MCI name="lock-outline" size={13} color={COLORS.grey} style={{ marginLeft: 5 }} />}
          </Pressable>
        );
      })}
    </View>
  );
  return scroll ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>{body}</ScrollView> : <View style={{ marginBottom: 12 }}>{body}</View>;
}

const s = StyleSheet.create({
  wrap: { flexDirection: 'row', borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 3, backgroundColor: '#fff' },
  tab: { minHeight: 40, borderRadius: 9, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  on: { backgroundColor: COLORS.primary },
  t: { fontSize: 13.5, fontWeight: '800', color: COLORS.textSoft },
  badge: { marginLeft: 6, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center', backgroundColor: COLORS.greyBg },
  badgeT: { fontSize: 11.5, fontWeight: '800', color: COLORS.textSoft },
  dot: { width: 9, height: 9, borderRadius: 5, marginLeft: 7, borderWidth: 1.5, borderColor: 'transparent' },
});
