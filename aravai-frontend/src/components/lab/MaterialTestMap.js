// Lab Test Configuration > raw material: which purchase tests can be offered (Available) and which are ticked by default (Default).
// The default is only a suggestion: the tester can tick / untick tests for each purchase test.
import React, { useCallback, useEffect, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { COLORS } from '../../theme';

export default function MaterialTestMap({ refId }) {
  const { can } = useAuth();
  const canEdit = can('lab_config', 'edit');
  const [tests, setTests] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');

  const load = useCallback(async () => {
    try { setTests((await api.get(`/lab-tests/material-tests/${refId}`)).data.data.tests); setErr(''); }
    catch (e) { setErr(e?.response?.status === 403 ? 'forbidden' : errMsg(e)); }
  }, [refId]);
  useEffect(() => { if (refId) load(); }, [load, refId]);

  const change = async (t, patch) => {
    const next = { ...t, ...patch };
    if (!next.available) next.default = false;               // an unavailable test is never a default
    setBusy(t.code); setErr('');
    try {
      const r = await api.put(`/lab-tests/material-tests/${refId}`, { tests: { [t.code]: { available: next.available, default: next.default } } });
      setTests(r.data.data.tests);                            // show what the server saved
    } catch (e) { setErr(errMsg(e)); }
    setBusy('');
  };

  if (err === 'forbidden' || !refId) return null;
  return (
    <View style={s.card}>
      <Text style={s.title}>PURCHASE LAB TESTS FOR THIS MATERIAL</Text>
      <Text style={s.sub}>Available = can be chosen at Purchase. Default = ticked when a test starts. The tester can still change the ticks for each purchase test.</Text>
      <View style={s.head}>
        <Text style={[s.th, { flex: 1 }]}>Test</Text>
        <Text style={s.th}>Available</Text>
        <Text style={s.th}>Default</Text>
      </View>
      {tests === null && !err ? <Text style={s.sub}>Loading…</Text> : (tests || []).map((t) => (
        <View key={t.code} style={s.row}>
          <Text style={[s.label, { flex: 1 }]}>{t.label}</Text>
          <View style={s.cell}><Switch value={!!t.available} disabled={!canEdit || !!busy} onValueChange={(on) => change(t, { available: on })} color={COLORS.primary} /></View>
          <View style={s.cell}><Switch value={!!t.default} disabled={!canEdit || !!busy || !t.available} onValueChange={(on) => change(t, { default: on })} color={COLORS.primary} /></View>
        </View>
      ))}
      {!!err && <Text style={[s.sub, { color: COLORS.danger }]}>{err}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 20, marginBottom: 14, borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey, marginBottom: 4 },
  sub: { fontSize: 12, color: COLORS.grey, marginTop: 2, marginBottom: 6 },
  head: { flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: COLORS.line, paddingBottom: 4 },
  th: { width: 84, textAlign: 'center', fontSize: 11.5, fontWeight: '700', color: COLORS.grey },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  label: { fontSize: 14.5, fontWeight: '600', color: COLORS.text },
  cell: { width: 84, alignItems: 'center' },
});