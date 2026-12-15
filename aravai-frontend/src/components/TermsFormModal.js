import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import FormField from './FormField';
import { ErrorBox, ModalFooter } from './FormBits';

// Add / edit one term of the Terms & Conditions master.
export default function TermsFormModal({ visible, term, initialText = '', onDismiss, onSaved }) {
  const editing = !!term?.id;
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    if (visible) { setText(initialText || ''); setError(''); setErr(''); setSaving(false); }
  }, [visible, term]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!text.trim()) return setError('Enter the term');
    setError(''); setSaving(true); setErr('');
    try {
      if (editing) await api.put(`/terms/${term.id}`, { term_text: text.trim() });
      else await api.post('/terms', { term_text: text.trim() });
      setSaving(false);
      onSaved && onSaved(editing);
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-document-edit-outline" maxWidth={560}
      title={editing ? 'Edit Term' : 'Add Term'} subtitle="One condition per entry. It shows as a tick option in the Purchase Order"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label={editing ? 'Save Term' : 'Add Term'} />}>
      <View>
        <FormField label="Term / condition *" value={text} onChangeText={setText} multiline maxLength={255} error={error}
          placeholder="e.g. Delivery within 15 days of the purchase order." />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}