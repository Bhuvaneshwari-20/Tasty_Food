import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import useLayout from '../../hooks/useLayout';
import { COLORS } from '../../theme';

// Read-only table used by the purchase / sales detail screens.
//   columns: [{ key, label, width, flex, align: 'right', bold, render(row) -> string | node, color(row) }]
// Wide screens (and tablets): a clean table, columns share the width.
// Phones: every row becomes a small card - first column as the title, the rest as label / value pairs.
const blank = (v) => v === null || v === undefined || v === '';

// onRowPress(row) (optional) makes every row / card tappable.
export default function LinesTable({ columns, rows, empty = 'No items', footer, onRowPress }) {
  const { isPhone } = useLayout();
  const val = (c, r) => (c.render ? c.render(r) : r[c.key]);

  const text = (c, r, extra) => {
    const v = val(c, r);
    if (React.isValidElement(v)) return v;
    return (
      <Text style={[s.td, c.align === 'right' && s.num, c.bold && s.bold, c.color && { color: c.color(r) }, extra]} numberOfLines={3}>
        {blank(v) ? '—' : String(v)}
      </Text>
    );
  };

  if (isPhone) {
    const [first, ...rest] = columns;
    return (
      <View>
        {!rows.length && <View style={s.wrap}><Text style={s.empty}>{empty}</Text></View>}
        {rows.map((r, i) => (
          <Pressable key={r.id ?? i} style={s.card} disabled={!onRowPress} onPress={onRowPress ? () => onRowPress(r) : undefined}>
            <View style={s.cardHead}>
              <View style={s.no}><Text style={s.noText}>{i + 1}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>{text(first, r, s.cardTitle)}</View>
            </View>
            <View style={s.pairs}>
              {rest.map((c) => (
                <View key={c.key} style={s.pair}>
                  <Text style={s.pairLabel} numberOfLines={1}>{c.label}</Text>
                  <View style={{ marginTop: 2 }}>{text(c, r, { textAlign: 'left' })}</View>
                </View>
              ))}
            </View>
          </Pressable>
        ))}
        {!!footer && <View style={s.wrap}>{footer}</View>}
      </View>
    );
  }

  const cell = (c) => [s.cell, c.flex ? { flex: c.flex } : { width: c.width || 100 }, c.align === 'right' && { alignItems: 'flex-end' }];
  return (
    <View style={s.wrap}>
      <View style={[s.row, s.head]}>
        {columns.map((c) => (
          <View key={c.key} style={cell(c)}><Text style={[s.th, c.align === 'right' && { textAlign: 'right' }]} numberOfLines={2}>{c.label}</Text></View>
        ))}
      </View>
      {!rows.length && <Text style={s.empty}>{empty}</Text>}
      {rows.map((r, i) => (
        <Pressable key={r.id ?? i} disabled={!onRowPress} onPress={onRowPress ? () => onRowPress(r) : undefined}
          style={({ hovered }) => [s.row, s.line, onRowPress && hovered && { backgroundColor: COLORS.surface2 }]}>
          {columns.map((c) => <View key={c.key} style={cell(c)}>{text(c, r)}</View>)}
        </Pressable>
      ))}
      {footer}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, overflow: 'hidden', backgroundColor: '#fff' },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 },
  head: { backgroundColor: COLORS.surface2, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: COLORS.border },
  line: { paddingVertical: 11, borderTopWidth: 1, borderTopColor: COLORS.line },
  cell: { paddingHorizontal: 8, justifyContent: 'center', minWidth: 0 },
  th: { fontSize: 11.5, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.5, textTransform: 'uppercase' },
  td: { fontSize: 13.5, color: COLORS.textSoft, fontWeight: '500' },
  num: { textAlign: 'right', fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '700', color: COLORS.text },
  empty: { padding: 18, textAlign: 'center', color: COLORS.grey },
  // phone cards
  card: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, backgroundColor: '#fff', padding: 12, marginBottom: 8 },
  cardHead: { flexDirection: 'row', alignItems: 'center' },
  no: { width: 24, height: 24, borderRadius: 7, backgroundColor: COLORS.greyBg, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  noText: { fontSize: 12, fontWeight: '700', color: COLORS.grey },
  cardTitle: { fontSize: 14.5, fontWeight: '700', color: COLORS.text },
  pairs: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.line },
  pair: { width: '50%', paddingVertical: 4, paddingRight: 8 },
  pairLabel: { fontSize: 11, fontWeight: '700', color: COLORS.grey, letterSpacing: 0.4, textTransform: 'uppercase' },
});
