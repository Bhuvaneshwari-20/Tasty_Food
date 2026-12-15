import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import api, { errMsg } from '../api';
import { useAuth } from '../AuthContext';
import { COLORS } from '../theme';

// Labels only. Which tests apply is decided by the server (GET /lab-tests/requirements/:stage/:refId).
export const  LABELS = {
  PURCHASE_MOISTURE: ['Purchase Moisture Required', 'Lab test before GRN stock is posted'],
  POST_BATCH_MOISTURE: ['Post-Batch Moisture Required', 'Sample + moisture approved before Filtering / Roasting'],
  PRE_SENSORY: ['Pre-Sensory Required', 'Cooking / sensory check before Batching'],
  MOISTURE: ['Finished Product Moisture Required', ''],
  POST_SENSORY: ['Post-Sensory Required', 'Cooking / sensory check after Blending'],
  SIEVE: ['Sieve Required', ''],
  BULK_DENSITY: ['Bulk Density Required', ''],
  COLOUR: ['ASTA Colour Required', ''],
  HEAT: ['Heat Required', 'Chilli Powder only'],
  CURCUMIN: ['Curcumin Required', 'Turmeric Powder only'],
  PIPERINE: ['Piperine Required', 'Pepper Powder only'],
};
export default function LabRequirements({ stage, refId, onChange }) {
  const { can } = useAuth();
  const canEdit = can('lab_config', 'edit');
  const [req, setReq] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const apply = (x) => { setReq(x); onChange && onChange(x); };

  const load = useCallback(async () => {
    try {
      const r = await api.get(`/lab-tests/requirements/${stage}/${refId}`);
      apply(r.data.data.requirements); setErr('');
    } catch (e) { setErr(e?.response?.status === 403 ? 'forbidden' : errMsg(e)); }
  }, [stage, refId]); // eslint-disable-line
  useEffect(() => { if (refId) load(); }, [load, refId]);

  const toggle = async (type, on) => {
    setBusy(type); setErr('');
    try {
      const r = await api.put(`/lab-tests/requirements/${stage}/${refId}`, { requirements: { [type]: on } });
      setReq(r.data.data.requirements);          // always show what the server saved
    } catch (e) { setErr(errMsg(e)); }
    setBusy('');
  };

  if (err === 'forbidden' || !refId) return null;
  return (
    <View style={s.card}>
      <Text style={s.title}>LAB TEST REQUIREMENTS</Text>
      {req === null && !err ? <Text style={s.sub}>Loading…</Text> : Object.keys(req || {}).map((k) => (
        <View key={k} style={s.row}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={s.label}>{(LABELS[k] || [k])[0]}</Text>
            {!!(LABELS[k] || [])[1] && <Text style={s.sub}>{LABELS[k][1]}</Text>}
          </View>
          <Switch value={!!req[k]} disabled={!canEdit || !!busy} onValueChange={(on) => toggle(k, on)} color={COLORS.primary} />
        </View>
      ))}
      {!!err && <Text style={[s.sub, { color: COLORS.danger }]}>{err}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 20, marginBottom: 14, borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  label: { fontSize: 14.5, fontWeight: '600', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, marginTop: 2 },
});