import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Badge from './Badge';
import useLayout from '../hooks/useLayout';
import { COLORS, FONT, VIEW } from '../theme';

// Parts shared by every read-only "view" popup / detail page. All colours come from VIEW in theme.js.

// coloured bar behind a table header
export const GradBar = ({ style, children }) => (
  <LinearGradient colors={VIEW.grad} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={style}>{children}</LinearGradient>
);

// small coloured heading above a table
export const ViewLabel = ({ text, icon, style }) => (
  <View style={[s.label, style]}>
    {!!icon && <MCI name={icon} size={15} color={VIEW.main} style={{ marginRight: 6 }} />}
    <Text style={s.labelText}>{text}</Text>
  </View>
);

// number card, tinted with its own colour
export const ViewTile = ({ label, value, color = VIEW.main }) => (
  <View style={[s.tile, { backgroundColor: `${color}0F`, borderColor: `${color}33` }]}>
    <Text style={s.tileLabel} numberOfLines={1}>{label}</Text>
    <Text style={[s.tileValue, { color }]} numberOfLines={1}>{value}</Text>
  </View>
);
export const ViewTiles = ({ children }) => <View style={s.tiles}>{children}</View>;

// outlined card with a heading and label / value lines
export const ViewSection = ({ title, icon, children }) => (
  <View style={s.section}>
    <ViewLabel text={title} icon={icon} style={s.sectionHead} />
    <View style={s.grid}>{children}</View>
  </View>
);

// label on the left, value beside it. status = shown as a coloured pill (tone of Badge)
export function ViewField({ label, value, color, bold, wide, status }) {
  const { isPhone, width } = useLayout();
  const cols = isPhone || wide ? 1 : width >= 1180 ? 3 : 2;   // 3 beside each other in an XL popup
  return (
    <View style={[s.field, { width: `${100 / cols}%` }]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <View style={{ flex: 1, minWidth: 0 }}>
        {status ? <Badge tone={status} text={String(value)} dot={false} />
          : <Text style={[s.fieldValue, bold && { fontWeight: '800' }, color && { color }]}>{value === 0 ? '0' : (value || '—')}</Text>}
      </View>
    </View>
  );
}

// [[label, value], ...] under each other; empty values are left out
export const ViewLines = ({ rows }) => {
  const list = rows.filter(([, v]) => v);
  return !list.length ? null : <View style={s.lines}>{list.map(([k, v]) => <ViewField key={k} label={k} value={v} wide />)}</View>;
};

// footer button: soft colour with coloured text
const BTN = { main: [VIEW.main, VIEW.soft], pdf: [COLORS.danger, COLORS.dangerBg], plain: [COLORS.textSoft, COLORS.greyBg] };
export function ViewBtn({ icon, label, onPress, tone = 'main', disabled }) {
  const [fg, bg] = BTN[tone];
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
      style={({ hovered, pressed }) => [s.btn, { backgroundColor: bg, borderColor: hovered ? fg : bg }, pressed && { opacity: 0.8 }, disabled && { opacity: 0.45 }]}>
      {!!icon && <MCI name={icon} size={17} color={fg} style={{ marginRight: 7 }} />}
      <Text style={{ color: fg, fontSize: 14, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}

const s = StyleSheet.create({
  label: { flexDirection: 'row', alignItems: 'center', marginTop: 18, marginBottom: 8 },
  labelText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.7, color: VIEW.main, textTransform: 'uppercase' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, marginBottom: 8 },
  tile: { flexGrow: 1, flexBasis: 130, margin: 4, paddingVertical: 13, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1 },
  tileLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: COLORS.grey, textTransform: 'uppercase' },
  tileValue: { fontFamily: FONT.display, fontSize: 22, fontWeight: '800', marginTop: 3, fontVariant: ['tabular-nums'] },
  section: { borderWidth: 1, borderColor: VIEW.border, borderRadius: 14, backgroundColor: '#fff', marginBottom: 12, overflow: 'hidden' },
  sectionHead: { marginTop: 0, marginBottom: 0, paddingHorizontal: 14, paddingVertical: 9, backgroundColor: VIEW.soft },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14, paddingVertical: 6 },
  field: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: 8, paddingRight: 14 },
  fieldLabel: { width: 126, marginRight: 12, fontSize: 14, lineHeight: 20, fontWeight: '600', color: COLORS.grey },
  fieldValue: { fontSize: 15, lineHeight: 20, fontWeight: '600', color: COLORS.text },
  lines: { marginTop: 10 },
  btn: { flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: 15, borderRadius: 10, borderWidth: 1, marginLeft: 8, marginVertical: 3 },
});
