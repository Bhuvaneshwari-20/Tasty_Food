import React from 'react';
import { View, Platform } from 'react-native';
import { Text, Button } from 'react-native-paper';
import * as DocumentPicker from 'expo-document-picker';
import api from '../api';
import { COLORS } from '../theme';

// value = the picked file (PDF or image) or null. Nothing is uploaded until uploadDoc() is called.
export default function FilePickField({ label, value, onChange, types = ['application/pdf', 'image/jpeg', 'image/png'] }) {
  const pick = async () => {
       const r = await DocumentPicker.getDocumentAsync({ type: types });
    if (!r.canceled && r.assets?.length) onChange(r.assets[0]);
  };
  return (
    <View style={{ marginBottom: 14, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 10, flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ fontSize: 12.5, fontWeight: '700', color: COLORS.grey }}>{label}</Text>
        <Text style={{ fontSize: 13.5, marginTop: 2, color: value ? COLORS.text : COLORS.grey }} numberOfLines={1}>
          {value ? value.name : 'No file selected'}
        </Text>
      </View>
      {!!value && <Button compact textColor={COLORS.danger} onPress={() => onChange(null)}>Remove</Button>}
      <Button compact mode="outlined" icon="paperclip" textColor={COLORS.primary} style={{ borderRadius: 10 }} onPress={pick}>
        {value ? 'Change' : 'Upload'}
      </Button>
    </View>
  );
}

export async function uploadDoc(type, id, file, extra = {}) {
  const fd = new FormData();
  Object.entries(extra).forEach(([k, v]) => fd.append(k, v));
if (Platform.OS === 'web') fd.append('file', file.file || await (await fetch(file.uri)).blob(), file.name);
  else fd.append('file', { uri: file.uri, name: file.name, type: file.mimeType || 'application/octet-stream' });
  await api.post(`/purchase-docs/${type}/${id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60000 });
}