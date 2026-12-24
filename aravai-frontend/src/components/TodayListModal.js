import React, { useEffect, useState } from 'react';
import { Modal, View, ScrollView, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import api from '../api';
import { COLORS } from '../theme';

const TITLES = { batches: 'Batches started today', used: 'Material used today', packed: 'Packed today' };

export default function TodayListModal({ type, onDismiss }) {
  const [rows, setRows] = useState(null);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!type) return;
    setRows(null); setMsg('Loading...');
    api.get(`/dashboard/today/${type}`)
      .then((r) => { setRows(r.data.data); setMsg(r.data.data.length ? '' : 'Nothing today'); })
      .catch(() => setMsg('Could not load. Try again.'));
  }, [type]);

  const heads = rows && rows.length ? Object.keys(rows[0]) : [];
  const line = (cells, key, head) => (
    <View key={key} style={{ flexDirection: 'row', paddingVertical: 10, borderBottomWidth: 1, borderColor: COLORS.line, backgroundColor: head ? COLORS.surface2 : '#fff' }}>
      {cells.map((c, i) => <Text key={i} style={{ flex: 1, paddingHorizontal: 8, fontSize: 13, fontWeight: head ? '700' : '400' }}>{c ?? '-'}</Text>)}
    </View>
  );

  return (
    <Modal visible={!!type} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, maxHeight: '85%', width: '100%', maxWidth: 1000, alignSelf: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>{TITLES[type]}</Text>
            <Pressable onPress={onDismiss} hitSlop={10}><Text style={{ fontSize: 18 }}>✕</Text></Pressable>
          </View>
          <ScrollView>
            {!!msg && <Text style={{ color: COLORS.textSoft }}>{msg}</Text>}
            {heads.length > 0 && (
              <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
                <View style={{ flex: 1, minWidth: 700 }}>
                  {line(heads, 'head', true)}
                  {rows.map((r, i) => line(heads.map((h) => r[h]), i))}
                </View>
              </ScrollView>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}