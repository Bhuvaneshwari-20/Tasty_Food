import React, { useState } from 'react';
import { View, TextInput, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { COLORS } from '../../theme';

// One reading of a lab test: name on top, a big box to type in, the unit inside the box. numeric = digits and one dot only (same rule as FormField).
export default function LabField({ label, hint, unit, value, onChangeText, editable = true, numeric, style, compact, ...rest }) {
  const [focus, setFocus] = useState(false);
  const handle = (t) => {
    if (!numeric) return onChangeText(t);
    let x = t.replace(/[^0-9.]/g, '');
    const i = x.indexOf('.');
    if (i !== -1) x = x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, '');
    return onChangeText(x);
  };
  return (
    <View style={[s.wrap, style]}>
      <Text style={[s.label, compact && { fontSize: 12, marginBottom: 4 }]}>{label}</Text>
      <View style={[s.box, compact && { height: 42 }, !editable && { backgroundColor: COLORS.surface2 }, focus && editable && { borderColor: COLORS.primary }]}>
        <TextInput value={value} onChangeText={handle} onFocus={() => setFocus(true)} onBlur={() => setFocus(false)} editable={editable} keyboardType={numeric ? 'decimal-pad' : 'default'} accessibilityLabel={label}
          placeholder={numeric && editable ? '0' : undefined} placeholderTextColor={COLORS.greyLight} selectTextOnFocus={!!numeric} style={[s.input, rest.multiline && s.text, compact && { fontSize: rest.multiline ? 13 : 14.5 }, compact && rest.multiline && { paddingTop: 11 }]} {...rest} />
        {!!unit && <Text style={[s.unit, compact && { fontSize: 12 }]}>{unit}</Text>}
      </View>
      {!!hint && <Text style={[s.hint, compact && { fontSize: 11 }]}>{hint}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginBottom: 14 },
  label: { fontSize: 13.5, fontWeight: '700', color: COLORS.textSoft, marginBottom: 6 },
  box: { flexDirection: 'row', alignItems: 'center', height: 52, borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, backgroundColor: '#fff', paddingRight: 14, overflow: 'hidden' },
  input: { flex: 1, minWidth: 0, height: '100%', paddingHorizontal: 14, fontSize: 18, fontWeight: '700', color: COLORS.text, outlineStyle: 'none' },
  text: { paddingTop: 15, fontSize: 15, fontWeight: '500' },
  unit: { fontSize: 14, fontWeight: '700', color: COLORS.grey },
  hint: { fontSize: 12, fontWeight: '500', color: COLORS.grey, marginTop: 4 },
});
