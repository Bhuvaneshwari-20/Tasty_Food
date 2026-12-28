// "Excel Template" + "Upload Excel" side by side: the same two buttons in every lab popup and page (web only).
import React from 'react';
import { View, Platform } from 'react-native';
import { Button } from 'react-native-paper';

export default function ExcelBar({ onTemplate, onUpload, busy, style }) {
  if (Platform.OS !== 'web') return null;
  return (
    <View style={[{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, style]}>
      <Button mode="outlined" icon="file-excel-outline" loading={busy} disabled={busy} onPress={onTemplate}>Excel Template</Button>
      {!!onUpload && <Button mode="outlined" icon="upload" onPress={onUpload}>Upload Excel</Button>}
    </View>
  );
}
