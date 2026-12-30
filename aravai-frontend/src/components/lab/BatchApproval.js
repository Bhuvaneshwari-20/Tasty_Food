// The approval of the whole blended batch, on the Post Sensory page itself: kg that may go to Packing, Approve or Reject.
// No second result form: the result comes from the approved sample tests (the server checks that all of them are approved).
// Only a product with its own lab parameters still opens the old form (onForm), because those values have to be typed.
import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import { useAuth } from '../../AuthContext';
import { useUi } from '../../ui';
import useLayout from '../../hooks/useLayout';
import { ErrorBox, InfoBox } from '../FormBits';
import LabField from './LabField';
import { labStyles as L } from './PurchaseTests';
import { COLORS, fmt } from '../../theme';

export default function BatchApproval({ sample, testsApproved, onForm, onChanged }) {
  const { can } = useAuth();
  const { toast } = useUi();
  const { isPhone } = useLayout();
  const output = Number(sample.fp_output_kg) || 0;
  const [kg, setKg] = useState('');
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setKg(output ? String(Math.round(output * 1000) / 1000) : ''); }, [sample.fp_test_id, output]);
  if (!sample.fp_test_id || !testsApproved) return null;   // nothing to approve yet: the list above says what is missing

  const run = async (key, url, body, msg) => {
    setBusy(key); setErr('');
    try { await api.post(`/lab-tests/${sample.fp_test_id}/${url}`, body); setRemarks(''); toast(msg); } catch (e) { setErr(errMsg(e)); }
    await onChanged();
    setBusy('');
  };
  // the box shows 3 decimals: untouched = the full output
  const full = Math.abs(Number(kg) - output) < 0.001;
  const approve = () => {
    if (!(Number(kg) > 0)) { setErr('Enter the kg to approve'); return; }
    run('A', 'qc-approve', { approved_qty: full ? undefined : kg, remarks: remarks.trim() || undefined }, 'Approved');
  };
  const reject = () => {
    if (!remarks.trim()) { setErr('Type the reason in Remarks, then press Reject'); return; }
    run('R', 'qc-reject', { remarks: remarks.trim() }, 'Batch rejected');
  };

  const done = ['APPROVED', 'PARTIAL'].includes(sample.fp_qc_status);
  if (done) return <InfoBox tone="ok" text={`Batch approved: ${fmt(sample.fp_qc_approved_kg)} kg can be packed.`} />;
  const mayDecide = can('qc', 'approve');
  const stopped = sample.fp_qc_status === 'REJECTED' || ['FAIL', 'HOLD', 'RETEST_REQUIRED'].includes(sample.fp_result);
  const needsForm = !stopped && sample.fp_result === 'PENDING' && Number(sample.fp_params) > 0;

  return (
    <View style={[L.card, { paddingTop: 14, paddingBottom: 16, marginTop: 4 }]}>
      <Text style={L.sideT}>Approve the batch for Packing</Text>
      {stopped ? (
        <>
          <Text style={{ fontSize: 14, fontWeight: '700', color: COLORS.danger, marginBottom: 10 }}>{`${sample.fp_qc_status === 'REJECTED' ? 'Batch rejected' : 'Batch on hold'}${sample.fp_qc_remarks ? `: ${sample.fp_qc_remarks}` : ''}`}</Text>
          <Button mode="outlined" icon="refresh" loading={busy === 'T'} disabled={!!busy} onPress={() => run('T', 'retest', {}, 'Open for approval again')} style={{ alignSelf: 'flex-start', borderRadius: 10 }}>Decide again</Button>
        </>
      ) : needsForm ? (
        <>
          <Text style={{ fontSize: 13.5, fontWeight: '600', color: COLORS.grey, marginBottom: 10 }}>This product has its own lab parameters. Enter their values first.</Text>
          <Button mode="contained" icon="flask-outline" buttonColor={COLORS.primary} onPress={() => onForm(sample.fp_test_id)} style={{ alignSelf: 'flex-start', borderRadius: 10 }}>Enter the parameters</Button>
        </>
      ) : !mayDecide ? <Text style={{ fontSize: 14, fontWeight: '700', color: COLORS.warn }}>{`Ready: ${fmt(output)} kg. Waiting for a person with the QC approval right.`}</Text> : (
        <>
          <View style={!isPhone && { flexDirection: 'row', gap: 12 }}>
            <LabField label="Approved quantity" unit="kg" numeric value={kg} onChangeText={setKg} hint={`Blended output ${fmt(output)} kg`} style={!isPhone && { width: 220 }} />
            <LabField label="Remarks (needed only to reject)" value={remarks} onChangeText={setRemarks} maxLength={255} style={!isPhone && { flex: 1 }} />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
            <Button mode="contained" icon="check-circle-outline" buttonColor={COLORS.green} loading={busy === 'A'} disabled={!!busy} onPress={approve} style={{ borderRadius: 10 }} contentStyle={{ height: 46 }} labelStyle={L.saveT}>Approve batch</Button>
            <Button mode="outlined" icon="close-circle-outline" textColor={COLORS.danger} loading={busy === 'R'} disabled={!!busy} onPress={reject} style={{ borderRadius: 10 }} contentStyle={{ height: 46 }}>Reject batch</Button>
          </View>
        </>
      )}
      <ErrorBox text={err} />
    </View>
  );
}
