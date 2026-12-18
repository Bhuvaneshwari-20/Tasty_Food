// Material Master > PURCHASE LAB TESTS: only the tests done on incoming raw material (purchase). Independent checkboxes.
// The ticked tests become the tabs of the Purchase Lab Test of this material. Bulk Density is part of the Sieve Test form (not a test here).
// Production tests (Pre-Sensory, Post-Sensory, sensory moisture, after-blending tests) are set per recipe in Recipe Management.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { COLORS } from '../../theme';

export const LAB_ROWS = [
  { code: 'MOISTURE', label: 'Moisture Test', icon: 'water-percent' },
  { code: 'SIEVE', label: 'Sieve Test', hint: 'Includes Bulk Density', icon: 'grid' },
  { code: 'COLOUR', label: 'ASTA Colour Test', icon: 'palette-outline' },
  { code: 'HEAT', label: 'Heat Test', icon: 'fire' },
  { code: 'CURCUMIN', label: 'Curcumin Test', icon: 'flask-outline' },
  { code: 'PIPERINE', label: 'Piperine Test', icon: 'flask-outline' },
];
export const emptyLab = () => Object.fromEntries(LAB_ROWS.map((r) => [r.code, false]));

export async function saveLabConfig(materialId, values) {
  const tests = {};
  LAB_ROWS.forEach((r) => { tests[r.code] = { available: !!values[r.code] }; });
  await api.put(`/lab-tests/material-tests/${materialId}`, { tests });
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
      const t = await api.get(`/lab-tests/material-tests/${refId}`);
      const next = emptyLab();
      t.data.data.tests.forEach((x) => { if (x.code in next) next[x.code] = !!x.available; });
      setVals(next); setErr('');
    } catch (e) { setErr(e?.response?.status === 403 ? 'forbidden' : errMsg(e)); }
  }, [refId]);
  useEffect(() => { load(); }, [load]);

  const toggle = async (row, on) => {
    if (!live) { onChange && onChange({ ...(value || emptyLab()), [row.code]: on }); return; }
    setBusy(row.code); setErr('');
    try {
      await api.put(`/lab-tests/material-tests/${refId}`, { tests: { [row.code]: { available: on } } });
      await load();
    } catch (e) { setErr(errMsg(e)); }
    setBusy('');
  };

  if (err === 'forbidden') return null;
  const cur = live ? vals : (value || emptyLab());
  const n = LAB_ROWS.filter((r) => cur[r.code]).length;
  return (
    <View style={s.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={[s.title, { flex: 1 }]}>PURCHASE LAB TESTS</Text>
        <Text style={s.count}>{n ? `${n} selected` : 'None'}</Text>
      </View>
      <Text style={s.sub}>Tests done on incoming raw material. Each ticked test is a tab in the Purchase Lab Test. Production tests are set in Recipe Management.</Text>
      <View style={s.grid}>
        {LAB_ROWS.map((r) => {
          const on = !!cur[r.code];
          return (
            <Pressable key={r.code} disabled={!canEdit || !!busy} onPress={() => toggle(r, !on)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}
              style={({ hovered }) => [s.box, on && s.boxOn, hovered && canEdit && !on && { backgroundColor: COLORS.surface2 }, busy === r.code && { opacity: 0.5 }]}>
              <MCI name={on ? 'checkbox-marked' : 'checkbox-blank-outline'} size={22} color={on ? COLORS.primary : COLORS.grey} />
              <MCI name={r.icon} size={16} color={on ? COLORS.primary : COLORS.textSoft} style={{ marginLeft: 8 }} />
              <View style={{ flex: 1, marginLeft: 6 }}>
                <Text style={[s.label, on && { color: COLORS.primary }]}>{r.label}</Text>
                {!!r.hint && <Text style={s.hint}>{r.hint}</Text>}
              </View>
            </Pressable>
          );
        })}
      </View>
      {!!err && <Text style={[s.sub, { color: COLORS.danger }]}>{err}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  card: { backgroundColor: '#fff', borderRadius: 16, padding: 16, marginTop: 10, marginBottom: 10, borderWidth: 1, borderColor: COLORS.border },
  title: { fontSize: 12, fontWeight: '700', letterSpacing: 0.8, color: COLORS.grey },
  count: { fontSize: 12, fontWeight: '800', color: COLORS.primary },
  sub: { fontSize: 12, color: COLORS.grey, marginTop: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 10, marginHorizontal: -4 },
  box: { flexGrow: 1, flexBasis: 200, flexDirection: 'row', alignItems: 'center', margin: 4, borderWidth: 1, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: '#fff' },
  boxOn: { borderColor: COLORS.primary, backgroundColor: COLORS.primarySoft },
  label: { fontSize: 14, fontWeight: '700', color: COLORS.text },
  hint: { fontSize: 11.5, fontWeight: '500', color: COLORS.grey, marginTop: 1 },
});
