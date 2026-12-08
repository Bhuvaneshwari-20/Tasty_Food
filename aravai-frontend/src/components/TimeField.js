import React, { useEffect, useRef, useState } from 'react';
import { Platform, View, Pressable, StyleSheet } from 'react-native';
import { Text, HelperText } from 'react-native-paper';
import FormField from './FormField';
import { COLORS, FONT, RADIUS } from '../theme';
import { useTimeFmt, setUses12h, split12, join12 } from '../timeFormat';

// Time picker for HH:MM. Drop-in replacement for the old typed time boxes:
//   <TimeField label="Start time *" value={f.start} onChangeText={set('start')} error={errors.start} />
// Web build : the browser's own clock picker (it follows the computer's 12 / 24 hour setting by itself).
// Phone     : 24-hour box (HH:MM, e.g. 20:30) OR 12-hour box (hh:mm + AM / PM). A small link switches between them; the choice is remembered.
// The value is always '' or 'HH:MM' (24-hour), exactly what the forms and the server already expect.
const mask24 = (t) => {
  let d = String(t || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (d.length && d[0] > '2') d = `0${d}`.slice(0, 4);             // 8 -> 08 (an hour cannot start with 3..9)
  return d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d;
};
const mask12 = (t) => {
  const d = String(t || '').replace(/[^0-9]/g, '').slice(0, 4);
  if (d.length <= 1) return d;
  const one = d[0] > '1';                                            // 8 -> hour is one digit; 08 / 12 -> two digits
  const h = one ? d[0] : d.slice(0, 2);
  const m = one ? d.slice(1) : d.slice(2);
  return m ? `${h}:${m}` : h;
};

function PhoneTime({ label, value, onChangeText, error: errorProp, hint, disabled }) {
  const is12 = useTimeFmt();
  const [text, setText] = useState('');
  const [ap, setAp] = useState('AM');
  const sent = useRef(null);   // the last value this box reported itself; anything else is a change from outside
  const emit = (v) => { sent.current = v; onChangeText(v); };

  // The value changed from OUTSIDE (default time, edit form, or a form reset to '') -> show it in 12-hour form.
  // While the user is typing, an incomplete time is reported as '' by this box itself: that must not wipe what is typed.
  useEffect(() => {
    if (!is12) return;
    const v = value || '';
    if (sent.current !== null && v === sent.current) return;
    sent.current = null;
    if (v) { const p = split12(v); setText(p.text); setAp(p.ap); }
    else { setText(''); setAp('AM'); }            // reset: the stale text is cleared too
  }, [value, is12]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!is12) {
    return (
      <View>
        <FormField label={label} value={value || ''} onChangeText={(t) => onChangeText(mask24(t))} error={errorProp} hint={hint || 'HH:MM, e.g. 20:30 (24-hour)'} maxLength={5} editable={!disabled} />
        <Pressable onPress={() => setUses12h(true)} hitSlop={6} style={s.switch}><Text style={s.switchText}>Use 12-hour time (AM / PM)</Text></Pressable>
      </View>
    );
  }
  const bad = text && !join12(text, ap) ? 'Enter a time like 08:30' : undefined;
  return (
    <View>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <FormField label={label} value={text} onChangeText={(t) => { const m = mask12(t); setText(m); emit(join12(m, ap)); }}
            error={errorProp || bad} hint={hint || 'hh:mm, e.g. 08:30'} maxLength={5} editable={!disabled} />
        </View>
        <View style={s.ap}>
          {['AM', 'PM'].map((a) => (
            <Pressable key={a} disabled={disabled} onPress={() => { setAp(a); emit(join12(text, a)); }} accessibilityRole="button" accessibilityState={{ selected: ap === a }}
              style={[s.apBtn, ap === a && s.apOn]}>
              <Text style={[s.apText, ap === a && s.apTextOn]}>{a}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <Pressable onPress={() => setUses12h(false)} hitSlop={6} style={s.switch}><Text style={s.switchText}>Use 24-hour time (e.g. 20:30)</Text></Pressable>
    </View>
  );
}

export default function TimeField({ label, value, onChangeText, error: errorProp, hint, disabled, min }) {
  // optional: pass min={startTime} on an End time box -> an end time that is not after it is flagged straight away
  const error = errorProp || (min && value && value <= min ? 'End time must be after start time' : undefined);
  if (Platform.OS !== 'web') return <PhoneTime label={label} value={value} onChangeText={onChangeText} error={error} hint={hint} disabled={disabled} />;
  return (
    <View style={{ marginBottom: 4 }}>
      <View style={{ position: 'relative' }}>
        <Text style={{ position: 'absolute', top: -8, left: 14, zIndex: 2, backgroundColor: COLORS.surface, paddingHorizontal: 4, fontSize: 12, color: error ? COLORS.danger : COLORS.grey }}>{label}</Text>
        {React.createElement('input', {
          type: 'time', step: 60, value: value || '', disabled: !!disabled, min: min || undefined,
          onChange: (e) => onChangeText(e.target.value || ''),
          style: {
            width: '100%', height: 52, boxSizing: 'border-box', padding: '0 14px', fontSize: 15, fontFamily: FONT.body,
            color: COLORS.text, backgroundColor: COLORS.surface, borderRadius: 10, outline: 'none',
            border: `1px solid ${error ? COLORS.danger : COLORS.border}`,
          },
        })}
      </View>
      <HelperText type={error ? 'error' : 'info'} visible={!!(error || hint)}>{error || hint}</HelperText>
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start' },
  ap: { flexDirection: 'row', marginLeft: 8, marginTop: 6, height: 52, borderRadius: 10, borderWidth: 1, borderColor: COLORS.border, overflow: 'hidden', backgroundColor: COLORS.surface },
  apBtn: { width: 48, alignItems: 'center', justifyContent: 'center' },
  apOn: { backgroundColor: COLORS.primary },
  apText: { fontSize: 14, fontWeight: '800', color: COLORS.textSoft },
  apTextOn: { color: COLORS.surface },
  switch: { alignSelf: 'flex-start', paddingVertical: 4, marginBottom: 4, borderRadius: RADIUS.xs },
  switchText: { color: COLORS.primary, fontSize: 12.5, fontWeight: '800' },
});
