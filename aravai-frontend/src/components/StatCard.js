import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import PressableScale from './PressableScale';
import { COLORS, FONT, SHADOW } from '../theme';

// KPI tile. `active` = selected filter (coloured ring). compact = small tile for phones.
export default function StatCard({ icon, color = COLORS.primary, value, label, hint, onPress, active, compact }) {
  return (
    <PressableScale onPress={onPress} disabled={!onPress} to={0.98} containerStyle={{ flex: 1 }}
      style={[s.card, SHADOW.sm, compact && s.cardC, active && { borderColor: color, backgroundColor: `${color}0A` }]}>
      <View style={[s.top]}>
        <Text style={s.label} numberOfLines={1}>{label}</Text>
        <View style={[s.icon, { backgroundColor: `${color}14` }, compact && s.iconC]}>
          <MCI name={icon} size={compact ? 16 : 18} color={color} />
        </View>
      </View>
      <Text style={[s.value, compact && { fontSize: 21 }]} numberOfLines={1}>{value === undefined || value === null ? '–' : value}</Text>
      {!!hint && <Text style={[s.hint, { color }]} numberOfLines={1}>{hint}</Text>}
    </PressableScale>
  );
}

const s = StyleSheet.create({
  card: { flex: 1, borderRadius: 14, padding: 16, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  cardC: { padding: 12, borderRadius: 14 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  icon: { width: 32, height: 32, borderRadius: 9, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  iconC: { width: 28, height: 28, borderRadius: 8 },
  label: { flex: 1, fontSize: 12.5, fontWeight: '600', color: COLORS.grey },
  value: { fontFamily: FONT.display, fontSize: 26, fontWeight: '800', color: COLORS.text, letterSpacing: -0.6, marginTop: 8, fontVariant: ['tabular-nums'] },
  hint: { fontSize: 12, fontWeight: '600', marginTop: 3 },
});
