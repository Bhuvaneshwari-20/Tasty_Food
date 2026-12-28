// Excel of Pre Sensory Process, Post Sensory Process and Moisture Test (web only). Same steps as the Raw Material Lab Test file.
import * as XLSX from 'xlsx';
import api from '../../api';
import { add, addSieve } from './excelTemplate';
import { readWorkbook } from './excelRead';

const url = (process, step) => `/lab-tests/process-excel/${process.toLowerCase()}/${step}`;
const sieveTop = (t, num) => [
  ['Sample ID', t.id, 'Sample No', t.no, 'Batch No', t.group, 'Product', t.name],
  ['', '', '', '', 'Sieve Sample Weight (g)', num(t.sample_g), 'Result', t.result, 'Observations', t.observations],
];

export function buildProcessWorkbook(d) {
  const wb = XLSX.utils.book_new();
  const help = [
    [d.title, 'Lab test Excel'], [],
    ['Fill the columns on each test sheet. Do not change the headers or the columns marked "Do not change".'],
    ['Leave a row empty when it is not tested yet. A blank cell never erases a saved value.'],
    ['Importing only saves the results. Submit for Approval on the screen after the import.'], [],
    ['Sheet', 'Column', 'Instruction / format'],
    ...d.sheets.flatMap((s) => s.columns.filter((c) => c.note).map((c) => [s.name, c.header, c.note])),
  ];
  if (d.skipped.length) help.push([], ['Not included', 'Name', 'Reason'], ...d.skipped.map((s) => [s.test_no, s.material_name, s.reason]));
  add(wb, 'Instructions', help);
  d.sheets.forEach((s) => (s.code === 'SIEVE' ? addSieve(wb, s, sieveTop)
    : add(wb, s.name, [s.columns.map((c) => c.header), ...s.rows.map((r) => s.columns.map((c) => r[c.key] ?? ''))])));
  // hidden sheet: what was saved at download time, so the import can refuse an outdated file
  add(wb, '_Meta', [['process', d.process], ...d.meta.map((m) => [m.key, JSON.stringify(m)])]);
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ Hidden: n === '_Meta' ? 1 : 0 })) };
  return wb;
}

// refId = only this Pre Sensory plan / this sample
export async function downloadProcessTemplate(process, refId) {
  const d = (await api.get(url(process, 'template'), { params: { ref: refId || undefined } })).data.data;
  const t = new Date(); const p2 = (n) => String(n).padStart(2, '0');
  XLSX.writeFile(buildProcessWorkbook(d), `${process.toLowerCase().replace('_', '-')}-lab-test-${d.name ? `${String(d.name).replace(/[^A-Za-z0-9_-]+/g, '-')}-` : ''}${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}.xlsx`);
}
export async function previewProcess(process, file) {
  const data = { ...readWorkbook(await file.arrayBuffer()), file_name: file.name };
  return { data, preview: (await api.post(url(process, 'preview'), data)).data.data };
}
export const importProcess = async (process, data) => (await api.post(url(process, 'import'), data)).data.data;
export const processHistory = async (process) => (await api.get(url(process, 'history'))).data.data;
