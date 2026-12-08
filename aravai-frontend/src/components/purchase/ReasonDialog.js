import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import { ErrorBox, ModalFooter } from '../FormBits';
import { COLORS } from '../../theme';

// Confirm popup with a remarks box, used for Approve / Reject / Cancel / Close.
//   onConfirm(text) -> Promise. A thrown error is shown inside the dialog.
//   required = the text must be filled (reject / cancel / close)
export default function ReasonDialog({ visible, title, message, label = 'Remarks', required, confirmText = 'Confirm', color = COLORS.primary, icon = 'help-circle-outline', onConfirm, onDismiss }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setText(''); setErr(''); setBusy(false); } }, [visible]);

  const go = async () => {
    if (required && !text.trim()) return setErr(`${label} is required`);
    setBusy(true); setErr('');
    try { await onConfirm(text.trim()); setBusy(false); } catch (e) { setErr(errMsg(e)); setBusy(false); }
    return undefined;
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} title={title} icon={icon} color={color} maxWidth={460} busy={busy}
      footer={<ModalFooter onCancel={onDismiss} onSave={go} saving={busy} label={confirmText} color={color} icon="check" />}>
      <View>
        {!!message && <Text style={{ fontSize: 14.5, color: COLORS.text, lineHeight: 21, marginBottom: 12 }}>{message}</Text>}
        <FormField label={`${label}${required ? ' *' : ''}`} value={text} onChangeText={setText} multiline maxLength={255} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
