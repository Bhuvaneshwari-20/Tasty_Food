// Raw Material Master > RAW MATERIAL LAB TEST CONFIGURATION: every test, ON / OFF, for every material.
import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { COLORS } from '../../theme';

// kind T = purchase lab test (lab_material_tests); kind R = production flag (lab_test_requirements, stage RAW_MATERIAL)
export const LAB_ROWS = [
  { code: 'MOISTURE', label: 'Moisture', kind: 'T' },
  { code: 'SIEVE', label: 'Sieve', kind: 'T' },
  { code: 'BULK_DENSITY', label: 'Bulk Density', kind: 'T' },
  { code: 'COLOUR', label: 'ASTA Colour', kind: 'T' },
  { code: 'HEAT', label: 'Heat', kind: 'T' },
  { code: 'CURCUMIN', label: 'Curcumin', kind: 'T' },
  { code: 'PIPERINE', label: 'Piperine', kind: 'T' },
  { code: 'PRE_SENSORY', label: 'Pre-Sensory', hint: 'Cooking / sensory check before Batching', kind: 'R' },
  { code: 'POST_BATCH_MOISTURE', label: 'Post-Batch Moisture', hint: 'Moisture after Batching, before Filtering / Roasting', kind: 'R' },
];
export const emptyLab = () => Object.fromEntries(LAB_ROWS.map((r) => [r.code, false]));

export async function saveLabConfig(materialId, values) {
  const tests = {}; const reqs = {};
  LAB_ROWS.forEach((r) => { if (r.kind === 'T') tests[r.code] = { available: !!values[r.code] }; else reqs[r.code] = !!values[r.code]; });
  await api.put(`/lab-tests/material-tests/${materialId}`, { tests });
  await api.put(`/lab-tests/requirements/RAW_MATERIAL/${materialId}`, { requirements: reqs });
}

export default function MaterialLabConfig({ refId, value, onChange }) {
  const { can } = useAuth();
  const canEdit = can('lab_config', 'edit');
  const [vals, setVals] = useState(emptyLab());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const live = !!refId;

  const load = useCallback(async () => {
    if (!refId) return;
    try {
      const [t, r] = await Promise.all([api.get(`/lab-tests/material-tests/${refId}`), api.get(`/lab-tests/requirements/RAW_MATERIAL/${refId}`)]);
      const next = emptyLab();
      t.data.data.tests.forEach((x) => { next[x.code] = !!x.available; });
      ['PRE_SENSORY', 'POST_BATCH_MOISTURE'].forEach((k) => { next[k] = !!r.data.data.requirements[k]; });
      setVals(next); setErr('');
    } catch (e) { setErr(e?.response?.status === 403 ? 'forbidden' : errMsg(e)); }
  }, [refId]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (row, on) => {
    if (!live) { onChange && onChange({ ...(value || emptyLab()), [row.code]: on }); return; }
    setBusy(row.code); setErr('');
    try {
      if (row.kind === 'T') await api.put(`/lab-tests/material-tests/${refId}`, { tests: { [row.code]: { available: on } } });
      else await api.put(`/lab-tests/requirements/RAW_MATERIAL/${refId}`, { requirements: { [row.code]: on } });
      await load();
    } catch (e) { setErr(errMsg(e)); }
    setBusy('');
  };

  if (err === 'forbidden') return null;
  const cur = live ? vals : (value || emptyLab());
  return (
    <View style={s.card}>
      <Text style={s.title}>RAW MATERIAL LAB TEST CONFIGURATION</Text>
      <Text style={s.sub}>ON = required for this material. Purchase tests use these switches when a Purchase Order is approved.</Text>
      {LAB_ROWS.map((r) => (
        <View key={r.code} style={s.row}>
          <View style={{ flex: 1, paddingRight: 10 }}>
            <Text style={s.label}>{r.label}</Text>
            {!!r.hint && <Text style={s.sub}>{r.hint}</Text>}
          </View>
          <Switch value={!!cur[r.code]} disabled={!canEdit || !!busy} onValueChange={(on) => toggle(r, on)} color={COLORS.primary} />
        </View>
      ))}
      {!!err && <Text style={[s.sub, { color: COLORS.danger }]}>{err}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginTop: 10, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 8 },
  label: { fontSize: 14.5, fontWeight: '600', color: COLORS.text },
  sub: { fontSize: 12, color: COLORS.grey, marginTop: 2 },
});