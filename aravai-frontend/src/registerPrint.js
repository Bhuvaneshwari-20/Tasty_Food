// Landscape register PDF (print dialog -> "Save as PDF"). Web only.
import { printHtml, docHead, generated, reportNo, sign } from './printDoc';
import { downloadXlsx } from './xlsx';

const SIGNS = [['Prepared By', ''], ['Verified By', ''], ['Approved By', '']];
// "Total X : 10 | In Stock : 6 | ..." from the status column, if the table has one
const counts = (noun, rows, statuses) => {
  const by = {};
  statuses.forEach((v) => { if (v) by[v] = (by[v] || 0) + 1; });
  return [[`Total ${noun}`, rows], ...Object.entries(by).slice(0, 5)];
};
const strip = (list) => `<div class="strip">${list.map(([k, v]) => `<span>${esc(k)} : ${v}</span>`).join('')}</div>`;

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const col = (key, label, extra) => ({ key, label, ...extra });
const pair = (k, group) => [col(`${k}_start`, 'Start', { group }), col(`${k}_stop`, 'Stop', { group })];

export const REPORTS = {
  batching: { title: 'BATCHING REGISTER', cols: [col('batch_no', 'BATCH NO'), col('batch_sno', 'BATCH SNO'), col('product_name', 'PRODUCT'), col('date', 'DATE'),
    ...pair('batch', 'BATCH'), ...pair('filter', 'FILTERING'), ...pair('roast', 'ROASTING'), ...pair('grind', 'GRINDER'), ...pair('mix', 'MIXER'),
    col('kg', 'KG', { sum: true }), col('status', 'STATUS')] },
  prebatch: { title: 'PRE-BATCHING REGISTER', cols: [col('plan_no', 'PLAN NO'), col('date', 'DATE'), col('time', 'TIME'), col('product_name', 'PRODUCT'),
    col('material_name', 'MATERIAL'), col('required_kg', 'REQUIRED KG', { sum: true }), col('batch_no', 'BATCH NO'), col('status', 'STATUS')] },
  sales: { title: 'SALES REGISTER', cols: [col('invoice_no', 'INVOICE NO'), col('date', 'DATE'), col('customer_name', 'CUSTOMER'),
    col('sub_total', 'TAXABLE', { sum: true }), col('gst_total', 'GST', { sum: true }), col('total_amount', 'TOTAL', { sum: true }), col('status', 'STATUS')] },
  stall: { title: 'STALL SALES REGISTER', cols: [col('date', 'DATE'), col('stall_no', 'STALL NO'), col('stall_name', 'STALL'), col('product_name', 'PRODUCT'),
    col('sold_qty', 'QTY', { sum: true }), col('selling_price', 'PRICE'), col('discount_amount', 'DISCOUNT', { sum: true }), col('total_amount', 'AMOUNT', { sum: true })] },
  purchase: { title: 'PURCHASE ORDER REGISTER', cols: [col('po_number', 'PO NO'), col('date', 'DATE'), col('vendor_name', 'VENDOR'), col('indent_no', 'INDENT NO'),
    col('total_amount', 'AMOUNT', { sum: true }), col('status', 'STATUS')] },
};

export function printRegister(type, data, from, to) {
  const { title, cols } = REPORTS[type];
  // BATCH SNO: 1, 2, 3... for the same product on the same day
  const seen = {};
  const rows = data.map((r) => {
    const k = `${r.date}|${r.product_name}`;
    seen[k] = (seen[k] || 0) + 1;
    return { ...r, batch_sno: seen[k] };
  });
  const top = [{ label: 'S.NO', span: 1, rows: 2 }];
  cols.forEach((c) => {
    const last = top[top.length - 1];
    if (c.group && last.label === c.group) last.span += 1;
    else top.push({ label: c.group || c.label, span: 1, rows: c.group ? 1 : 2 });
  });
  const th = (t) => `<th colspan="${t.span}" rowspan="${t.rows}">${t.label}</th>`;
  const body = rows.map((r, i) => `<tr><td>${i + 1}</td>${cols.map((c) => `<td>${esc(r[c.key])}</td>`).join('')}</tr>`).join('');
  // cancelled documents are listed but not added to the totals
  const live = rows.filter((r) => r.status !== 'CANCELLED');
  const total = cols.map((c) => `<td>${c.sum ? live.reduce((a, r) => a + Number(r[c.key] || 0), 0).toLocaleString('en-IN', { maximumFractionDigits: 3 }) : ''}</td>`).join('');
  return printHtml(`${title} ${from} to ${to}`, `
    <style>@page{size:A4 landscape;margin:8mm} .sheet{min-height:192mm} .reg td,.reg th{padding:3px 4px;font-size:9.5px;text-align:center;border:1px solid #333}</style>
    ${docHead(title, [['Report No', reportNo(title)], ...generated()], [['From', from], ['To', to], ...counts('Records', rows.length, rows.map((r) => r.status))])}
    <table class="reg"><thead><tr>${top.map(th).join('')}</tr><tr>${cols.filter((c) => c.group).map((c) => `<th>${c.label}</th>`).join('')}</tr></thead>
    <tbody>${body}<tr class="tot"><td>Total</td>${total}</tr></tbody></table>
    ${strip(counts('Records', rows.length, rows.map((r) => r.status)))}${sign(SIGNS)}`);
}

// any tables -> PDF (portrait for up to 7 columns, landscape for wider tables)
export const printSheets = (file, title, sheets) => {
  const wide = sheets.some((s) => s.head.length > 6);
  const all = sheets.flatMap((s) => {
    const i = s.head.findIndex((h) => /status/i.test(h));
    return i < 0 ? [] : s.rows.map((r) => r[i]);
  });
  const noun = sheets.length === 1 ? (title.split(' - ').pop() || 'Records') : 'Records';
  const summary = counts(noun, sheets.reduce((a, s) => a + s.rows.length, 0), all);
  return printHtml(file, `
  <style>${wide ? '@page{size:A4 landscape;margin:8mm} .sheet{min-height:192mm}' : ''} .reg td,.reg th{padding:4px;font-size:${wide ? 9 : 11}px;overflow-wrap:anywhere} .reg th,.reg td:first-child{text-align:center}</style>
  ${docHead(title, [['Report No', reportNo(title)], ...generated()], summary)}
  ${sheets.map((s) => `${sheets.length > 1 ? `<h3>${esc(s.name)}</h3>` : ''}<table class="reg"><thead><tr><th>S.No</th>${s.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
  <tbody>${s.rows.map((r, i) => `<tr><td>${i + 1}</td>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`).join('')}
  ${strip(summary)}${sign(SIGNS)}`);
};

// the date-range registers as Excel
export function excelRegister(type, data, from, to) {
  const { title, cols } = REPORTS[type];
  const seen = {};
  const rows = data.map((r) => {
    const k = `${r.date}|${r.product_name}`; seen[k] = (seen[k] || 0) + 1;
    const full = { ...r, batch_sno: seen[k] };
    return cols.map((c) => (c.sum ? Number(full[c.key] || 0) : full[c.key]));
  });
  downloadXlsx(`${title} ${from} to ${to}`, [{ name: title, head: cols.map((c) => (c.group ? `${c.group} ${c.label}` : c.label)), rows }]);
}
