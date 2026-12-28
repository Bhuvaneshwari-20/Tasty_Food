// Shared bits of the Purchase screens: Indent -> Quotation (optional) -> Purchase Order -> GRN -> Vendor Payment
import { useCallback, useEffect, useState } from 'react';
import api from './api';
import * as XLSX from 'xlsx-js-style';
export const INDENT_TYPES = [
  { value: 'RAW_MATERIAL', label: 'Raw Material', icon: 'package-variant' },
  { value: 'MACHINE', label: 'Company Machine', icon: 'cog' },
  { value: 'OTHER', label: 'Other', icon: 'dots-horizontal-circle-outline' },
];
export const typeLabel = (t) => (INDENT_TYPES.find((x) => x.value === t) || {}).label || t;

// status -> label + Badge tone, per document
export const STATUS = {
  indent: {
    PENDING: ['Pending approval', 'warn'], APPROVED: ['Approved', 'green'], QUOTATION_RECEIVED: ['Quotations received', 'primary'],
    PARTIALLY_ORDERED: ['Partly ordered', 'warn'], PO_CREATED: ['Fully ordered', 'ok'], REJECTED: ['Rejected', 'danger'],
    CLOSED: ['Closed', 'grey'], CANCELLED: ['Cancelled', 'grey'], DRAFT: ['Draft', 'grey'],
  },
  quotation: {
    SUBMITTED: ['Pending approval', 'warn'], APPROVED: ['Selected', 'ok'], REJECTED: ['Rejected', 'danger'], CANCELLED: ['Cancelled', 'grey'], PO_CREATED: ['PO created', 'ok'],
  },
  po: {
    PENDING_APPROVAL: ['Pending approval', 'warn'], APPROVED: ['Approved', 'green'], ISSUED: ['Issued', 'green'], PARTIALLY_RECEIVED: ['Partly received', 'warn'],
    COMPLETED: ['Completed', 'ok'], CLOSED: ['Closed (short)', 'grey'], REJECTED: ['Rejected', 'danger'], CANCELLED: ['Cancelled', 'grey'], DRAFT: ['Draft', 'grey'],
  },
  payment: { UNPAID: ['Unpaid', 'danger'], PARTIALLY_PAID: ['Partly paid', 'warn'], PAID: ['Paid', 'ok'] },
  posted: { POSTED: ['Posted', 'ok'], CANCELLED: ['Cancelled', 'grey'] },
  pay: { PENDING: ['Waiting approval', 'warn'], POSTED: ['Final · approved', 'ok'], REJECTED: ['Rejected', 'danger'], CANCELLED: ['Cancelled', 'grey'] },
};
export const statusOf = (doc, s) => {
  const x = (STATUS[doc] || {})[s];
  return { label: x ? x[0] : String(s || '').replace(/_/g, ' '), tone: x ? x[1] : 'grey' };
};

export const PAYMENT_TYPES = [
  { value: 'ADVANCE', label: 'Advance' }, { value: 'PARTIAL', label: 'Partial' }, { value: 'FINAL', label: 'Final' },
];
export const PAYMENT_MODES = [
  { value: 'BANK_TRANSFER', label: 'Bank transfer (NEFT / RTGS)' }, { value: 'UPI', label: 'UPI' },
  { value: 'CHEQUE', label: 'Cheque' }, { value: 'CASH', label: 'Cash' }, { value: 'OTHER', label: 'Other' },
];
export const modeLabel = (m) => (PAYMENT_MODES.find((x) => x.value === m) || {}).label || m;

export const VENDOR_PAY_MODES = [
  { value: 'BANK_TRANSFER', label: 'Online payment' },
  { value: 'CHEQUE', label: 'Cheque' },
  { value: 'CASH', label: 'Cash' },
];
export const vendorModeLabel = (m) => (m === 'BANK_TRANSFER' ? 'Online payment' : modeLabel(m));

// Same maths as the server (utils/purchaseCommon.js) - only used to preview totals while typing
const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
export function priceLine(qty, rate, disc, gst) {
  const gross = r2(Number(qty || 0) * Number(rate || 0));
  const discount = r2(gross * (Number(disc || 0) / 100));
  const taxable = r2(gross - discount);
  const g = r2(taxable * (Number(gst || 0) / 100));
  return { gross, discount, taxable, gst: g, total: r2(taxable + g) };
}
export function totals(lines, ...charges) {
  const sub = r2(lines.reduce((s, l) => s + l.taxable, 0));
  const gst = r2(lines.reduce((s, l) => s + l.gst, 0));
  const extra = charges.reduce((s, c) => s + Number(c || 0), 0);
  return { sub, gst, total: r2(sub + gst + extra) };
}

// Dropdown data (materials / vendors / machines / units). Loaded once per app session, shared by every purchase form.
let cache = null;
let pending = null;
export function usePurchaseLookups(enabled = true) {
  const [data, setData] = useState(cache);
  const [error, setError] = useState('');
  const load = useCallback(async (force) => {
    if (cache && !force) { setData(cache); return; }
    try {
      pending = pending || api.get('/purchase/lookups').then((r) => r.data.data);
      cache = await pending;
      setData(cache); setError('');
    } catch (e) { setError(e.response?.data?.message || e.message); } finally { pending = null; }
  }, []);
  useEffect(() => { if (enabled) load(true); }, [enabled, load]); // refreshed each time a form opens (new vendors / materials)
  return { data, error, reload: () => load(true) };
}

export const num = (s) => (s === '' || s === null || s === undefined ? 0 : Number(s));
export const qtyText = (n, unit) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ''}`;

// Vendor e-mail state of a quotation / PO: { label, tone } or null when nothing was tried yet
export const emailState = (doc) => {
  if (!doc || !doc.email_status) return null;
  const sent = /^Sent/i.test(doc.email_status);
  return { label: sent ? 'Email sent' : 'Email not sent', tone: sent ? 'ok' : 'warn', text: doc.email_status };
};
// toast text after an approval that tried to e-mail the vendor
export const emailToast = (email, base) => {
  if (!email) return base;
  return `${base}. ${email.sent ? `Vendor e-mailed (${String(email.message || '').replace(/^Sent to /, '')})` : String(email.message || 'E-mail not sent')}`;
};

// GRN quality check result
export const QC = {
  ACCEPTED: { label: 'All accepted', tone: 'ok' },
  PARTIAL: { label: 'Part rejected', tone: 'warn' },
  REJECTED: { label: 'Rejected', tone: 'danger' },
};

// Ready-made PO terms (ticked ones are saved in standard_terms, one per line)
export const PO_TERMS = [
  'Material must match the approved sample and specification.',
  'Goods are subject to our quality check. Rejected goods will be returned at the vendor\'s cost.',
  'Please quote this PO number on the invoice and the delivery challan.',
  'Deliver by the expected date. Inform us in advance of any delay.',
  'Every bag / package must carry the batch number and the packing date.',
  'Payment as per the agreed terms, after receipt of the goods and the invoice.',
];

// YYYY-MM-DD + n days
export const addDays = (ymd, n) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd || '') || !(Number(n) >= 0)) return '';
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + Number(n));
  return d.toISOString().slice(0, 10);
};

// Excel-friendly CSV download on the web (UTF-8 with BOM). columns: [{ title, value(row) }]
export function downloadCsv(filename, columns, rows) {
  if (typeof document === 'undefined') return false;
  const cell = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => cell(c.title)).join(','), ...rows.map((r) => columns.map((c) => cell(c.value(r))).join(','))];
  const blob = new Blob([`﻿${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

// Company block for printouts (GET /meta/company), loaded once
let companyCache = null;
export async function loadCompany() {
  if (companyCache) return companyCache;
  try { companyCache = (await api.get('/meta/company')).data.data; } catch (e) { companyCache = { name: 'Aravai Masala' }; }
  return companyCache;
}

// slow calls (approval that also e-mails the vendor)
export const LONG = { timeout: 90000 };

// ---- Costing values: ALWAYS the backend's numbers. The frontend never works out weighted-average / historical cost.
// Each reader returns the first field the API sends, or null when the backend does not send it (screens then show "-").
const pickNum = (o, keys) => {
  for (const k of keys) { const v = o && o[k]; if (v !== undefined && v !== null && v !== '') return Number(v); }
  return null;
};
// one material (stock list / material overview): latest purchase rate, weighted average cost, total value of the stock
export const costOf = (m) => ({
  latest: pickNum(m, ['latest_purchase_rate', 'last_purchase_rate', 'latest_rate']),
  avg: pickNum(m, ['average_cost', 'avg_cost', 'weighted_avg_cost']),
  value: pickNum(m, ['stock_value', 'total_purchase_value']),
});
// one purchase / stock-in transaction: its own rate and value
export const txnRate = (x) => pickNum(x, ['purchase_rate', 'unit_rate', 'unit_cost']);
export const txnValue = (x) => {
  const v = pickNum(x, ['total_purchase_value', 'total_value', 'line_value']);
  if (v !== null) return v;
  const r = txnRate(x); const q = pickNum(x, ['inward_qty', 'quantity']);
  return r !== null && q !== null ? Math.round(r * q * 100) / 100 : null; // one line: qty x its own rate (not a costing calculation)
};
const THIN = { style: 'thin', color: { rgb: 'BBBBBB' } };
const BOX = { top: THIN, bottom: THIN, left: THIN, right: THIN };
const MONEY = /rate|total|value|cost|amount|gst|taxable|freight|charges/i;

export function downloadXlsx(filename, sheetName, aoa, widths) {
  if (typeof document === 'undefined') return false;
  // 1. classify every row: title / info (label+value) / head / body / sum / blank
  const rows = [];
  let mode = 'info', start = true, heads = [];
  aoa.forEach((r) => {
    if (!r.some((c) => c !== '' && c != null)) { rows.push({ c: [], kind: 'blank' }); mode = 'info'; start = true; return; }
    if (r[0] === '#') { mode = 'body'; heads = r; rows.push({ c: r, kind: 'head' }); return; }
    if (mode === 'info') { rows.push({ c: ['', ...r], kind: start ? 'title' : 'info' }); start = false; return; }
    rows.push({ c: r, kind: r[0] === '' ? 'sum' : 'body', h: heads });
  });
  const ws = XLSX.utils.aoa_to_sheet(rows.map((x) => x.c));
  // 2. style the cells
  rows.forEach((x, ri) => x.c.forEach((v, ci) => {
    const ref = XLSX.utils.encode_cell({ r: ri, c: ci });
    if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    const cell = ws[ref];
    const isNum = typeof v === 'number';
    if (x.kind === 'title') cell.s = { font: { bold: true, sz: 14, color: { rgb: '8B1A1A' } } };
    else if (x.kind === 'info') cell.s = ci === 1 ? { font: { bold: true } } : { alignment: { horizontal: 'left' } };
    else if (x.kind === 'head') cell.s = { font: { bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '8B1A1A' } }, border: BOX, alignment: { horizontal: 'center', vertical: 'center', wrapText: true } };
    else if (x.kind === 'body') {
      cell.s = { border: BOX, alignment: { horizontal: isNum ? 'right' : 'left', vertical: 'top', wrapText: true } };
      if (isNum) cell.z = MONEY.test(x.h[ci] || '') ? '#,##0.00' : (Number.isInteger(v) ? '#,##0' : '#,##0.000');
    } else if (x.kind === 'sum' && v !== '') {
      cell.s = isNum ? { font: { bold: true }, border: BOX, alignment: { horizontal: 'right' } } : { font: { bold: true }, alignment: { horizontal: 'right' } };
      if (isNum) cell.z = '#,##0.00';
    }
  }));
  if (widths) ws['!cols'] = widths.map((w) => ({ wch: w }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, sheetName.slice(0, 31));
  XLSX.writeFile(wb, filename);
  return true;
}
export const indentSheet = (d) => [
  ['INDENT', d.indent_no], ['Date', d.indent_date], ['Requested by', d.requested_by_name || d.requester_name || ''],
  ['Status', d.status], ['Purpose', d.purpose || ''], [],
  ['#', 'Item', 'Specification', 'Unit', 'Required qty', 'Required date', 'Remarks'],
  ...(d.lines || []).map((l, i) => [i + 1, l.material_description, l.specification || '', l.material_units || '', Number(l.required_qty), l.required_delivery_date || '', l.remarks || '']),
];

// list = array of quotations (GET /purchase/quotations/:id), one block per vendor
export const quotationsSheet = (list) => list.flatMap((q) => [
  ['QUOTATION', q.quotation_no], ['Vendor', q.vendor_name], ['Indent', q.indent_no], ['Date', q.quotation_date], ['Valid till', q.valid_until || ''], [],
  ['#', 'Item', 'Qty', 'Unit', 'Rate', 'Disc %', 'GST %', 'Total'],
  ...(q.lines || []).map((l, i) => [i + 1, l.material_description, l.quantity, l.unit || '', l.rate, l.disc_percent, l.gst_percent, l.line_total]),
  ['', '', '', '', '', '', 'Taxable value', q.sub_total], ['', '', '', '', '', '', 'GST', q.gst_total], ['', '', '', '', '', '', 'Total', q.total_amount],
  [], [],
]);

export const poSheet = (d) => [
  ['PURCHASE ORDER', d.po_number], ['Date', d.po_date], ['Vendor', d.vendor_name], ['Indent', d.indent_no],
  ['Quotation', d.quotation_no || 'Direct PO'], ['Expected delivery', d.delivery_date || ''], ['Status', d.status], [],
  ['#', 'Item', 'Qty', 'Unit', 'Rate', 'Disc %', 'GST %', 'GST amount', 'Total'],
  ...(d.lines || []).map((l, i) => [i + 1, l.material_description, Number(l.ordered_qty), l.unit || '', Number(l.rate), Number(l.discount_percent || 0), Number(l.gst_percent || 0), Number(l.gst_amount || 0), Number(l.line_total)]),
  [], ['', '', '', '', '', '', '', 'Taxable value', Number(d.sub_total)], ['', '', '', '', '', '', '', 'GST', Number(d.gst_total)],
  ['', '', '', '', '', '', '', 'Freight', Number(d.freight_amount || 0)], ['', '', '', '', '', '', '', 'Other charges', Number(d.additional_charges || 0)],
  ['', '', '', '', '', '', '', 'PO total', Number(d.total_amount)],
];

export const grnSheet = (g) => [
  ['GOODS RECEIPT NOTE', g.grn_no], ['Date', g.grn_date], ['Vendor', g.vendor_name], ['PO', g.po_number],
  ['Invoice', `${g.invoice_no || ''} ${g.invoice_date ? `(${g.invoice_date})` : ''}`.trim()], ['Challan', g.challan_no || ''], ['Vehicle', g.vehicle_no || ''],
  ['Status', g.status], [],
  ['#', 'Item', 'Unit', 'Ordered', 'Received', 'Accepted', 'Rejected', 'Unit cost', 'Value'],
  ...(g.lines || []).map((l, i) => [i + 1, l.material_description, l.unit || '', l.ordered_qty, l.received_qty, l.accepted_qty, l.rejected_qty, l.unit_cost, l.line_value]),
  [], ['', '', '', '', '', '', '', 'GRN value (accepted goods)', Number(g.grn_value)],
];