import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { COLORS } from '../../theme';

// Lab test request for one PO item of a material that needs a test before GRN. Only after the PO is approved (the server checks).
export default function RawTestRequestModal({ visible, poNumber, line, onDismiss, onSaved }) {
  const [qty, setQty] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!visible || !line) return;
    const room = Math.max(Number(line.pending_qty) - Number(line.lab_passed_free || 0), 0);
    setQty(String(Math.round(room * 1000) / 1000)); setErr(''); setBusy(false);
  }, [visible, line]);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.post('/lab-tests/raw-material', { po_detail_id: line.id, tested_qty: qty });
      setBusy(false); onSaved(r.data.data);
    } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={busy} icon="flask-outline" maxWidth={460}
      title="Request lab test" subtitle={line ? `${line.material_description} · PO ${poNumber}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={busy} label="Create request" />}>
      <View>
        <Text style={{ color: COLORS.text, lineHeight: 21, marginBottom: 10 }}>
          GRN for this material is allowed only after the lab test is PASS, and only for the tested quantity. You can test part of the order now and the rest later.
        </Text>
        <FormField label={`Quantity to test (${line?.unit || ''})`} numeric value={qty} onChangeText={setQty}
          hint={line ? `Pending on PO ${line.pending_qty}` : undefined} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}