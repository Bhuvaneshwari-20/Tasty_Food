import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../theme';

export const TONES = {
  ok: { fg: COLORS.ok, bg: COLORS.okBg, bd: '#BFE6D2' },
  danger: { fg: COLORS.danger, bg: COLORS.dangerBg, bd: '#F5C9C3' },
  grey: { fg: COLORS.grey, bg: COLORS.greyBg, bd: '#E2DCD5' },
  warn: { fg: COLORS.warn, bg: COLORS.warnBg, bd: '#F6D7A8' },
  primary: { fg: COLORS.primary, bg: COLORS.primarySoft, bd: COLORS.primary100 },
  green: { fg: COLORS.green, bg: COLORS.greenBg, bd: '#C2E2D7' },
  info: { fg: COLORS.info, bg: COLORS.infoBg, bd: '#C9D8F8' },
  accent: { fg: COLORS.accentDeep, bg: COLORS.accentSoft, bd: '#F3DCA6' },
};

// Status pill with a coloured dot:  <Badge tone="ok" text="Active" />
export default function Badge({ tone = 'grey', text, dot = true, style }) {
  const t = TONES[tone] || TONES.grey;
  return (
    <View style={[s.pill, { backgroundColor: t.bg, borderColor: t.bd }, style]}>
      {dot && <View style={[s.dot, { backgroundColor: t.fg }]} />}
      <Text style={[s.text, { color: t.fg }]} numberOfLines={1}>{text}</Text>
    </View>
  );
}

const s = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', maxWidth: '100%', borderRadius: 7, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2.5 },
  dot: { width: 6, height: 6, borderRadius: 3, marginRight: 6 },
  text: { fontSize: 11.5, fontWeight: '700', flexShrink: 1 },
});
