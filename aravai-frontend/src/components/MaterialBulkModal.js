import React, { useEffect, useState } from 'react';
import { View, ScrollView, Pressable, Platform } from 'react-native';
import { Text } from 'react-native-paper';
import { MaterialCommunityIcons as MCI } from '@expo/vector-icons';
import * as XLSX from 'xlsx';
import api, { errMsg } from '../api';
import ModalShell from './ModalShell';
import { ErrorBox, InfoBox, ModalFooter } from './FormBits';
import { COLORS } from '../theme';

/* Bulk upload of materials from an Excel file (.xlsx / .xls / .csv).
 * Columns (first row = headers, any order):  Material name *  |  Material code  |  Low stock level
 * The file is read in the browser and CHECKED on the server before anything is saved (POST /materials/bulk with check = true).
 * Problem rows are shown in red; the Add button stays disabled until the file has no problem. Add saves everything in ONE call.
 * Needs the `xlsx` package:  npm install xlsx   (web only: the file picker is the browser's) */
const HEAD = { name: ['materialname', 'name', 'material'], code: ['materialcode', 'code', 'sku'], low: ['lowstocklevel', 'lowstock', 'minimumstock', 'minstock'] };
const LABEL = { name: 'Material name', code: 'Material code', low: 'Low stock level' };
const key = (h) => String(h || '').toLowerCase().replace(/[^a-z]/g, '');
const pickCol = (row, names) => { const k = Object.keys(row).find((x) => names.includes(key(x))); return k === undefined ? '' : row[k]; };
// the code is NOT cleaned here: a wrong code is reported by the check instead of being silently changed
const cleanCode = (t) => String(t || '').trim().toUpperCase();

// which columns of the first row are used (found) and which are not (ignored)
const headerInfo = (wb) => {
  const ws = wb.Sheets[wb.SheetNames[0]];
  const head = ((XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' })[0]) || []).map((h) => String(h || '').trim());
  const found = {}; const ignored = [];
  head.forEach((h, i) => {
    if (!h) return;
    const g = Object.keys(HEAD).find((x) => HEAD[x].includes(key(h)));
    const col = XLSX.utils.encode_col(i);
    if (!g) ignored.push(`${col} (${h})`);
    else (found[g] = found[g] || []).push(col);
  });
  return { found, ignored };
};

export default function MaterialBulkModal({ visible, onDismiss, onDone }) {
  const [rows, setRows] = useState([]);       // [{ material_name, sku, minimum_stock }]
  const [fileName, setFileName] = useState('');
  const [problems, setProblems] = useState([]); // [{ row, message }] from the server check (nothing is saved while there are any)
  const [note, setNote] = useState('');          // columns of the file that are not used
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => { if (visible) { setRows([]); setFileName(''); setProblems([]); setErr(''); setNote(''); setChecking(false); setSaving(false); } }, [visible]);

  const choose = () => {
    if (Platform.OS !== 'web') { setErr('Excel upload works in the web version. Open the app in the browser.'); return; }
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.xlsx,.xls,.csv';
    input.onchange = async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      setErr(''); setProblems([]); setNote(''); setRows([]); setFileName('');
      try {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const { found, ignored } = headerInfo(wb);
        if (!found.name) { setErr('"Material name" column not found. The first row must have the headers: Material name, Material code, Low stock level'); return; }
        const dups = Object.entries(found).filter(([, c]) => c.length > 1);
        if (dups.length) {
          setErr(`${dups.map(([g, c]) => `"${LABEL[g]}" appears in columns ${c.join(', ')}`).join('. ')}. Keep only one column for each, then choose the file again`);
          return;
        }
                const list = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' });
        const out = list.map((r) => ({ material_name: String(pickCol(r, HEAD.name)).trim().replace(/\s+/g, ' '), sku: cleanCode(pickCol(r, HEAD.code)), minimum_stock: pickCol(r, HEAD.low) }))
          .filter((r) => r.material_name || r.sku || r.minimum_stock !== '');
        if (!out.length) { setErr('No rows found below the headers'); return; }
        if (out.length > 500) { setErr(`The file has ${out.length} rows. Upload at most 500 materials at a time`); return; }
        setRows(out); setFileName(file.name);
        if (ignored.length) setNote(`Not used (ignored): column ${ignored.join(', ')}`);
        setChecking(true);
        const res = (await api.post('/materials/bulk', { rows: out, check: true })).data.data;   // checks only, nothing is saved
        setProblems(res.errors || []);
      } catch (e) { setErr(e.response ? errMsg(e) : 'Could not read this file. Use an .xlsx, .xls or .csv file'); }
      setChecking(false);
    };
    input.click();
  };

  const template = () => {
    if (Platform.OS !== 'web') return;
    const ws = XLSX.utils.aoa_to_sheet([['Material name', 'Material code', 'Low stock level'], ['Cumin', 'CUM', 5], ['Turmeric', 'TUR', '']]);
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Materials');
    XLSX.writeFile(wb, 'material-upload-template.xlsx');
  };

  const save = async () => {
    if (!rows.length) { setErr('Choose an Excel file first'); return; }
    setSaving(true); setErr(''); setProblems([]);
    try {
      const res = (await api.post('/materials/bulk', { rows })).data.data;
      setSaving(false);
      onDone && onDone(res.created);
    } catch (e) {
      setSaving(false);
      const p = e.response && e.response.data && e.response.data.errors;
      if (Array.isArray(p) && p.length) setProblems(p); else setErr(errMsg(e));
    }
  };

  const bad = new Map(problems.map((p) => [p.row, p.message]));
  return (
    <ModalShell visible={visible} onDismiss={onDismiss} busy={saving} icon="file-excel-outline" maxWidth={720} title="Upload Materials from Excel"
      subtitle="Many materials at once"
      footer={<ModalFooter onCancel={onDismiss} onSave={save} saving={saving} disabled={!rows.length || checking || problems.length > 0}
        label={rows.length ? `Add ${rows.length} materials` : 'Add materials'} />}>
      <InfoBox text="First row = headers: Material name (required), Material code, Low stock level. Unit is chosen later, when stock is received. If any row has a problem, nothing is saved." />
      {!!note && <InfoBox text={note} />}
      <View style={{ flexDirection: 'row', marginVertical: 10, alignItems: 'center' }}>
        <Pressable onPress={choose} style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, paddingHorizontal: 14, height: 40, backgroundColor: '#fff' }}>
          <MCI name="upload" size={17} color={COLORS.primary} /><Text style={{ marginLeft: 8, fontWeight: '700', color: COLORS.text }}>{fileName ? 'Choose another file' : 'Choose Excel file'}</Text>
        </Pressable>
        <Pressable onPress={template} style={{ marginLeft: 14 }}><Text style={{ color: COLORS.primary, fontWeight: '700' }}>Download template</Text></Pressable>
        {!!fileName && <Text style={{ marginLeft: 14, color: COLORS.grey, flex: 1 }} numberOfLines={1}>{fileName}</Text>}
      </View>
      {checking && <Text style={{ color: COLORS.grey, fontWeight: '700', marginVertical: 6 }}>Checking the rows…</Text>}
      {rows.length > 0 && !checking && !problems.length && !err && (
        <Text style={{ color: COLORS.ok, fontWeight: '800', marginVertical: 6 }}>{`All ${rows.length} rows are OK. Press "Add ${rows.length} materials".`}</Text>
      )}
      {rows.length > 0 && (
        <View style={{ borderWidth: 1, borderColor: COLORS.border, borderRadius: 10, overflow: 'hidden' }}>
          <View style={{ flexDirection: 'row', backgroundColor: COLORS.surface2, paddingVertical: 8, paddingHorizontal: 10 }}>
            <Text style={{ width: 36, fontWeight: '800', fontSize: 11 }}>#</Text>
            <Text style={{ flex: 2, fontWeight: '800', fontSize: 11 }}>MATERIAL</Text>
            <Text style={{ flex: 1, fontWeight: '800', fontSize: 11 }}>CODE</Text>
            <Text style={{ flex: 1, fontWeight: '800', fontSize: 11, textAlign: 'right' }}>LOW STOCK</Text>
          </View>
          <ScrollView style={{ maxHeight: 300 }} nestedScrollEnabled>
            {rows.map((r, i) => (
              <View key={i} style={{ paddingVertical: 7, paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: COLORS.border, backgroundColor: bad.has(i + 2) ? COLORS.dangerBg : '#fff' }}>
                <View style={{ flexDirection: 'row' }}>
                  <Text style={{ width: 36, color: COLORS.grey }}>{i + 1}</Text>
                  <Text style={{ flex: 2, fontWeight: '700' }} numberOfLines={1}>{r.material_name || '-'}</Text>
                  <Text style={{ flex: 1 }}>{r.sku || '-'}</Text>
                  <Text style={{ flex: 1, textAlign: 'right' }}>{r.minimum_stock === '' ? '-' : String(r.minimum_stock)}</Text>
                </View>
                {bad.has(i + 2) && <Text style={{ color: COLORS.danger, fontSize: 12, fontWeight: '700', marginTop: 2 }}>{bad.get(i + 2)}</Text>}
              </View>
            ))}
          </ScrollView>
        </View>
      )}
      {problems.length > 0 && <ErrorBox text={`${problems.length} row${problems.length > 1 ? 's have' : ' has'} a problem (shown in red). Fix the Excel file and choose it again. Nothing was saved.`} />}
      <ErrorBox text={err} />
    </ModalShell>
  );
}