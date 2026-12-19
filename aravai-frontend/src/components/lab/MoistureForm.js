// The ONE Moisture Test form (Purchase, Pre-Sensory, Post-Sensory, Post-Batch, After-Blending): exactly three manual weights.
// No empty-dish field and no assumed 5 g sample. The result is shown live; the server checks it again on save.
import React from 'react';
import { View, StyleSheet } from 'react-native';
import { Text } from 'react-native-paper';
import FormField from '../FormField';
import { moistureCalc } from './labStatus';
import { COLORS } from '../../theme';

const FIELDS = [
  ['tare_g', 'Tare Weight (g) *', 'Weigh the empty dish WITH the raw material in it, before drying'],
  ['raw_g', 'Raw Material Weight (g) *', 'Weight of the raw material sample alone'],
  ['dried_g', 'After Moisture / Drying Tare Weight (g) *', 'Weigh the dish WITH the dried material, after the oven'],
];

export default function MoistureForm({ value, onChange, disabled }) {
  const v = value || {};
  const c = moistureCalc(v);
  const set = (k) => (t) => onChange({ ...v, [k]: t });
  return (
    <View>
      {FIELDS.map(([k, label, hint]) => (
        <FormField key={k} label={label} value={v[k] ?? ''} onChangeText={set(k)} numeric hint={hint} disabled={disabled} />
      ))}
      <View style={[s.box, c.error && { borderColor: COLORS.danger, backgroundColor: COLORS.dangerBg }]}>
        <Text style={s.formula}>Moisture Loss = Tare Weight - After Drying Tare Weight</Text>
        <Text style={s.formula}>Moisture % = (Moisture Loss / Raw Material Weight) x 100</Text>
        {c.error && <Text style={s.err}>{c.error}</Text>}
        {c.result && (
          <View style={s.row}>
            <View style={s.cell}><Text style={s.k}>Moisture Loss</Text><Text style={s.v}>{`${c.result.moisture_loss_g} g`}</Text></View>
            <View style={s.cell}><Text style={s.k}>Moisture</Text><Text style={[s.v, { color: COLORS.primary }]}>{`${c.result.moisture_pct} %`}</Text></View>
          </View>
        )}
        {c.incomplete && <Text style={s.k}>Enter all three weights to see the result.</Text>}
      </View>
    </View>
  );
}
const s = StyleSheet.create({
  box: { borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, backgroundColor: COLORS.surface2, marginTop: 4 },
  formula: { fontSize: 12, fontWeight: '600', color: COLORS.textSoft },
  err: { fontSize: 13, fontWeight: '700', color: COLORS.danger, marginTop: 6 },
  row: { flexDirection: 'row', marginTop: 8 },
  cell: { flex: 1 },
  k: { fontSize: 12, fontWeight: '600', color: COLORS.grey, marginTop: 4 },
  v: { fontSize: 20, fontWeight: '800', color: COLORS.text },
});
