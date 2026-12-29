// Date picker + Excel template / bulk upload for "Bundle sizes" (web).
import React, { useState } from 'react';
import { View, Platform, TextInput } from 'react-native';
import { Text, Button } from 'react-native-paper';
import * as XLSX from 'xlsx';
import { COLORS } from '../theme';

// No ID column: a row is matched by Product + Size. Found = update it, not found = new pack size.
const COLUMNS = ['Product', 'Size', 'HSN code', 'Packets per bag', 'From (DD-MM-YYYY)', 'To (DD-MM-YYYY)'];
const [PRODUCT, SIZE, HSN, PACKETS, FROM, TO] = COLUMNS;

const flip = (s) => (s ? String(s).split('-').reverse().join('-') : '');   // YYYY-MM-DD <-> DD-MM-YYYY
const cell = (x) => String(x ?? '').trim();

// Excel cell (text or real Excel date) -> DD-MM-YYYY, '' if empty, null if wrong
function toDate(x) {
  if (typeof x === 'number') return flip(new Date(Math.round((x - 25569) * 86400000)).toISOString().slice(0, 10));
  const t = cell(x);
  if (!t) return '';
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (!m) return null;
  const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? flip(iso) : null;
}

// "10 GM" / "10gm" / "10G" / "1 KG" -> grams, null if not a size
function sizeGrams(s) {
  const m = /^(\d+(?:\.\d+)?)\s*(GM|G|KG)$/i.exec(cell(s));
  if (!m) return null;
  const n = Number(m[1]);
  const g = m[2].toUpperCase() === 'KG' ? n * 1000 : n;
  return g > 0 ? g : null;
}

// Excel rows -> boxes to fill in the popup ("rateId:field" -> text) + new products / pack sizes.
// Empty cell = leave as it is.
export function readRows(rows, items) {
  const errors = [];
  const newRows = [];   // every row to add or update
  const seen = {};      // "product|grams|from" -> Excel row
  const keyOf = (r) => `${cell(r[PRODUCT]).toLowerCase()}|${sizeGrams(r[SIZE])}`;
  const count = {};
  rows.forEach((r) => { count[keyOf(r)] = (count[keyOf(r)] || 0) + 1; });

  rows.forEach((r, i) => {
    const line = `Row ${i + 2}`;
    const name = cell(r[PRODUCT]);
    if (!name && !cell(r[SIZE])) return;   // empty row
    const grams = sizeGrams(r[SIZE]);
    if (!name || !grams) { errors.push(`${line}: needs Product and Size like "10 GM"`); return; }

    const hsn = cell(r[HSN]);
    if (hsn && !/^\d{4,8}$/.test(hsn)) { errors.push(`${line}: HSN code must be 4 to 8 digits`); return; }
    const packets = cell(r[PACKETS]);
    if (packets && !/^[1-9]\d{0,6}$/.test(packets)) { errors.push(`${line}: Packets per bag must be a whole number`); return; }
    const from = toDate(r[FROM]);
    const to = toDate(r[TO]);
    if (from === null || to === null) { errors.push(`${line}: From / To is not a valid date`); return; }

    const key = keyOf(r);
    const many = count[key] > 1;
    if (many && !from) { errors.push(`${line}: ${name} has more than one row, so each needs a From date`); return; }
    if (seen[`${key}|${from}`]) { errors.push(`${line}: same size and From date as row ${seen[`${key}|${from}`]}`); return; }
    seen[`${key}|${from}`] = i + 2;

    const it = items.find((x) => String(x.product_name).trim().toLowerCase() === name.toLowerCase() && Number(x.weight_grams) === grams);
    const unchanged = it && !many
      && [[hsn, it.hsn_code], [packets, it.pcs_per_bundle], [from, it.from_date], [to, it.to_date]]
        .every(([excel, saved]) => !excel || excel === String(saved ?? ''));
    if (unchanged) return;

    newRows.push({ product_name: name, size: cell(r[SIZE]), hsn_code: hsn, pcs_per_bundle: packets, from_date: flip(from), to_date: flip(to) });
  });

  newRows.sort((a, b) => a.from_date.localeCompare(b.from_date));   // oldest period first
  return { updates: {}, errors, newRows };
}
function downloadTemplate(items) {
  const rows = [...items]
    .sort((a, b) => a.product_name.localeCompare(b.product_name) || a.weight_grams - b.weight_grams)
    .map((x) => ({
      [PRODUCT]: x.product_name, [SIZE]: x.packing_size_label,
      [HSN]: x.hsn_code || '', [PACKETS]: x.pcs_per_bundle || '',
      [FROM]: x.from_date || '', [TO]: x.to_date || '',
    }));
  const sheet = XLSX.utils.json_to_sheet(rows, { header: COLUMNS });
  sheet['!cols'] = [26, 10, 12, 16, 20, 20].map((wch) => ({ wch }));
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'Bundle sizes');
  XLSX.writeFile(book, 'bundle-sizes-template.xlsx');
}

// onApply(updates, newRows)
export function ExcelButtons({ items, canEdit, onApply }) {
  const [msg, setMsg] = useState(null);   // { bad, text }
  if (Platform.OS !== 'web') return null;

  const read = async (file) => {
    try {
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const rows = XLSX.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], { defval: '', raw: true });
      if (!rows.length || !(PRODUCT in rows[0]) || !(SIZE in rows[0])) { setMsg({ bad: true, text: 'Use the downloaded template. The Product / Size columns are missing.' }); return; }
      const { updates, errors, newRows } = readRows(rows, items);
      if (errors.length) { setMsg({ bad: true, text: `Nothing filled in. Correct the file and upload again:\n${errors.slice(0, 8).join('\n')}` }); return; }
      const n = Object.entries(updates).filter(([k, val]) => {
        const [id, f] = k.split(':');
        const it = items.find((x) => String(x.id) === id);
        return String(val) !== String(it?.[f] ?? '');
      }).length;
      onApply(updates, newRows);
      setMsg(n || newRows.length
        ? { bad: false, text: `File read. ${n} box${n === 1 ? '' : 'es'} changed, ${newRows.length} new. Check them, then press Save.` }
        : { bad: true, text: 'File read, but nothing is different from what is saved. Change or fill Packets per bag, HSN or dates, or add a new row, in the Excel first.' });
    } catch (e) { setMsg({ bad: true, text: 'Could not read this file.' }); }
  };

  const pick = () => {
    const el = document.createElement('input');
    el.type = 'file';
    el.accept = '.xlsx,.xls,.csv';
    el.onchange = () => { if (el.files[0]) read(el.files[0]); };
    el.click();
  };

  return (
    <View style={{ marginBottom: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        <Button mode="outlined" icon="download" onPress={() => downloadTemplate(items)} disabled={!items.length} textColor={COLORS.textSoft} style={{ borderRadius: 10, borderColor: COLORS.border, marginRight: 8 }}>Download template</Button>
        {!!canEdit && <Button mode="outlined" icon="upload" onPress={pick} disabled={!items.length} textColor={COLORS.primary} style={{ borderRadius: 10, borderColor: COLORS.border }}>Upload Excel</Button>}
      </View>
      {!!msg && <Text style={{ color: msg.bad ? COLORS.danger : COLORS.ok, fontWeight: '600', fontSize: 12.5, marginTop: 6 }}>{msg.text}</Text>}
    </View>
  );
}

// value and onChange use DD-MM-YYYY; on web the browser shows a calendar
export function DateInput({ value, onChange, disabled, label, style }) {
  if (Platform.OS !== 'web') {
    return <TextInput value={value} editable={!disabled} onChangeText={onChange} placeholder="DD-MM-YYYY" maxLength={10} accessibilityLabel={label} style={style} />;
  }
  const iso = /^\d{2}-\d{2}-\d{4}$/.test(value) ? flip(value) : '';
  return React.createElement('input', {
    type: 'date', value: iso, disabled, 'aria-label': label,
    onChange: (e) => onChange(flip(e.target.value)),
    style: {
      height: 40, width: '100%', boxSizing: 'border-box', borderRadius: 10, borderWidth: 1, borderStyle: 'solid',
      borderColor: style.borderColor, background: '#fff', padding: '0 6px', fontSize: 12, fontWeight: 700,
      color: style.color, fontFamily: 'inherit',
    },
  });
}