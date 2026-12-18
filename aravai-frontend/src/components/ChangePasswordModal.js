import React, { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import { ErrorBox, InfoBox, ModalFooter } from './FormBits';

// Change my own password (POST /auth/change-password). Used from the Home screen; the backend stores it as a bcrypt hash.
export default function ChangePasswordModal({ visible, onDismiss, onSaved, reason }) {
  const [f, setF] = useState({ old: '', next: '', again: '' });
  const [errors, setErrors] = useState({});
  const [err, setErr] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    if (!visible) return;
    setF({ old: '', next: '', again: '' }); setErrors({}); setErr(''); setSaving(false); lock.current = false;
  }, [visible]);

  const save = async () => {
    if (lock.current) return;
    const e = {};
    if (!f.old) e.old = 'Enter your current password';
    if (!f.next || f.next.length < 6) e.next = 'At least 6 characters';
    else if (f.next === f.old) e.next = 'The new password must be different from the current one';
    else if (!/[A-Za-z]/.test(f.next) || !/[0-9]/.test(f.next)) e.next = 'Use letters and numbers';
    if (f.again !== f.next) e.again = 'The two new passwords are not the same';
    setErrors(e);
    if (Object.keys(e).length) return;
    lock.current = true; setSaving(true); setErr('');
    try {
      await api.post('/auth/change-password', { old_password: f.old, new_password: f.next });
      setSaving(false); lock.current = false;
      onSaved && onSaved();
    } catch (x) { setErr(errMsg(x)); setSaving(false); lock.current = false; }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="lock-reset" title="Change Password" maxWidth={460}
      subtitle="Only you can see or change your password"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Update Password" icon="lock-check" />}>
      <View>
        {!!reason && <InfoBox text={reason} />}
        <FormField label="Current password *" value={f.old} onChangeText={set('old')} error={errors.old} secureTextEntry autoCapitalize="none" />
        <FormField label="New password *" value={f.next} onChangeText={set('next')} error={errors.next} secureTextEntry autoCapitalize="none"
          hint="At least 6 characters, letters and numbers" />
        <FormField label="Type the new password again *" value={f.again} onChangeText={set('again')} error={errors.again} secureTextEntry autoCapitalize="none" />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
