// Reads a filled Raw Material Lab Test workbook and asks the server to check it. Nothing is saved.
import * as XLSX from 'xlsx';
import api from '../../api';
import { parseSieveGrid } from './sieveGrid';

const p2 = (n) => String(n).padStart(2, '0');
// Excel may turn a typed date into a number: give the server the text YYYY-MM-DD HH:mm
const cell = (header, x) => {
  if (header !== 'Drying Start' || typeof x !== 'number') return x;
  const d = XLSX.SSF.parse_date_code(x);
  return `${d.y}-${p2(d.m)}-${p2(d.d)} ${p2(d.H)}:${p2(d.M)}`;
};

export function readWorkbook(buffer) {
  const wb = XLSX.read(buffer, { type: 'array' });
  if (!wb.Sheets._Meta) throw new Error('This is not a downloaded Lab Test template');
  const [head, ...rest] = XLSX.utils.sheet_to_json(wb.Sheets._Meta, { header: 1 });
  const meta = rest.map((r) => JSON.parse(r[1]));
  const sheets = wb.SheetNames.filter((n) => n !== 'Instructions' && n !== '_Meta').map((name) => {
    if (name === 'Sieve') {   // block layout, see sieveGrid.js
      const { headers, rows } = parseSieveGrid(XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', blankrows: true }));
      return { name, headers, rows };
    }
    const [headers = [], ...rows] = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', blankrows: true });
    return { name, headers, rows: rows.map((r, i) => ({ row: i + 2, values: Object.fromEntries(headers.map((h, k) => [h, cell(h, r[k] ?? '')])) }))
      .filter((r) => Object.values(r.values).some((x) => String(x).trim() !== '')) };
  });
  return { [head[0]]: head[1], meta, sheets };   // po_id (raw material) or process (Pre / Post Sensory, Moisture Test)
}

export async function previewLabWorkbook(file) {
  const data = { ...readWorkbook(await file.arrayBuffer()), file_name: file.name };
  if (!data.po_id) throw new Error('This is not a Raw Material Lab Test template. Upload it on the page where it was downloaded');
  return { data, preview: (await api.post('/lab-tests/excel/preview', data)).data.data };
}
export const importLabWorkbook = async (data) => (await api.post('/lab-tests/excel/import', data)).data.data;
export const labImportHistory = async () => (await api.get('/lab-tests/excel/history')).data.data;