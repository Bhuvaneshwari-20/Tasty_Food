// Small pieces shared by the New Pre Sensory Plan page and the saved plan page, so both look the same.
import React from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import LabField from './LabField';
import { labStyles as L } from './PurchaseTests';
import { COLORS } from '../../theme';

const OPT = [['PASS', 'Pass', 'check-circle', COLORS.ok, COLORS.okBg], ['FAIL', 'Fail', 'close-circle', COLORS.danger, COLORS.dangerBg]];

// Pass / Fail of one test. Tapping the chosen one again clears it (= not finished yet).
export function PassFail({ value, onChange, disabled, name, compact }) {
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[L.lab, compact && { fontSize: 12, marginBottom: 4 }]}>Result</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {OPT.map(([key, text, icon, fg, bg]) => {
          const on = value === key;
          return (
            <Pressable key={key} disabled={disabled} onPress={() => onChange(on ? 'PENDING' : key)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={`${text} ${name}`}
              style={({ hovered }) => [s.chip, compact && { height: 42, width: 80 }, hovered && !on && !disabled && { borderColor: fg }, on && { backgroundColor: bg, borderColor: fg }]}>
              <MCI name={icon} size={compact ? 16 : 19} color={on ? fg : COLORS.greyLight} />
              <Text style={[s.chipT, compact && { fontSize: 13 }, on && { color: fg }]}>{text}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

// one material: its name on the left, its boxes on the right (below each other on a phone)
export function MatLine({ name, sub, state, last, isPhone, error, children, compact }) {
  const color = state === 'PASS' ? COLORS.ok : state === 'FAIL' ? COLORS.danger : null;
  return (
    <View style={[s.line, isPhone && { flexDirection: 'column', alignItems: 'stretch' }, last && { borderBottomWidth: 0 }]}>
      <View style={[s.nameBox, compact && { minHeight: 42, marginTop: 20 }, isPhone && { width: '100%', marginBottom: 12 }]}>
        <View style={[s.av, !!color && { backgroundColor: color }]}>
          {color ? <MCI name={state === 'PASS' ? 'check' : 'close'} size={18} color="#fff" /> : <Text style={s.avT}>{String(name).trim().charAt(0).toUpperCase()}</Text>}
        </View>
        <View style={{ flex: 1, minWidth: 0, marginLeft: 10 }}>
          <Text style={[s.name, compact && { fontSize: 13.5 }]} numberOfLines={2}>{name}</Text>
          {!!sub && <Text style={[s.sub, compact && { fontSize: 11.5 }]}>{sub}</Text>}
        </View>
      </View>
      <View style={!isPhone && { flex: 1, minWidth: 0 }}>
        <View style={!isPhone && { flexDirection: 'row', flexWrap: 'wrap', columnGap: 12 }}>{children}</View>
        {!!error && <Text style={s.err}>{error}</Text>}
      </View>
    </View>
  );
}

export function CookBox({ name, value, onChange, isPhone, editable = true, compact }) {
  return (
    <LabField compact={compact} label="Taste, aroma, colour, texture after cooking" multiline value={value || ''} maxLength={500} accessibilityLabel={`Cooking observations of ${name}`}
      onChangeText={onChange} editable={editable} style={!isPhone && { flexGrow: 1, flexShrink: 1, flexBasis: 260 }} />
  );
}

// the three weights and the moisture worked out from them. value: { tare_g, raw_g, dried_g }, set(key)(text)
export function MoistBoxes({ name, value, set, pct, isPhone, editable = true, compact }) {
  const box = (label, hint, key) => (
    <LabField compact={compact} label={label} hint={hint} unit="g" numeric value={String(value[key] ?? '')} onChangeText={set(key)} editable={editable} accessibilityLabel={`${label} of ${name}`}
      style={!isPhone && { flexGrow: 1, flexShrink: 1, flexBasis: 138 }} />
  );
  return (
    <>
      {box('Dish + raw material', 'Tare, before drying', 'tare_g')}
      {box('Raw material alone', 'Only the sample', 'raw_g')}
      {box('Dish + dried material', 'Tare, after drying', 'dried_g')}
      <View style={[{ marginBottom: 14 }, !isPhone && { width: 104 }]}>
        <Text style={[L.lab, compact && { fontSize: 12, marginBottom: 4 }]}>Moisture</Text>
        <View style={[s.pctBox, compact && { height: 42 }, pct != null && { backgroundColor: COLORS.okBg, borderColor: '#BFE6D2' }]}><Text style={[s.pct, compact && { fontSize: 14.5 }, pct == null && { color: COLORS.grey }]}>{pct != null ? `${pct} %` : '-'}</Text></View>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  chip: { width: 90, height: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: '#fff' },
  chipT: { marginLeft: 6, fontSize: 15, fontWeight: '800', color: COLORS.grey },
  line: { flexDirection: 'row', alignItems: 'flex-start', paddingTop: 14, borderBottomWidth: 1, borderBottomColor: COLORS.line },
  nameBox: { width: 190, flexDirection: 'row', alignItems: 'center', paddingRight: 12, minHeight: 52, marginTop: 24 },
  av: { width: 34, height: 34, borderRadius: 17, backgroundColor: COLORS.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avT: { fontSize: 15, fontWeight: '900', color: COLORS.primary },
  name: { fontSize: 15.5, fontWeight: '800', color: COLORS.text },
  sub: { fontSize: 12.5, fontWeight: '600', color: COLORS.grey, marginTop: 1 },
  err: { fontSize: 12.5, fontWeight: '700', color: COLORS.danger, marginBottom: 12 },
  pctBox: { height: 52, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, backgroundColor: COLORS.surface2, alignItems: 'center', justifyContent: 'center' },
  pct: { fontSize: 18, fontWeight: '900', color: COLORS.ok },
});
