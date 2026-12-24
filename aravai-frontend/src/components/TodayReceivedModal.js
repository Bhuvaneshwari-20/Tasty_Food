import React, { useEffect, useState } from 'react';
import { Modal, View, ScrollView, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import api from '../api';
import { todayStr } from './FormBits';
import { COLORS } from '../theme';

export default function TodayReceivedModal({ visible, onDismiss }) {
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!visible) return;
    setRows(null); setError(false);
    api.get('/purchase/grns/report', { params: { from: todayStr(), to: todayStr() } })
      .then((r) => setRows(r.data.data.items))
      .catch(() => setError(true));
  }, [visible]);

  const cols = [
    ['GRN No', 1.5, (x) => x.grn_no],
    ['Vendor', 1.2, (x) => x.vendor_name],
    ['PO No', 1.5, (x) => x.po_number],
    ['Material', 1.4, (x) => x.material_description],
    ['Received', 1, (x) => `${x.received_qty} ${x.unit || ''}`],
    ['Accepted', 1, (x) => `${x.accepted_qty} ${x.unit || ''}`],
    ['Rejected', 1, (x) => `${x.rejected_qty} ${x.unit || ''}`],
    ['Moisture %', 1, (x) => (x.moisture_pct == null ? '-' : x.moisture_pct)],
  ];
  const soft = { color: COLORS.textSoft, fontSize: 12.5 };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onDismiss}>
      <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 16 }}>
        <View style={{ backgroundColor: '#fff', borderRadius: 16, padding: 16, maxHeight: '85%', width: '100%', maxWidth: 1000, alignSelf: 'center' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 12 }}>
            <Text style={{ fontSize: 17, fontWeight: '700' }}>Material received today</Text>
            <Pressable onPress={onDismiss} hitSlop={10}><Text style={{ fontSize: 18 }}>✕</Text></Pressable>
          </View>
          <ScrollView>
            {error && <Text style={soft}>Could not load. Try again.</Text>}
            {!error && !rows && <Text style={soft}>Loading...</Text>}
            {rows && !rows.length && <Text style={soft}>No material received today</Text>}
                  {rows && rows.length > 0 && (
              <ScrollView horizontal contentContainerStyle={{ flexGrow: 1 }}>
                <View style={{ flex: 1, minWidth: 800 }}>
                  <View style={{ flexDirection: 'row', backgroundColor: COLORS.surface2, borderRadius: 8, paddingVertical: 10 }}>
                    {cols.map(([title, flex]) => (
                      <Text key={title} style={{ flex, paddingHorizontal: 8, fontWeight: '700', fontSize: 12.5 }}>{title}</Text>
                    ))}
                  </View>
                  {rows.map((x) => (
                    <View key={x.id} style={{ flexDirection: 'row', borderBottomWidth: 1, borderColor: COLORS.line, paddingVertical: 10 }}>
                      {cols.map(([title, flex, val]) => (
                        <Text key={title} style={{ flex, paddingHorizontal: 8, fontSize: 13 }}>{val(x)}</Text>
                      ))}
                    </View>
                  ))}
                </View>
              </ScrollView>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}