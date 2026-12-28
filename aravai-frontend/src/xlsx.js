// Small .xlsx writer (no library): sheets = [{ name, head: [..], rows: [[..]] }]  -  each sheet is one tab at the bottom
// optional per sheet: fit = columns as wide as their text and a bold, fixed heading row; boldRows = [true / false per row]
const x = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const le = (v, n) => Array.from({ length: n }, (_, i) => (v >>> (8 * i)) & 255);
function zip(files) { // stored, uncompressed
  const enc = new TextEncoder(); const parts = []; const dir = []; let off = 0;
  files.forEach(([name, text]) => {
    const n = enc.encode(name); const d = enc.encode(text);
    const meta = [...le(20, 2), ...le(0x800, 2), ...le(0, 2), ...le(0, 2), ...le(33, 2), ...le(crc32(d), 4), ...le(d.length, 4), ...le(d.length, 4), ...le(n.length, 2), ...le(0, 2)];
    const local = new Uint8Array([...le(0x04034b50, 4), ...meta]);
    parts.push(local, n, d);
    dir.push(new Uint8Array([...le(0x02014b50, 4), ...le(20, 2), ...meta, ...le(0, 2), ...le(0, 2), ...le(0, 2), ...le(0, 4), ...le(off, 4)]), n);
    off += local.length + n.length + d.length;
  });
  const size = dir.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([...le(0x06054b50, 4), ...le(0, 4), ...le(files.length, 2), ...le(files.length, 2), ...le(size, 4), ...le(off, 4), ...le(0, 2)]);
  return [...parts, ...dir, end];
}
const cell = (v, bold) => { const b = bold ? ' s="1"' : ''; return typeof v === 'number' && Number.isFinite(v) ? `<c${b}><v>${v}</v></c>` : `<c${b} t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`; };
const layout = (s) => (!s.fit ? '' : `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${s.head.map((h, i) =>
  `<col min="${i + 1}" max="${i + 1}" width="${Math.min(Math.max(String(h).length, ...s.rows.map((r) => String(r[i] ?? '').length)) + 3, 45)}" customWidth="1"/>`).join('')}</cols>`);
export function xlsxParts(sheets) {
  const used = new Set();
  const names = sheets.map((s, i) => {
    let n = String(s.name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Sheet';
    if (used.has(n.toLowerCase())) n = `${n} ${i + 1}`;
    used.add(n.toLowerCase()); return n;
  });
  const NS = 'http://schemas.openxmlformats.org'; const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${CT}.styles+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${names.length + 1}" Type="${NS}/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `<styleSheet xmlns="${NS}/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf fontId="0" xfId="0"/><xf fontId="1" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${NS}/spreadsheetml/2006/main">${layout(s)}<sheetData>${[s.head, ...s.rows].map((r, k) => `<row>${r.map((v) => cell(v, k ? s.boldRows && s.boldRows[k - 1] : s.fit)).join('')}</row>`).join('')}</sheetData></worksheet>`]),
  ]);
}
export function downloadXlsx(file, sheets) {
  const url = URL.createObjectURL(new Blob(xlsxParts(sheets), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = `${file}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
