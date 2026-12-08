// Sales printouts (web): Tax Invoice, Credit Note (sales return) and Delivery Challan.
// The company block comes from GET /meta/company (aravai-backend/.env COMPANY_*). Printed through printDoc.printHtml (same A4 page style).
import api from './api';
import { printHtml } from './printDoc';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const rs = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ---------- amount in words, Indian system (crore / lakh / thousand), with paise ---------- */
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen',
  'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (x) => (x < 20 ? ONES[x] : `${TENS[Math.floor(x / 10)]}${x % 10 ? ` ${ONES[x % 10]}` : ''}`);
const three = (x) => [x >= 100 ? `${ONES[Math.floor(x / 100)]} Hundred` : '', x % 100 ? two(x % 100) : ''].filter(Boolean).join(' ');
function intWords(num) {
  if (num === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(num / 10000000); num %= 10000000;
  const lakh = Math.floor(num / 100000); num %= 100000;
  const thousand = Math.floor(num / 1000); num %= 1000;
  if (crore) parts.push(`${crore >= 100 ? intWords(crore) : two(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (num) parts.push(three(num));
  return parts.join(' ');
}
export function amountInWords(v) {
  const neg = Number(v) < 0;
  const paise = Math.round(Math.abs(Number(v || 0)) * 100);
  const r = Math.floor(paise / 100); const p = paise % 100;
  return `${neg ? 'Minus ' : ''}Rupees ${intWords(r)}${p ? ` and ${two(p)} Paise` : ''} Only`;
}

/* ---------- company block (cached for the session) ---------- */
let companyCache = null;
async function getCompany() {
  if (companyCache) return companyCache;
  try { companyCache = (await api.get('/meta/company')).data.data; } catch (e) { companyCache = { name: 'Aravai Masala' }; }
  return companyCache;
}

const STYLE = `<style>
  .co2 { font-size: 19px; font-weight: 900; color: #7a1212; letter-spacing: .5px; }
  .co2 small { display: block; font-size: 10.5px; font-weight: 600; color: #6b5d55; letter-spacing: 0; margin-top: 2px; line-height: 1.4; }
  .words { margin-top: 8px; padding: 6px 8px; border: 1px solid #cfc3b8; background: #faf5ef; font-weight: 700; }
  .bank { margin-top: 8px; font-size: 11px; color: #4a433d; }
  .muted { color: #6b5d55; }
  .stamp { display: inline-block; border: 2px solid #b45309; color: #b45309; padding: 2px 8px; font-weight: 800; margin-top: 3px; }
</style>`;

const head = (c, title, sub, extra = '') => `${STYLE}
  <div class="head">
    <div class="co2">${esc(c.name || 'Aravai Masala')}
      <small>${[c.address && esc(c.address), c.gstin ? `GSTIN ${esc(c.gstin)}` : '', c.state ? `State ${esc(c.state)}${c.state_code ? ` (${esc(c.state_code)})` : ''}` : '',
    [c.phone, c.email].filter(Boolean).map(esc).join(' · ')].filter(Boolean).join('<br>')}</small></div>
    <div class="doc"><b>${esc(title)}</b>${sub}${extra}</div>
  </div>`;

// label/value cells, two pairs per row
const grid = (pairs) => {
  let rows = '';
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i]; const b = pairs[i + 1];
    rows += `<tr><td class="l">${esc(a[0])}</td><td class="v">${a[1]}</td>${b ? `<td class="l">${esc(b[0])}</td><td class="v">${b[1]}</td>` : '<td class="l"></td><td class="v"></td>'}</tr>`;
  }
  return `<table>${rows}</table>`;
};
const sign = (names) => `<div class="sign">${names.map(([role, who]) => `<div><b>${esc(who || '')}</b>${esc(role)}</div>`).join('')}</div>`;

const placeOfSupply = (d) => {
  const st = d.customer_state || '';
  const code = d.customer_state_code || '';
  return st || code ? `${esc(st)}${code ? ` (${esc(code)})` : ''}` : '—';
};
const billTo = (d) => `${esc(d.customer_name)}<br><span class="muted">${esc([d.customer_address, d.customer_city, d.customer_state, d.customer_pin].filter(Boolean).join(', '))}</span>`;

// HSN-wise tax summary table
function hsnTable(rows, intra) {
  if (!rows || !rows.length) return '';
  const body = rows.map((h) => `<tr><td>${esc(h.hsn_code)}</td><td class="r">${n(h.gst_percent)}%</td><td class="r">${rs(h.taxable)}</td>
    ${intra ? `<td class="r">${rs(h.cgst)}</td><td class="r">${rs(h.sgst)}</td>` : `<td class="r">${rs(h.igst)}</td>`}<td class="r">${rs(h.gst)}</td></tr>`).join('');
  return `<h3>HSN-wise tax summary</h3><table><tr><th>HSN</th><th class="r">GST</th><th class="r">Taxable</th>${intra ? '<th class="r">CGST</th><th class="r">SGST</th>' : '<th class="r">IGST</th>'}<th class="r">Total tax</th></tr>${body}</table>`;
}

// totals box + amount in words
function totalsBox(d, intra, label) {
  const tax = intra
    ? `<tr><td class="l">CGST</td><td class="r">${rs(d.cgst_amount)}</td></tr><tr><td class="l">SGST</td><td class="r">${rs(d.sgst_amount)}</td></tr>`
    : `<tr><td class="l">IGST</td><td class="r">${rs(d.igst_amount)}</td></tr>`;
  return `<table style="width:45%;margin-left:55%;margin-top:10px">
      <tr><td class="l">Taxable value</td><td class="r">${rs(d.sub_total)}</td></tr>${tax}
      ${Number(d.round_off) ? `<tr><td class="l">Round off</td><td class="r">${rs(d.round_off)}</td></tr>` : ''}
      <tr class="tot"><td>${esc(label)}</td><td class="r">${rs(d.total_amount)}</td></tr>
    </table>
    <div class="words">${esc(amountInWords(d.total_amount))}</div>`;
}

const itemRows = (lines) => lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}</td><td>${esc(l.hsn_code || '')}</td>
    <td class="r">${n(l.quantity)}</td><td class="r">${rs(l.rate)}</td><td class="r">${Number(l.disc_percent) ? `${n(l.disc_percent)}%` : ''}</td>
    <td class="r">${rs(l.taxable_amount)}</td><td class="r">${n(l.gst_percent)}%</td><td class="r">${rs(l.gst_amount)}</td><td class="r">${rs(l.line_total)}</td></tr>`).join('');
const ITEM_HEAD = '<tr><th>#</th><th>Product</th><th>HSN</th><th class="r">Packets</th><th class="r">Rate</th><th class="r">Disc</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">GST amt</th><th class="r">Total</th></tr>';

/* ---------- Tax invoice. d = GET /sales/invoices/:id ---------- */
export function invoiceHtml(d, c = {}) {
  const intra = d.tax_type !== 'INTER';
  return `${head(c, 'TAX INVOICE', `<div>${esc(d.invoice_no)} · ${esc(d.invoice_date)}</div>`, d.status === 'CANCELLED' ? '<div class="stamp">CANCELLED</div>' : '')}
    ${grid([
      ['Bill to', billTo(d)], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Place of supply', placeOfSupply(d)], ['Order', `${esc(d.order_no)}${d.customer_ref ? ` · Ref ${esc(d.customer_ref)}` : ''}`],
      ['Due date', esc(d.due_date || '—')], ['Vehicle / transport', esc([d.vehicle_no, d.transport].filter(Boolean).join(' · ') || '—')],
    ])}
    <h3>Items</h3>
    <table>${ITEM_HEAD}${itemRows(d.lines)}</table>
    ${totalsBox(d, intra, 'Invoice total')}
    ${hsnTable(d.hsn_summary, intra)}
    ${c.bank ? `<div class="bank"><b>Bank:</b> ${esc(c.bank)}</div>` : ''}
    ${d.remarks ? `<h3>Remarks</h3><table><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    ${sign([['Prepared by', d.created_by_name], ['Customer signature', ''], [`For ${c.name || 'Aravai Masala'}`, '']])}
    <div class="foot">Computer generated invoice</div>`;
}

/* ---------- Credit note (sales return). d = GET /sales/returns/:id ---------- */
const RES = { REFUND: 'Refund', REPLACEMENT: 'Replacement', CREDIT: 'Credit to account' };
export function creditNoteHtml(d, c = {}) {
  const intra = d.tax_type !== 'INTER';
  return `${head(c, 'CREDIT NOTE', `<div>${esc(d.credit_note_no)} · ${esc(d.cn_date)}</div><div>Against invoice ${esc(d.invoice_no)} · ${esc(d.invoice_date)}</div>`,
    d.status === 'CANCELLED' ? '<div class="stamp">CANCELLED</div>' : '')}
    ${grid([
      ['Customer', billTo(d)], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Place of supply', placeOfSupply(d)], ['Settlement', `${esc(RES[d.resolution] || d.resolution)} · ${d.settlement_status === 'COMPLETED' ? 'settled' : 'to settle'}`],
    ])}
    <h3>Returned items</h3>
    <table>${ITEM_HEAD}${itemRows(d.lines)}</table>
    <table style="margin-top:6px"><tr><th>#</th><th>Product</th><th>Condition</th><th>Reason</th></tr>
      ${d.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}</td><td>${esc(l.item_condition === 'DAMAGED' ? 'Damaged' : 'Resaleable')}</td><td>${esc(l.reason)}</td></tr>`).join('')}</table>
    ${totalsBox(d, intra, 'Credit note total')}
    ${hsnTable(d.hsn_summary, intra)}
    ${d.remarks ? `<h3>Remarks</h3><table><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    ${sign([['Prepared by', d.created_by_name], ['Customer signature', ''], [`For ${c.name || 'Aravai Masala'}`, '']])}
    <div class="foot">Computer generated credit note</div>`;
}

/* ---------- Delivery challan. d = GET /sales/dispatches/:id ---------- */
const MODE = { OWN_VEHICLE: 'Own vehicle', TRANSPORT: 'Transport', COURIER: 'Courier', CUSTOMER_PICKUP: 'Customer pickup' };
export function challanHtml(d, c = {}) {
  const rows = d.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}</td><td>${esc(l.sku_code)}</td><td>${esc(l.hsn_code || '')}</td>
    <td class="r">${n(l.quantity)}</td><td class="r">${n(l.kg)} kg</td></tr>`).join('');
  return `${head(c, 'DELIVERY CHALLAN', `<div>${esc(d.dispatch_no)} · ${esc(d.dispatch_date)}</div><div>Invoice ${esc(d.invoice_no)} · ${esc(d.invoice_date)}</div>`,
    d.status === 'CANCELLED' ? '<div class="stamp">CANCELLED</div>' : '')}
    ${grid([
      ['Deliver to', `${esc(d.customer_name)}<br><span class="muted">${esc(d.delivery_address || '')}</span>`], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Transport', esc(MODE[d.transport_mode] || d.transport_mode)], ['Vehicle no', esc(d.vehicle_no || '—')],
      ['Driver', esc([d.driver_name, d.driver_mobile].filter(Boolean).join(' · ') || '—')], ['LR / docket no', esc(d.lr_no || '—')],
    ])}
    <h3>Goods</h3>
    <table><tr><th>#</th><th>Product</th><th>SKU</th><th>HSN</th><th class="r">Packets</th><th class="r">Weight</th></tr>${rows}
      <tr class="tot"><td></td><td>Total</td><td></td><td></td><td class="r">${n(d.total_qty)}</td><td class="r">${n(d.total_kg)} kg</td></tr></table>
    <div class="bank">Goods value as per invoice ${esc(d.invoice_no)}: ${rs(d.dispatch_value)} (${esc(amountInWords(d.dispatch_value))})</div>
    ${d.remarks ? `<h3>Remarks</h3><table><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    ${sign([['Dispatched by', d.created_by_name], ['Driver', d.driver_name], ['Received by (name, sign, date)', d.received_by]])}
    <div class="foot">Computer generated delivery challan</div>`;
}

export async function printInvoice(d) { return printHtml(`Invoice-${d.invoice_no}`, invoiceHtml(d, await getCompany())); }
export async function printCreditNote(d) { return printHtml(`CreditNote-${d.credit_note_no}`, creditNoteHtml(d, await getCompany())); }
export async function printChallan(d) { return printHtml(`Challan-${d.dispatch_no}`, challanHtml(d, await getCompany())); }
