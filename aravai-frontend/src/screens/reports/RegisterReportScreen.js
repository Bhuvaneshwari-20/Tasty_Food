import React, { useState } from 'react';
import { ScrollView, Platform } from 'react-native';
import { Text, Button, Chip } from 'react-native-paper';
import api, { errMsg } from '../../api';
import DateField from '../../components/DateField';
import { REPORTS, printRegister } from '../../registerPrint';

const now = new Date();
const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

export default function RegisterReportScreen() {
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');

  const download = async (type) => {
    setBusy(type); setMsg('');
    try {
      const rows = (await api.get(`/register-reports/${type}`, { params: { from, to } })).data.data;
      if (!rows.length) setMsg('No records for these dates.');
      else if (!printRegister(type, rows, from, to)) setMsg('PDF download works on the web app only.');
    } catch (e) { setMsg(errMsg(e)); }
    setBusy('');
  };

  return (
    <ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
      <DateField label="From" value={from} onChangeText={setFrom} />
      <DateField label="To" value={to} onChangeText={setTo} />
      {Platform.OS !== 'web' && <Chip icon="information">PDF download is available on the web app.</Chip>}
      {Object.entries(REPORTS).map(([type, r]) => (
        <Button key={type} mode="contained" icon="file-pdf-box" loading={busy === type} disabled={!!busy} onPress={() => download(type)}>
          {r.title} PDF
        </Button>
      ))}
      {!!msg && <Text>{msg}</Text>}
    </ScrollView>
  );
}
