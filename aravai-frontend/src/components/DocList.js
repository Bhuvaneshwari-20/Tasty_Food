import React, { useEffect, useState } from 'react';
import { View, Modal, Pressable, Image, Platform, Linking } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { getToken, errMsg } from '../api';
import { API_URL } from '../config';
import { COLORS } from '../theme';

// the uploaded files of one record; each opens in a popup on the same page
export default function DocList({ type, id, title = 'Uploaded files' }) {
  const [docs, setDocs] = useState([]);
  const [view, setView] = useState(null); // { name, uri, pdf }
  const [err, setErr] = useState('');

  useEffect(() => {
    setDocs([]); setView(null); setErr('');
    if (id) api.get(`/purchase-docs/${type}/${id}`).then((r) => setDocs(r.data.data)).catch(() => {});
  }, [type, id]);

  const open = async (d) => {
    setErr('');
    const name = d.original_name || 'File';
    const pdf = /\.pdf$/i.test(name);
    const token = getToken() || '';
    const url = `${API_URL}/purchase-docs/file/${d.id}?token=${encodeURIComponent(token)}`;
    if (Platform.OS !== 'web') return pdf ? Linking.openURL(url) : setView({ name, uri: url, pdf });
    try {
      const r = await api.get(`/purchase-docs/file/${d.id}`, { params: { token }, responseType: 'blob', timeout: 60000 });
      setView({ name, uri: URL.createObjectURL(r.data), pdf: r.data.type === 'application/pdf' });
    } catch (e) { setErr(errMsg(e)); }
  };
  const close = () => {
    if (Platform.OS === 'web' && view) URL.revokeObjectURL(view.uri);
    setView(null);
  };

  return (
    <View style={{ marginVertical: 8 }}>
      <Text style={{ fontSize: 13, fontWeight: '700', color: COLORS.grey, marginBottom: 6 }}>{title}</Text>
      {!docs.length && <Text style={{ color: COLORS.grey }}>No file uploaded</Text>}
      {docs.map((d) => (
        <Button key={d.id} compact icon="eye-outline" mode="outlined" textColor={COLORS.primary} style={{ alignSelf: 'flex-start', marginBottom: 6 }} onPress={() => open(d)}>
          {d.original_name || 'View file'}
        </Button>
      ))}
      {!!err && <Text style={{ color: COLORS.danger }}>{err}</Text>}

      <Modal visible={!!view} transparent animationType="fade" onRequestClose={close}>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 16 }}>
          <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 12, width: '100%', maxWidth: 900, height: '90%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
              <Text style={{ flex: 1, fontWeight: '700' }} numberOfLines={1}>{view?.name}</Text>
              <Pressable onPress={close} hitSlop={10}><Text style={{ fontSize: 18 }}>✕</Text></Pressable>
            </View>
            {!!view && (view.pdf
              ? React.createElement('iframe', { src: view.uri, title: view.name, style: { flex: 1, border: 0, width: '100%' } })
              : <Image source={{ uri: view.uri }} resizeMode="contain" style={{ flex: 1, width: '100%' }} />)}
          </View>
        </View>
      </Modal>
    </View>
  );
}