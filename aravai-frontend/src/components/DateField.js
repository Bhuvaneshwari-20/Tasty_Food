import React from 'react';
import { View, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import FormField from './FormField';
import { COLORS } from '../theme';

// value / onChangeText / min / max are all 'YYYY-MM-DD' strings.
// Web: browser calendar picker. Phone app: typed input (same as before).
// floating = label sits on the border, so the box lines up with a text field beside it
export default function DateField({ label, value, onChangeText, error, min, max, floating }) {
  if (Platform.OS !== 'web') {
    return <FormField label={`${label} (YYYY-MM-DD)`} value={value} onChangeText={onChangeText} error={error} maxLength={10} />;
  }

  return (
    <View style={floating ? { marginTop: 6, marginBottom: 26 } : { marginBottom: 12 }}>
      <Text style={floating
        ? { position: 'absolute', top: -8, left: 10, zIndex: 1, paddingHorizontal: 4, backgroundColor: COLORS.surface, fontSize: 12, color: COLORS.grey }
        : { fontSize: 13, fontWeight: '700', color: COLORS.grey, marginBottom: 6 }}>{label}</Text>
      {React.createElement('input', {
        type: 'date',
        value: value || '',
        min: min || undefined,
        max: max || undefined,
        'aria-label': label,
        onChange: (e) => onChangeText(e.target.value),
        onClick: (e) => { try { e.target.showPicker(); } catch (x) { /* older browser */ } },
        style: {
          width: '100%', height: floating ? 52 : 50, boxSizing: 'border-box', padding: '0 14px', borderRadius: floating ? 10 : 12,
          border: `1px solid ${error ? COLORS.danger : COLORS.border}`, backgroundColor: COLORS.surface,
          color: COLORS.text, fontSize: 15, fontFamily: 'inherit', outlineColor: COLORS.primary,
        },
      })}
      {!!error && <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '600', marginTop: 4 }}>{error}</Text>}
    </View>
  );
}