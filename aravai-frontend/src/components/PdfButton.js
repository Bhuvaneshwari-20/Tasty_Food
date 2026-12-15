// "PDF Report" button for list pages: pick dates -> download the register. Web only.
import React, { useState } from 'react';
import { Platform } from 'react-native';
import { Button, Dialog, Portal, Text } from 'react-native-paper';
import api, { errMsg } from '../api';
import DateField from './DateField';
import { REPORTS, printRegister, excelRegister } from '../registerPrint';
import { COLORS } from '../theme';

const pad = (n) => String(n).padStart(2, '0');

export default function PdfButton({ type }) {
  const d = new Date();
  const month = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState(`${month}-01`);
  const [to, setTo] = useState(`${month}-${pad(d.getDate())}`);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  if (Platform.OS !== 'web') return null;

  const download = async (make) => {
    setBusy(true); setMsg('');
    try {
      const rows = (await api.get(`/register-reports/${type}`, { params: { from, to } })).data.data;
      if (rows.length) { make(type, rows, from, to); setOpen(false); } else setMsg('No records for these dates.');
    } catch (e) { setMsg(errMsg(e)); }
    setBusy(false);
  };

  return (
    <>
      <Button mode="outlined" icon="file-pdf-box" textColor={COLORS.primary} style={{ marginHorizontal: 8, borderRadius: 10 }}
        onPress={() => { setMsg(''); setOpen(true); }}>PDF / Excel</Button>
      <Portal>
        <Dialog visible={open} onDismiss={() => setOpen(false)} style={{ width: '90%', maxWidth: 420, alignSelf: 'center' }}>
          <Dialog.Title>{REPORTS[type].title}</Dialog.Title>
          <Dialog.Content>
            <DateField label="From" value={from} onChangeText={setFrom} />
            <DateField label="To" value={to} onChangeText={setTo} />
            {!!msg && <Text>{msg}</Text>}
          </Dialog.Content>
          <Dialog.Actions>
            <Button onPress={() => setOpen(false)}>Close</Button>
            <Button mode="contained" buttonColor={COLORS.primary} loading={busy} disabled={busy} onPress={() => download(printRegister)}>PDF</Button>
            <Button mode="outlined" disabled={busy} onPress={() => download(excelRegister)}>Excel</Button>
          </Dialog.Actions>
        </Dialog>
      </Portal>
    </>
  );
}
