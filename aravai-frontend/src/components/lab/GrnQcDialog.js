import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox } from '../FormBits';
import { COLORS } from '../../theme';

// Final QC of raw material received against a PASSED lab test (Turmeric / Chilli Powder / Pepper, or whatever is configured).
// Stock is posted ONLY here, for the approved quantity. Approving less than the accepted quantity = partial approval.
export const RAW_QC = {
  NOT_REQUIRED: { label: 'No pre-GRN QC', tone: 'grey' },
  PENDING: { label: 'Final QC pending', tone: 'info' },
  APPROVED: { label: 'QC approved', tone: 'ok' },
  PARTIAL: { label: 'Part approved', tone: 'warn' },
  REJECTED: { label: 'QC rejected', tone: 'danger' },
};

export default function GrnQcDialog({ visible, grn, line, onDismiss, onDone }) {
  const [qty, setQty] = useState('');
  const [note, setNote] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible && line) { setQty(String(line.accepted_qty)); setNote(''); setErr(''); setBusy(false); }
  }, [visible, line]);

  const send = async (approve) => {
    if (!approve && !note.trim()) { setErr('Enter the reason for rejecting'); return; }
    setBusy(true); setErr('');
    try {
      await api.post(`/lab-tests/grn-lines/${line.id}/${approve ? 'qc-approve' : 'qc-reject'}`, approve ? { approved_qty: qty, remarks: note || undefined } : { remarks: note });
      setBusy(false);
      onDone(approve ? 'QC approved. Stock updated' : 'QC rejected. No stock added');
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={busy} icon="check-decagram-outline" color={COLORS.ok} maxWidth={480}
      title="Final QC approval" subtitle={line ? `${grn?.grn_no || ''} · ${line.material_description}` : ''}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={() => send(false)} disabled={busy} textColor={COLORS.danger} style={{ borderRadius: 10, borderColor: COLORS.danger, marginRight: 10 }}>Reject</Button>
          <Button mode="contained" onPress={() => send(true)} loading={busy} disabled={busy} buttonColor={COLORS.ok} icon="check" style={{ borderRadius: 10 }}>Approve</Button>
        </View>
      )}>
      <View>
        {!!line && (
          <Text style={{ color: COLORS.text, lineHeight: 21, marginBottom: 10 }}>
            {`Lab test ${line.lab_test_no || ''} passed. Received ${line.received_qty}, accepted ${line.accepted_qty} ${line.unit || ''}. Only the approved quantity is added to Material Stock; the rest is treated as rejected and goes back on the PO.`}
          </Text>
        )}
        <FormField label={`Approved quantity (max ${line ? line.accepted_qty : ''})`} numeric value={qty} onChangeText={setQty} />
        <FormField label="QC remarks (required to reject)" value={note} onChangeText={setNote} maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}