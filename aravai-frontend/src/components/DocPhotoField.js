import React, { useState } from 'react';
import { View, Image, StyleSheet, Platform } from 'react-native';
import { Text, Button } from 'react-native-paper';
import { ErrorBox } from './FormBits';
import { COLORS } from '../theme';

// One photo of a paper document (signed delivery copy, e-Way Bill): take it with the camera or choose it from the gallery / computer.
// value = { uri } or null. Nothing is uploaded here - the form uploads it when it is saved.
export default function DocPhotoField({ label, value, onChange, disabled, hint }) {
  const [err, setErr] = useState('');
  const pick = async (camera) => {
    setErr('');
    try {
      const ImagePicker = require('expo-image-picker'); // eslint-disable-line global-require
      if (camera && Platform.OS !== 'web') {
        const p = await ImagePicker.requestCameraPermissionsAsync();
        if (!p.granted) { setErr('Allow the camera in the phone settings to take a photo.'); return; }
      }
      const opt = { quality: 0.8, allowsEditing: false, exif: false, base64: false };
      const r = camera ? await ImagePicker.launchCameraAsync(opt) : await ImagePicker.launchImageLibraryAsync(opt);
      if (!r.canceled && r.assets && r.assets.length) onChange({ uri: r.assets[0].uri });
    } catch (e) { setErr('Could not open the photo. Please try again.'); }
  };
  return (
    <View style={{ marginBottom: 12 }}>
      <Text style={s.label}>{label}</Text>
      {!!value && <Image source={{ uri: value.uri }} style={s.img} resizeMode="contain" accessibilityLabel={label} />}
      <View style={s.row}>
        <Button compact mode="outlined" icon="camera" disabled={disabled} textColor={COLORS.primary} style={s.btn} onPress={() => pick(true)}>{value ? 'Retake' : 'Take photo'}</Button>
        <Button compact mode="outlined" icon="image-outline" disabled={disabled} textColor={COLORS.textSoft} style={s.btn} onPress={() => pick(false)}>Choose file</Button>
        {!!value && <Button compact icon="close" disabled={disabled} textColor={COLORS.danger} onPress={() => onChange(null)}>Remove</Button>}
      </View>
      {!!hint && <Text style={s.hint}>{hint}</Text>}
      <ErrorBox text={err} />
    </View>
  );
}

const s = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '700', color: COLORS.grey, marginBottom: 6 },
  img: { width: '100%', height: 220, borderRadius: 12, backgroundColor: COLORS.greyBg, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  btn: { borderRadius: 10, borderColor: COLORS.border, marginRight: 8, marginBottom: 6 },
  hint: { fontSize: 12, fontWeight: '600', color: COLORS.grey },
});
