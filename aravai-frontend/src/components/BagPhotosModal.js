import React, { useEffect, useState } from 'react';
import { View, ScrollView, Image } from 'react-native';
import { Text, Button, ActivityIndicator } from 'react-native-paper';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { COLORS, fmt } from '../theme';

// Supervisor check: typed weight next to the photo of the scale, for every bundled bag of one entry.
export default function BagPhotosModal({ visible, onDismiss, entry }) {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!visible || !entry) return;
    setItems([]); setErr(''); setLoading(true);
    api.get(`/bundling/${entry.id}/bags`)
      .then((r) => setItems(r.data.data.items || []))
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setLoading(false));
  }, [visible, entry]);

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} icon="image" maxWidth={680}
      title="Bag weight photos" subtitle={entry ? `${entry.batch_no} · ${entry.sku_code}` : ''}
      footer={<Button mode="contained" onPress={onDismiss} buttonColor={COLORS.primary} style={{ borderRadius: 10 }}>Done</Button>}>
      {!!err && <Text style={{ color: COLORS.danger, fontWeight: '600' }}>{err}</Text>}
      {loading ? <View style={{ padding: 40 }}><ActivityIndicator color={COLORS.primary} /></View> : (
        <ScrollView style={{ maxHeight: 460 }} nestedScrollEnabled>
          {items.map((b) => (
            <View key={b.bag_no} style={{ marginBottom: 14 }}>
              <Text style={{ fontWeight: '900', fontSize: 16, color: COLORS.text, marginBottom: 6 }}>
                Bundled bag {b.bag_no}: typed {fmt(b.weight_kg)} kg
              </Text>
              <Image source={{ uri: b.photo }} style={{ height: 260, borderRadius: 10 }} resizeMode="contain" />
            </View>
          ))}
          {!loading && !items.length && !err && <Text style={{ color: COLORS.grey }}>No photos for this entry</Text>}
        </ScrollView>
      )}
    </ModalShell>
  );
}