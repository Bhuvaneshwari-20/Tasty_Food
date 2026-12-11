import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS, FONT, money } from '../theme';
import { moneyOrDash, pctOrDash } from '../profit';

// Revenue / Cost / Profit / Margin of one section (normal sales, stall sales or combined), exactly as the API sent them.
//   fig    = { revenue, cost, profit, margin } from profit.figuresOf()  (null value -> "—")
//   labels = { revenue, cost, profit, margin }  e.g. 'Normal Sales Revenue'
//   columns = 2 (2x2 grid) | 4 (one row)      dark = on the dark combined card      large = bigger numbers (combined card)
export const DEFAULT_LABELS = { revenue: 'Sales Revenue', cost: 'Cost', profit: 'Profit', margin: 'Profit Margin' };

export default function ProfitFigures({ fig, labels = DEFAULT_LABELS, columns = 2, dark, large }) {
  const f = fig && !fig.noAccess ? fig : { revenue: null, cost: null, profit: null, margin: null };   // noAccess: the server left this side out
  const loss = f.profit !== null && f.profit < 0;
  const good = dark ? '#5FD3A0' : COLORS.ok;
  const bad = dark ? '#FF8A80' : COLORS.danger;
  const tone = f.profit === null ? (dark ? '#fff' : COLORS.text) : loss ? bad : good;
  const base = dark ? '#fff' : COLORS.text;
  const cells = [
    { key: 'revenue', value: moneyOrDash(money, f.revenue), color: base },
    { key: 'cost', value: moneyOrDash(money, f.cost), color: dark ? COLORS.accent : COLORS.accentDeep },
    { key: 'profit', value: moneyOrDash(money, f.profit), color: tone, strong: true },
    { key: 'margin', value: pctOrDash(f.margin), color: tone, strong: true },
  ];
  return (
    <View style={s.grid}>
      {cells.map((c) => (
        <View key={c.key} style={{ width: `${100 / columns}%`, paddingVertical: 8, paddingRight: 8 }}>
          <Text style={[s.label, dark && s.labelDark]} numberOfLines={2}>{(labels[c.key] || DEFAULT_LABELS[c.key])}</Text>
          <Text style={[s.value, c.strong && s.valueStrong, large && s.valueLarge, large && c.strong && s.valueLargeStrong, { color: c.color }]} numberOfLines={1} adjustsFontSizeToFit>{c.value}</Text>
        </View>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  label: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
  labelDark: { color: 'rgba(255,255,255,0.62)' },
  value: { fontFamily: FONT.display, fontSize: 18, fontWeight: '800', letterSpacing: -0.3, marginTop: 3, fontVariant: ['tabular-nums'] },
  valueStrong: { fontSize: 21 },
  valueLarge: { fontSize: 22 },
  valueLargeStrong: { fontSize: 28 },
});
