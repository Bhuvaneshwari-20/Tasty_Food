import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import FadeIn from './FadeIn';
import Container from './Container';
import useLayout from '../hooks/useLayout';
import { COLORS, FONT, SHADOW, VIEW } from '../theme';

// Detail pages use the whole width, like the list pages. For a limit on every detail page put a smaller number here (it was 1100)
export const DETAIL_W = 4000;

export const Pill = ({ text, color, bg }) => (
  <View style={{ backgroundColor: bg, borderRadius: 7, paddingHorizontal: 9, paddingVertical: 3, marginRight: 6, marginBottom: 4, borderWidth: 1, borderColor: `${color}26` }}>
    <Text style={{ color, fontWeight: '700', fontSize: 11.5 }}>{text}</Text>
  </View>
);

export function ActionBtn({ icon, label, onPress, color = COLORS.primary, outline }) {
  const { isPhone } = useLayout();
  return (
    <Pressable onPress={onPress} accessibilityRole="button"
      style={({ hovered, pressed }) => [s.btn, isPhone ? s.btnPhone : { marginLeft: 8 },
        outline ? { borderColor: hovered ? color : COLORS.border, backgroundColor: hovered ? `${color}0D` : '#fff' } : { backgroundColor: color, borderColor: color },
        !outline && hovered && { opacity: 0.92 }, pressed && { transform: [{ scale: 0.98 }] }]}>
      <MCI name={icon} size={17} color={outline ? color : '#fff'} />
      <Text style={[s.btnText, { color: outline ? color : '#fff' }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// Header card of a detail page: tile, title/subtitle, status pills, action buttons (own row on phones).
export function DetailHeader({ color = COLORS.primary, tile, title, subtitle, pills, actions }) {
  const { isWide, isPhone, pad } = useLayout();
  return (
    <Container maxWidth={DETAIL_W}>
      <FadeIn style={[s.head, SHADOW.sm, { margin: pad, marginBottom: 14 }, isPhone && { marginTop: 12 }]}>
        <View style={[s.band, { backgroundColor: color }]} />
        <View style={[s.headBody, !isWide && { flexDirection: 'column', alignItems: 'stretch' }]}>
          <View style={s.left}>
            <View style={[s.tile, { backgroundColor: `${color}10`, borderColor: `${color}2E` }, isPhone && { width: 52, height: 52, borderRadius: 14 }]}>{tile}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.title, isPhone && { fontSize: 20 }]}>{title}</Text>
              {!!subtitle && <Text style={s.subtitle}>{subtitle}</Text>}
              {!!pills && <View style={s.pills}>{pills}</View>}
            </View>
          </View>
          {!!actions && <View style={[s.actions, !isWide && { marginTop: 14, justifyContent: 'flex-start' }]}>{actions}</View>}
        </View>
      </FadeIn>
    </Container>
  );
}

// Card of label/value rows (2-3 columns on wide screens)
export function InfoCard({ title, rows }) {
  const { isWide, width, pad } = useLayout();
  const cols = width >= 1700 ? 4 : width >= 1300 ? 3 : isWide ? 2 : 1;
  return (
    <Container maxWidth={DETAIL_W}>
      <FadeIn delay={80} style={[s.info, SHADOW.sm, { marginHorizontal: pad }]}>
        {!!title && <Text style={s.infoTitle}>{title}</Text>}
        <View style={s.grid}>
          {rows.map((r) => (
            <View key={r.label} style={[s.cell, { width: `${100 / cols}%` }]}>
              <Text style={s.cellLabel}>{r.label}</Text>
              <Text style={s.cellValue}>{r.value === 0 ? '0' : (r.value || '—')}</Text>
            </View>
          ))}
        </View>
      </FadeIn>
    </Container>
  );
}

const s = StyleSheet.create({
  head: { backgroundColor: '#fff', borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: COLORS.border },
  band: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 4 },
  headBody: { flexDirection: 'row', alignItems: 'center', padding: 20, paddingLeft: 22 },
  left: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 220 },
  tile: { width: 60, height: 60, borderRadius: 16, alignItems: 'center', justifyContent: 'center', marginRight: 16, borderWidth: 1 },
  title: { fontFamily: FONT.display, fontSize: 24, fontWeight: '800', color: COLORS.text, letterSpacing: -0.5 },
  subtitle: { color: COLORS.grey, fontWeight: '500', marginTop: 3, fontSize: 13.5 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 },
  actions: { flexShrink: 1, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', marginLeft: 12 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: 10, height: 40, paddingHorizontal: 14, marginBottom: 6 },
  btnPhone: { flexGrow: 1, marginRight: 8, minWidth: 130, height: 44 },
  btnText: { fontWeight: '700', marginLeft: 7, fontSize: 13.5 },
  info: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 14, padding: 20, borderWidth: 1, borderColor: COLORS.border },
  infoTitle: { fontSize: 12, fontWeight: '800', letterSpacing: 0.8, color: VIEW.main, marginBottom: 4, textTransform: 'uppercase' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { paddingVertical: 11, paddingRight: 16, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  cellLabel: { color: COLORS.grey, fontSize: 12.5, fontWeight: '500' },
  cellValue: { color: COLORS.text, fontSize: 14.5, fontWeight: '600', marginTop: 3 },
});
