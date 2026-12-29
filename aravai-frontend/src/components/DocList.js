import React, { useEffect, useState } from 'react';
import { View, Linking } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { getToken } from '../api';
import { API_URL } from '../config';
import { COLORS } from '../theme';

// the uploaded files of one record, each opens in a new tab
export default function DocList({ type, id, title = 'Uploaded files' }) {
  const [docs, setDocs] = useState([]);
  useEffect(() => {
    setDocs([]);
    if (id) api.get(`/purchase-docs/${type}/${id}`).then((r) => setDocs(r.data.data)).catch(() => {});
  }, [type, id]);
  return (
    <View style={{ marginVertical: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.grey, marginBottom: 6 }}>{title}</Text>
      {!docs.length && <Text style={{ color: COLORS.grey }}>No file uploaded</Text>}
      {docs.map((d) => (
        <Button key={d.id} compact icon="eye-outline" mode="outlined" textColor={COLORS.primary} style={{ alignSelf: 'flex-start', marginBottom: 6 }}
          onPress={() => Linking.openURL(`${API_URL}/purchase-docs/file/${d.id}?token=${encodeURIComponent(getToken() || '')}`)}>
          {d.original_name || 'View file'}
        </Button>
      ))}
    </View>
  );
}