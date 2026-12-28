import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Text, Button } from 'react-native-paper';
import ModalShell from '../ModalShell';
import { ErrorBox, InfoBox, ModalFooter } from '../FormBits';
import { errMsg } from '../../api';
import { previewLabWorkbook, importLabWorkbook, labImportHistory } from './excelRead';
import { previewProcess, importProcess, processHistory } from './processExcel';
import { COLORS } from '../../theme';

const LABEL = { READY: 'Ready', ERROR: 'Has errors', NO_CHANGE: 'No change', IMPORTED: 'Imported', FAILED: 'Failed' };
const TONE = { READY: COLORS.ok, IMPORTED: COLORS.ok, ERROR: COLORS.danger, FAILED: COLORS.danger, NO_CHANGE: COLORS.grey };

// process = PRE_SENSORY | POST_SENSORY | MOISTURE for those pages; empty = Raw Material Lab Test
export default function LabExcelPreview({ visible, onDismiss, onDone, process }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState(null);       // parsed workbook waiting for Import
  const [saved, setSaved] = useState(false);
  const [past, setPast] = useState([]);
  useEffect(() => { if (visible) (process ? processHistory(process) : labImportHistory()).then(setPast).catch((e) => setErr(errMsg(e))); }, [visible, saved]);
  // a file with a file-level error (missing column, unknown sheet) is not imported at all, so one sheet is never skipped silently
  const blocked = !!data && (data.file_errors || []).length > 0;
  const ready = !saved && data && !blocked ? data.records.filter((r) => r.status === 'READY').length : 0;
  const importNow = async () => {
    setBusy(true); setErr('');
    try { setData(await (process ? importProcess(process, file) : importLabWorkbook(file))); setSaved(true); onDone && onDone(); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  };
  const choose = () => {   // web only
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.xlsx';
    input.onchange = async () => {
      const picked = input.files && input.files[0];
      if (!picked) return;
      setBusy(true); setErr(''); setData(null); setFile(null); setSaved(false);
      try { const x = await (process ? previewProcess(process, picked) : previewLabWorkbook(picked)); setFile(x.data); setData(x.preview); } catch (e) { setErr(e.response ? errMsg(e) : e.message); }
      setBusy(false);
    };
    input.click();
  };
  const close = () => { setData(null); setFile(null); setSaved(false); setErr(''); onDismiss(); };
  return (
    <ModalShell visible={visible} onDismiss={close} busy={busy} icon="file-excel-outline" maxWidth={720} title="Upload Excel" subtitle="Check first, then import"
      footer={<ModalFooter onCancel={close} onSave={importNow} saving={busy} disabled={!ready || busy} label="Import Results" />}>
      <Button mode="outlined" icon="upload" loading={busy} disabled={busy} onPress={choose}>Choose Excel file</Button>
      {!!data && (data.file_errors || []).map((m) => <ErrorBox key={m} text={m} />)}
      {blocked && <InfoBox text="Fix the file errors above and upload again. Nothing was imported." />}
      {!!data && !data.records.length && <InfoBox text="No test rows found" />}
      {!!data && data.records.map((r) => (
        <View key={r.key || r.test_id} style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, padding: 10, marginTop: 8 }}>
          <Text style={{ fontWeight: '800', color: TONE[r.status] }}>{`${r.test_no} · ${r.material_name} · ${LABEL[r.status] || r.status}`}</Text>
          {!!r.material_code && <Text>{`Material Code: ${r.material_code}`}</Text>}
          {(r.tests || []).map((t) => <Text key={t.sheet}>{`${t.sheet}: ${t.result}${t.complete ? '' : ' (incomplete)'}${t.text ? ` · ${t.text}` : ''}`}</Text>)}
          {(r.errors || []).map((e, i) => <Text key={i} style={{ color: COLORS.danger }}>{`${e.sheet || ''}${e.row ? ` row ${e.row}` : ''}: ${e.message}`}</Text>)}
          {(r.notes || []).map((m) => <Text key={m} style={{ color: COLORS.warn }}>{m}</Text>)}
        </View>
      ))}
      <ErrorBox text={err} />
      {past.length > 0 && <Text style={{ fontWeight: '800', marginTop: 14 }}>Upload History</Text>}
      {past.map((h) => <Text key={h.id}>{`${h.at} · ${h.po_number ? `PO ${h.po_number}` : h.file_name || 'Excel'} · ${h.user_name} · ${h.status} · imported ${h.imported}, failed ${h.failed}, unchanged ${h.unchanged}`}</Text>)}
    </ModalShell>
  );
}