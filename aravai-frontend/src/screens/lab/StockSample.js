// Sample quantity of a received raw material: deducted from that GRN's stock, once per test attempt.
import React, { useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import FormField from '../FormField';
import { ErrorBox } from '../FormBits';
import { COLORS } from '../../theme';

export default function StockSample({ t, onDone }) {
  const [grams, setGrams] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!t.stock_sample) return null;
  const { qty, unit } = t.stock_sample;
  const save = async () => {
    setBusy(true); setErr('');
    try { await api.post(`/lab-tests/${t.id}/sample`, { grams }); setGrams(''); await onDone(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  return (
    <View style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 12, marginBottom: 12 }}>
      <Text style={{ fontWeight: '800', marginBottom: 6 }}>Sample from stock</Text>
      {qty > 0 ? <Text>{`Taken: ${qty} ${unit} (deducted from stock)`}</Text>
        : !t.is_current || t.approved_at ? <Text style={{ color: COLORS.grey }}>No sample was taken.</Text> : (
          <View>
            <FormField label="Sample quantity (grams) *" value={grams} onChangeText={setGrams} keyboardType="numeric" />
            <Button mode="contained" loading={busy} disabled={busy || !(Number(grams) >= 1)} onPress={save}>Take sample</Button>
          </View>
        )}
      <ErrorBox text={err} />
    </View>
  );
}
