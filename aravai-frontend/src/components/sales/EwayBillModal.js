import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import api, { errMsg } from '../../api';
import ModalShell from '../ModalShell';
import FormField from '../FormField';
import FormRow from '../FormRow';
import DateField from '../DateField';
import DocPhotoField from '../DocPhotoField';
import { ErrorBox, ModalFooter, todayStr } from '../FormBits';
import { ewayErrors, uploadDispatchPhoto } from '../../sales';
import { COLORS } from '../../theme';

// e-Way Bill of one dispatch. The bill itself is generated outside (GST portal / GoFrugal); its number, dates and photo are kept here.
export default function EwayBillModal({ visible, d, onDismiss, onSaved }) {
  const [f, setF] = useState({});
  const [photo, setPhoto] = useState(null);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (val) => setF((p) => ({ ...p, [k]: val }));
  useEffect(() => {
    if (!visible) return;
    setF({ eway_no: d?.eway_no || '', eway_date: d?.eway_date || todayStr(), eway_valid_until: d?.eway_valid_until || '' });
    setPhoto(null); setErrors({}); setErr(''); setSaving(false);
  }, [visible, d]);

  const save = async () => {
    const e = ewayErrors(f, true);
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setErr('');
    try {
      await api.patch(`/sales/dispatches/${d.id}/eway`, f);
      if (photo) await uploadDispatchPhoto(d.id, 'eway', photo.uri);
      setSaving(false);
      onSaved && onSaved();
    } catch (x) { setErr(errMsg(x)); setSaving(false); }
  };

  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-certificate-outline" color={COLORS.info} maxWidth={560}
      title="e-Way Bill" subtitle={d ? `${d.dispatch_no} · ${d.invoice_no}` : ''}
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} label="Save e-Way Bill" />}>
      <View>
        <FormField label="e-Way Bill no *" digits value={f.eway_no || ''} onChangeText={set('eway_no')} error={errors.eway_no} maxLength={12} />
        <FormRow>
          <DateField label="e-Way Bill date *" value={f.eway_date} onChangeText={set('eway_date')} error={errors.eway_date} max={todayStr()} />
          <DateField label="Valid until *" value={f.eway_valid_until} onChangeText={set('eway_valid_until')} error={errors.eway_valid_until} min={f.eway_date} />
        </FormRow>
        <DocPhotoField label="Photo of the e-Way Bill" value={photo} onChange={setPhoto} disabled={saving}
          hint={d?.has_eway_photo && !photo ? 'A photo is already saved. A new one replaces it.' : 'JPEG, PNG or WebP, up to 10 MB'} />
        <ErrorBox text={err} />
      </View>
    </ModalShell>
  );
}
