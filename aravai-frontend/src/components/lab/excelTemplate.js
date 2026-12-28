// Builds the Raw Material Lab Test workbook from GET /lab-tests/excel/template (web only, same xlsx package as MaterialBulkModal).
import * as XLSX from 'xlsx';
import api from '../../api';

const widths = (rows) => rows[0].map((_, i) => ({ wch: Math.min(45, Math.max(12, ...rows.map((r) => String(r[i] ?? '').length + 2))) }));
export const add = (wb, name, rows) => {
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = widths(rows);
  XLSX.utils.book_append_sheet(wb, ws, name);
};

// Sieve sheet drawn like the screen: one block per Lab Test. Type only gms, sample weight, BD, code, result; the rest are formulas.
// top = the two heading rows of a block. The Pre / Post Sensory file (processExcel.js) gives its own; the sample weight must stay in column F.
const rawTop = (t, num) => [
  ['Lab Test ID', t.test_id, 'Test No', t.test_no, 'PO Number', t.po_number, 'Material Name', t.material_name],
  ['Default Code (suggestion)', t.default_code, 'Actual Material Code', t.actual_material_code, 'Sieve Sample Weight (g)', num(t.sample_g), 'Result', t.result, 'Observations', t.observations],
];
export const addSieve = (wb, s, topRows = rawTop) => {
  const rows = []; const merges = [];
  const merge = (r1, c1, r2, c2) => merges.push({ s: { r: r1, c: c1 }, e: { r: r2, c: c2 } });
  const num = (x) => (x === '' || x == null ? '' : Number.isFinite(Number(x)) ? Number(x) : x);
  const calc = (f) => ({ t: 's', v: '', f });
  s.rows.forEach((t) => {
    const top = rows.length;
    rows.push(...topRows(t, num));
    rows.push(['Sieve', '', '', '', 'Wt. of powder retained', '', '', 'Passing through', '', 'Retained', '', 'BD']);
    rows.push(['Mesh size', 'Sieve size', 'Sieve opening', 'd = (a+b)/2', 'gms', '%', 'n × d', 'gms', '%', 'gms', '%', '(Bulk Density)']);
    merge(top + 2, 0, top + 2, 3); merge(top + 2, 4, top + 2, 6); merge(top + 2, 7, top + 2, 8); merge(top + 2, 9, top + 2, 10);
    const n = t.mesh_rows.length;
    const first = top + 5; const last = first + n - 1;   // Excel row numbers of the mesh rows
    const W = `$F$${top + 2}`;
    t.mesh_rows.forEach((m, i) => {
      const r = first + i; const sum = `SUM(E$${first}:E${r})`;
      const when = (f) => calc(`IF(OR(E${r}="",N(${W})=0),"",${f})`);
      rows.push([m.mesh, m.sieve_micron, m.opening_mm, m.d_mm, num(t[`mesh_${m.mesh}`]),
        when(`ROUND(E${r}/${W}*100,2)`), when(`ROUND(F${r}*D${r},2)`),
        when(`ROUND(${W}-${sum},2)`), when(`ROUND(100-${sum}/${W}*100,2)`),
        when(`ROUND(${sum},2)`), when(`ROUND(${sum}/${W}*100,2)`), i === 0 ? num(t.bd) : '']);
    });
    merge(first - 1, 11, last - 1, 11);
    rows.push(['Total', '', '', '', calc(`SUM(E${first}:E${last})`), calc(`SUM(F${first}:F${last})`), calc(`SUM(G${first}:G${last})`)]);
    rows.push(['Average', '', '', '', calc(`IF(COUNT(G${first}:G${last})=${n},ROUND(SUM(G${first}:G${last})/${n},2),"")`)]);
    rows.push([]);
  });
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!merges'] = merges;
  ws['!cols'] = [24, 16, 20, 18, 22, 14, 14, 16, 14, 14, 10, 18].map((wch) => ({ wch }));
  XLSX.utils.book_append_sheet(wb, ws, s.name);
};

export function buildWorkbook(d) {
  const wb = XLSX.utils.book_new();
  const help = [
    ['Raw Material Lab Test', `PO ${d.po_number}`], [],
    ['Fill the columns on each test sheet. Do not change headers, Lab Test ID, Test No, PO Number or Material Name.'],
    ['Result is optional (PASS / FAIL). Blank keeps the saved result, or PENDING for a new test.'],
    ['Importing does not submit or approve a test.'], [],
    ['Sheet', 'Column', 'Instruction / format'],
    ...d.sheets.flatMap((s) => s.columns.filter((c) => c.note).map((c) => [s.name, c.header, c.note])),
  ];
  if (d.skipped.length) help.push([], ['Not included', 'Material', 'Reason'], ...d.skipped.map((s) => [s.test_no, s.material_name, s.reason]));
  add(wb, 'Instructions', help);
  d.sheets.forEach((s) => (s.code === 'SIEVE' ? addSieve(wb, s) : add(wb, s.name, [s.columns.map((c) => c.header), ...s.rows.map((r) => s.columns.map((c) => r[c.key] ?? ''))])));
  // hidden sheet: what was saved at download time, so the import can refuse an outdated file
  add(wb, '_Meta', [['po_id', d.po_id], ...d.meta.map((m) => [m.test_id, JSON.stringify(m)])]);
  wb.Workbook = { Sheets: wb.SheetNames.map((n) => ({ Hidden: n === '_Meta' ? 1 : 0 })) };
  return wb;
}

export async function downloadLabTemplate(poId) {
  const d = (await api.get('/lab-tests/excel/template', { params: { po_id: poId } })).data.data;
  XLSX.writeFile(buildWorkbook(d), `lab-test-${String(d.po_number).replace(/[^A-Za-z0-9_-]+/g, '-')}.xlsx`);
}