import React from 'react';
import { View } from 'react-native';
import { TextInput, HelperText } from 'react-native-paper';
import { COLORS } from '../theme';

// Shared input look (also used by SelectField / DateField so every field matches)
export const FIELD = {
  outlineColor: COLORS.border,
  activeOutlineColor: COLORS.primary,
  outlineStyle: { borderRadius: 10, borderWidth: 1 },
  textColor: COLORS.text,
};

// numeric = decimal keyboard (digits and one dot only); digits = integer keyboard (digits only)
export default function FormField({ label, value, onChangeText, error, numeric, digits, multiline, hint, style, ...rest }) {
  const handle = (t) => {
    if (numeric) {
      let x = t.replace(/[^0-9.]/g, '');
      const i = x.indexOf('.');
      if (i !== -1) x = x.slice(0, i + 1) + x.slice(i + 1).replace(/\./g, '');
      return onChangeText(x);
    }
    if (digits) return onChangeText(t.replace(/[^0-9]/g, ''));
    return onChangeText(t);
  };
  return (
    <View style={{ marginBottom: 2 }}>
      <TextInput mode="outlined" label={label} value={value} onChangeText={handle} error={!!error}
        keyboardType={numeric ? 'decimal-pad' : digits ? 'number-pad' : 'default'}
        multiline={multiline} numberOfLines={multiline ? 3 : 1}
        {...FIELD}
        style={[{ backgroundColor: '#fff', minHeight: multiline ? 90 : 52, fontSize: 15 }, style]} {...rest} />
      <HelperText type={error ? 'error' : 'info'} visible={!!(error || hint)} style={{ color: error ? COLORS.danger : COLORS.grey }}>{error || hint}</HelperText>
    </View>
  );
}
