import React from 'react';
import { Text, Button } from 'react-native-paper';
import { View } from 'react-native';
import ModalShell from './ModalShell';
import { COLORS } from '../theme';

const isDanger = (t = '') => /delete|deactivate|cancel|remove|reject/i.test(t);

export default function ConfirmDialog({ visible, title, message, confirmText = 'Yes', onConfirm, onCancel, busy }) {
  const danger = isDanger(confirmText);
  return (
    <ModalShell visible={visible} onDismiss={onCancel} title={title} icon={danger ? 'alert-outline' : 'help-circle-outline'} color={danger ? COLORS.danger : COLORS.primary} maxWidth={440} busy={busy}
      footer={(
        <View style={{ flexDirection: 'row' }}>
          <Button mode="outlined" onPress={onCancel} disabled={busy} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 10 }}>Cancel</Button>
          <Button mode="contained" onPress={onConfirm} loading={busy} disabled={busy} buttonColor={danger ? COLORS.danger : COLORS.primary} style={{ borderRadius: 10 }}>
            <Text style={{ color: '#fff', fontWeight: '700' }}>{confirmText}</Text>
          </Button>
        </View>
      )}>
      <Text style={{ fontSize: 15, color: COLORS.textSoft, lineHeight: 22, paddingBottom: 8 }}>{message}</Text>
    </ModalShell>
  );
}