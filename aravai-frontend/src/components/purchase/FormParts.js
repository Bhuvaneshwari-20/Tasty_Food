import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import { COLORS, FONT, VIEW, money } from '../../theme';

// One item of a purchase form (indent / quotation / PO / GRN line)
export function LineCard({ index, title, subtitle, onRemove, children, dim }) {
  return (
    <View style={[s.card, dim && { opacity: 0.55 }]}>
      <View style={s.head}>
        <View style={s.no}><Text style={s.noText}>{index + 1}</Text></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          {!!title && <Text style={s.title} numberOfLines={1}>{title}</Text>}
          {!!subtitle && <Text style={s.sub} numberOfLines={2}>{subtitle}</Text>}
        </View>
        {!!onRemove && (
          <Pressable onPress={onRemove} accessibilityLabel="Remove item" hitSlop={8} style={({ hovered }) => [s.remove, hovered && { backgroundColor: COLORS.dangerBg }]}>
            <MCI name="delete-outline" size={19} color={COLORS.danger} />
          </Pressable>
        )}
      </View>
      {children}
    </View>
  );
}

export function AddLineButton({ label = 'Add item', onPress }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ hovered }) => [s.add, hovered && { backgroundColor: COLORS.primarySoft }]}>
      <MCI name="plus-circle-outline" size={19} color={COLORS.primary} />
      <Text style={s.addText}>{label}</Text>
    </Pressable>
  );
}

// Sub total / GST / charges / grand total
export function TotalsBox({ rows }) {
  return (
    <View style={s.totals}>
      {rows.filter(Boolean).map((r, i) => (
        <View key={r.label} style={[s.tRow, r.grand && i > 0 && s.tGrand, i > 0 && !r.grand && { marginTop: 4 }]}>
          <Text style={[s.tLabel, r.grand && s.tGrandText]}>{r.label}</Text>
          <Text style={[s.tValue, r.grand && s.tGrandText, r.color && { color: r.color }]}>{r.text ?? money(r.value)}</Text>
        </View>
      ))}
    </View>
  );
}

// Segmented single choice (indent type, PO source, payment type)
export function Segmented({ options, value, onChange, disabled }) {
  return (
    <View style={s.seg}>
      {options.map((o) => {
        const on = o.value === value;
        const off = disabled || o.disabled;
        return (
          <Pressable key={o.value} disabled={off} onPress={() => onChange(o.value)} accessibilityRole="button" accessibilityState={{ selected: on, disabled: !!off }}
            style={({ hovered }) => [s.segBtn, on && s.segOn, !on && hovered && !off && { backgroundColor: COLORS.surface2, borderColor: '#CFC6BC' }, off && !on && { opacity: 0.45 }]}>
            {!!o.icon && <MCI name={o.icon} size={16} color={on ? '#fff' : COLORS.textSoft} style={{ marginRight: 6 }} />}
            <Text style={[s.segText, on && { color: '#fff' }]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Small outlined button for cards / table rows (View, Print, Receive ...).
// inRow: the button sits inside a pressable table row / card (a <button> may not contain another <button> on the web)
export function SmallBtn({ icon, label, color = COLORS.primary, onPress, inRow }) {
  return (
    <Pressable onPress={onPress} accessibilityRole={inRow ? undefined : 'button'} accessibilityLabel={label}
      style={({ hovered }) => [s.sBtn, { borderColor: color }, hovered && { backgroundColor: COLORS.surface2 }]}>
      <MCI name={icon} size={15} color={color} />
      <Text style={[s.sBtnText, { color }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

// Small label/value cell used in summaries
// onPress + action (optional): the whole box is a button, with the action written under the value
export function Figure({ label, value, color, onPress, action }) {
  const tint = color || VIEW.main;
  const box = [s.fig, { backgroundColor: `${tint}0F`, borderColor: `${tint}33` }];
  const inner = (
    <>
      <Text style={s.figLabel}>{label}</Text>
      <Text style={[s.figValue, color && { color }]} numberOfLines={1}>{value}</Text>
      {!!action && <Text style={{ fontSize: 12, fontWeight: '800', color: tint, marginTop: 4 }}>{action}</Text>}
    </>
  );
  if (onPress) return <Pressable onPress={onPress} accessibilityRole="button" style={({ hovered }) => [box, hovered && { backgroundColor: `${tint}22`, borderColor: tint }]}>{inner}</Pressable>;
  return <View style={box}>{inner}</View>;
}

const s = StyleSheet.create({
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, padding: 14, paddingBottom: 6, marginBottom: 12, backgroundColor: COLORS.surface2 },
  head: { flexDirection: 'row', alignItems: 'center', marginBottom: 10 },
  no: { width: 26, height: 26, borderRadius: 8, backgroundColor: '#fff', borderWidth: 1, borderColor: COLORS.border, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  noText: { color: COLORS.textSoft, fontWeight: '700', fontSize: 12.5, fontVariant: ['tabular-nums'] },
  title: { fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  sub: { fontSize: 12.5, color: COLORS.grey, fontWeight: '500', marginTop: 1 },
  remove: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  add: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', height: 44, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', borderColor: COLORS.primary100, backgroundColor: '#fff', marginBottom: 12 },
  addText: { color: COLORS.primary, fontWeight: '700', marginLeft: 8 },
  totals: { backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 14, marginTop: 6, marginBottom: 8 },
  tRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  tLabel: { color: COLORS.grey, fontWeight: '500', fontSize: 13.5 },
  tValue: { color: COLORS.text, fontWeight: '600', fontSize: 13.5, fontVariant: ['tabular-nums'] },
  tGrand: { borderTopWidth: 1, borderTopColor: COLORS.border, marginTop: 10, paddingTop: 10 },
  tGrandText: { fontFamily: FONT.display, fontSize: 16, fontWeight: '800', color: COLORS.text },
  seg: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  segBtn: { flexDirection: 'row', alignItems: 'center', height: 38, borderRadius: 10, paddingHorizontal: 14, marginRight: 8, marginBottom: 6, borderWidth: 1, borderColor: COLORS.border, backgroundColor: '#fff' },
  segOn: { backgroundColor: COLORS.text, borderColor: COLORS.text },
  segText: { fontWeight: '600', color: COLORS.textSoft, fontSize: 13.5 },
  sBtn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', height: 32, borderRadius: 8, borderWidth: 1, paddingHorizontal: 10, marginRight: 6, marginTop: 4, backgroundColor: COLORS.surface },
  sBtnText: { fontWeight: '700', fontSize: 12.5, marginLeft: 5 },
  fig: { flexGrow: 1, flexBasis: 130, backgroundColor: COLORS.surface2, borderWidth: 1, borderColor: COLORS.line, borderRadius: 12, padding: 12, margin: 4 },
  figLabel: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  figValue: { fontFamily: FONT.display, fontSize: 18, fontWeight: '800', color: COLORS.text, marginTop: 4, fontVariant: ['tabular-nums'] },
});
