// Small .xlsx writer (no library): sheets = [{ name, head: [..], rows: [[..]] }]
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
const cell = (v) => (typeof v === 'number' && Number.isFinite(v) ? `<c><v>${v}</v></c>` : `<c t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`);
export function xlsxParts(sheets) {
  const used = new Set();
  const names = sheets.map((s, i) => {
    let n = String(s.name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 28) || 'Sheet';
    if (used.has(n.toLowerCase())) n = `${n} ${i + 1}`;
    used.add(n.toLowerCase()); return n;
  });
  const NS = 'http://schemas.openxmlformats.org'; const CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
  return zip([
    ['[Content_Types].xml', `<Types xmlns="${NS}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${CT}.sheet.main+xml"/>${names.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${CT}.worksheet+xml"/>`).join('')}</Types>`],
    ['_rels/.rels', `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `<Relationships xmlns="${NS}/package/2006/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}</Relationships>`],
    ...sheets.map((s, i) => [`xl/worksheets/sheet${i + 1}.xml`, `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetData>${[s.head, ...s.rows].map((r) => `<row>${r.map(cell).join('')}</row>`).join('')}</sheetData></worksheet>`]),
  ]);
}
export function downloadXlsx(file, sheets) {
  const url = URL.createObjectURL(new Blob(xlsxParts(sheets), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a'); a.href = url; a.download = `${file}.xlsx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
