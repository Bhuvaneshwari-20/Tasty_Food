// Sales printouts (web): Sales Order, Tax Invoice, Credit Note (sales return), Delivery Challan and Proof of Delivery.
// The company block comes from GET /meta/company (aravai-backend/.env COMPANY_*). Printed through printDoc.printHtml (same A4 page style).
import { printHtml, getCompany, docHead, sign, generated } from './printDoc';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => Number(v || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const rs = (v) => `Rs ${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const n2 = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const rate4 = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const free = (l) => (l.is_free ? ' <b>(Free)</b>' : '');
const sum = (rows, k) => rows.reduce((a, x) => a + Number(x[k] || 0), 0);
// bundles (bags) of a line; null when the pack size has no fixed packets per bundle
const bundles = (l) => (l.pcs_per_bundle ? l.quantity / l.pcs_per_bundle : null);
const all = (l) => Number(l.total_qty ?? l.quantity ?? 0);
const perBag = (l) => l.bag_rate !== null && l.bag_rate !== undefined;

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

const STYLE = `<style>
  .words { margin-top: 8px; padding: 6px 8px; border: 1px solid #222; font-weight: 700; }
  .bank { margin-top: 8px; font-size: 11px; }
  .muted { color: #555; }
  .items td, .items th { padding: 4px 4px; font-size: 10.5px; } .items .muted { font-size: 9px; }
  .box { display: inline-block; width: 13px; height: 13px; border: 1.5px solid #111; margin-right: 8px; vertical-align: -2px; text-align: center; font-size: 11px; line-height: 11px; font-weight: 900; }
  .pod td { height: 28px; } .pod .tall { height: 92px; }
</style>`;

const head = (title, left, cancelled) => `${STYLE}${docHead(title, left, [...(cancelled ? [['Status', 'CANCELLED']] : []), ...generated()])}`;

// label/value cells, two pairs per row
const grid = (pairs) => {
  let rows = '';
  for (let i = 0; i < pairs.length; i += 2) {
    const a = pairs[i]; const b = pairs[i + 1];
    rows += `<tr><td class="l">${esc(a[0])}</td><td class="v">${a[1]}</td>${b ? `<td class="l">${esc(b[0])}</td><td class="v">${b[1]}</td>` : '<td class="l"></td><td class="v"></td>'}</tr>`;
  }
  return `<table>${rows}</table>`;
};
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
function totalsBox(d, intra, label, before = []) {
  const tax = intra
    ? `<tr><td class="l">CGST</td><td class="r">${rs(d.cgst_amount)}</td></tr><tr><td class="l">SGST</td><td class="r">${rs(d.sgst_amount)}</td></tr>`
    : `<tr><td class="l">IGST</td><td class="r">${rs(d.igst_amount)}</td></tr>`;
  return `<table style="width:45%;margin-left:55%;margin-top:10px">
      ${before.filter(([, v]) => Math.abs(v) > 0.004).map(([k, v]) => `<tr><td class="l">${esc(k)}</td><td class="r">${rs(v)}</td></tr>`).join('')}
      <tr><td class="l">Taxable value</td><td class="r">${rs(d.sub_total)}</td></tr>${tax}
      ${Number(d.round_off) ? `<tr><td class="l">Round off</td><td class="r">${rs(d.round_off)}</td></tr>` : ''}
      <tr class="tot"><td>${esc(label)}</td><td class="r">${rs(d.total_amount)}</td></tr>
    </table>
    <div class="words">${esc(amountInWords(d.total_amount))}</div>`;
}

const itemRows = (lines) => lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}${free(l)}</td><td>${esc(l.hsn_code || '')}</td>
    <td class="r">${n(l.quantity)}${l.free_qty ? `<br><span class="muted">+ ${n(l.free_qty)} free</span>` : ''}</td><td class="r">Rs ${rate4(perBag(l) ? l.bag_rate : l.rate)}${perBag(l) ? '<br><span class="muted">per bag</span>' : ''}</td><td class="r">${Number(l.disc_percent) ? `${n(l.disc_percent)}%` : ''}</td>
    <td class="r">${rs(l.taxable_amount)}</td><td class="r">${n(l.gst_percent)}%</td><td class="r">${rs(l.gst_amount)}</td><td class="r">${rs(l.line_total)}</td></tr>`).join('');
const ITEM_HEAD = '<tr><th>#</th><th>Product</th><th>HSN</th><th class="r">Packets</th><th class="r">Rate</th><th class="r">Disc</th><th class="r">Taxable</th><th class="r">GST</th><th class="r">GST amt</th><th class="r">Total</th></tr>';

// items of an order / invoice: bags, loose, free, total packets, kg and batch. Amounts are in rupees.
// A line without a bag size (or from before bag-wise sales) shows its packets under "Loose" and its rate per packet.
const BAG_HEAD = '<tr><th>#</th><th style="width:23%">Product</th><th>HSN</th><th class="r">Bags</th><th class="r">Loose pkts</th><th class="r">Free pkts</th><th class="r">Total pkts</th><th class="r">Kg</th><th class="r">Rate</th><th class="r">Disc %</th><th class="r">Taxable</th><th class="r">GST %</th><th class="r">GST</th><th class="r">Amount</th></tr>';
const small = (t) => `<br><span class="muted">${t}</span>`;
const bagRows = (lines) => lines.map((l, i) => {
  const info = [Number(l.mrp) ? `MRP ${n2(l.mrp)}` : '', l.pcs_per_bag ? `${n(l.pcs_per_bag)} pkts / bag` : ''].filter(Boolean).join(' · ');
  const batches = (l.batches || []).map((x) => x.batch_no).join(', ');
  return `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}${free(l)}${info ? small(info) : ''}${batches ? small(`Batch ${esc(batches)}`) : ''}</td>
    <td>${esc(l.hsn_code || '')}</td><td class="r">${l.bags ? n(l.bags) : ''}</td><td class="r">${n(l.pcs_per_bag ? l.loose_pkts : l.quantity)}</td><td class="r">${l.free_qty ? n(l.free_qty) : ''}</td>
    <td class="r">${n(all(l))}</td><td class="r">${n(l.total_kg)}</td><td class="r">${rate4(perBag(l) ? l.bag_rate : l.rate)}${small(perBag(l) ? '/ bag' : '/ pkt')}</td><td class="r">${Number(l.disc_percent) ? n(l.disc_percent) : ''}</td>
    <td class="r">${n2(l.taxable_amount)}</td><td class="r">${n(l.gst_percent)}</td><td class="r">${n2(l.gst_amount)}</td><td class="r">${n2(l.line_total)}</td></tr>`;
}).join('')
  + `<tr class="tot"><td></td><td>Total (${lines.length} items)</td><td></td><td class="r">${n(sum(lines, 'bags'))}</td><td class="r">${n(lines.reduce((a, l) => a + Number(l.pcs_per_bag ? l.loose_pkts : l.quantity), 0))}</td><td class="r">${n(sum(lines, 'free_qty'))}</td>
    <td class="r">${n(lines.reduce((a, l) => a + all(l), 0))}</td><td class="r">${n(sum(lines, 'total_kg'))}</td><td></td><td></td><td class="r">${n2(sum(lines, 'taxable_amount'))}</td><td></td><td class="r">${n2(sum(lines, 'gst_amount'))}</td><td class="r">${n2(sum(lines, 'line_total'))}</td></tr>`;
const valueRows = (lines) => [['Goods value', sum(lines, 'gross_amount')], ['Discount', -sum(lines, 'discount_amount')], ['Free packets value', sum(lines, 'free_value')]];

/* ---------- Sales order. d = GET /sales/orders/:id ---------- */
export function orderHtml(d, c = {}) {
  return `${head('SALES ORDER', [['Order No', d.order_no], ['Order Date', d.order_date], ['Status', String(d.status || '').replace(/_/g, ' ')]], d.status === 'CANCELLED')}
    ${grid([
      ['Customer', `${esc(d.customer_name)}<br><span class="muted">${esc(d.delivery_address || [d.customer_address, d.customer_city].filter(Boolean).join(', '))}</span>`], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Customer PO / ref', esc(d.customer_ref || '—')], ['Delivery wanted by', esc(d.delivery_date || '—')],
    ])}
    <h3>Items (amounts in Rs)</h3>
    <table class="items">${BAG_HEAD}${bagRows(d.lines)}</table>
    <table style="width:45%;margin-left:55%;margin-top:10px">
      ${valueRows(d.lines).filter(([, v]) => Math.abs(v) > 0.004).map(([k, v]) => `<tr><td class="l">${k}</td><td class="r">${rs(v)}</td></tr>`).join('')}
      <tr><td class="l">Taxable value</td><td class="r">${rs(d.sub_total)}</td></tr><tr><td class="l">GST</td><td class="r">${rs(d.gst_total)}</td></tr>
      <tr class="tot"><td>Order total</td><td class="r">${rs(d.total_amount)}</td></tr></table>
    <div class="bank">Batch numbers are shown after the packets are invoiced.</div>
    ${d.remarks ? `<h3>Remarks</h3><table><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    ${sign([['Prepared by', d.created_by_name], ['Accepted by', d.decided_by_name], [`For ${c.name || 'Aravai Masala'}`, '']])}
    <div class="foot">Computer generated order. This is not a tax invoice.</div>`;
}

/* ---------- Tax invoice. d = GET /sales/invoices/:id ---------- */
export function invoiceHtml(d, c = {}) {
  const intra = d.tax_type !== 'INTER';
  const eway = [...new Set((d.dispatches || []).filter((x) => x.status !== 'CANCELLED' && x.eway_no).map((x) => x.eway_no))].join(', ');
  return `${head('TAX INVOICE', [['Invoice No', d.invoice_no], ['Invoice Date', d.invoice_date]], d.status === 'CANCELLED')}
    ${grid([
      ['Bill to', billTo(d)], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Place of supply', placeOfSupply(d)], ['Order', `${esc(d.order_no)}${d.customer_ref ? ` · Ref ${esc(d.customer_ref)}` : ''}`],
      ['Due date', esc(d.due_date || '—')], ['Vehicle / transport', esc([d.vehicle_no, d.transport].filter(Boolean).join(' · ') || '—')],
      ...(eway ? [['e-Way Bill', esc(eway)], ['', '']] : []),
    ])}
    <h3>Items (amounts in Rs)</h3>
    <table class="items">${BAG_HEAD}${bagRows(d.lines)}</table>
    ${totalsBox(d, intra, 'Invoice total', valueRows(d.lines))}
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
  return `${head('CREDIT NOTE', [['Credit Note No', d.credit_note_no], ['Date', d.cn_date], ['Against Invoice', `${d.invoice_no} · ${d.invoice_date}`]], d.status === 'CANCELLED')}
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
  const rows = d.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.product_name)} ${esc(l.packing_size_label)}${free(l)}</td><td>${esc(l.sku_code)}</td><td>${esc(l.hsn_code || '')}</td>
    <td class="r">${l.pcs_per_bundle ? n(Math.floor(l.quantity / l.pcs_per_bundle)) : ''}</td><td class="r">${n(l.pcs_per_bundle ? l.quantity % l.pcs_per_bundle : l.quantity)}</td><td class="r">${n(l.quantity)}</td><td class="r">${n(l.kg)} kg</td></tr>`).join('');
  return `${head('DELIVERY CHALLAN', [['Challan No', d.dispatch_no], ['Date', d.dispatch_date], ['Invoice', `${d.invoice_no} · ${d.invoice_date}`]], d.status === 'CANCELLED')}
    ${grid([
      ['Deliver to', `${esc(d.customer_name)}<br><span class="muted">${esc(d.delivery_address || '')}</span>`], ['Customer GSTIN', esc(d.customer_gstin || '—')],
      ['Transport', esc(MODE[d.transport_mode] || d.transport_mode)], ['Vehicle no', esc(d.vehicle_no || '—')],
      ['Driver', esc([d.driver_name, d.driver_mobile].filter(Boolean).join(' · ') || '—')], ['LR / docket no', esc(d.lr_no || '—')],
      ...(d.eway_no ? [['e-Way Bill', esc(d.eway_no)], ['Valid until', esc(d.eway_valid_until)]] : []),
    ])}
    <h3>Goods</h3>
    <table><tr><th>#</th><th>Product</th><th>SKU</th><th>HSN</th><th class="r">Bags</th><th class="r">Loose</th><th class="r">Packets</th><th class="r">Weight</th></tr>${rows}
      <tr class="tot"><td></td><td>Total</td><td></td><td></td><td></td><td></td><td class="r">${n(d.total_qty)}</td><td class="r">${n(d.total_kg)} kg</td></tr></table>
    <div class="bank">Goods value as per invoice ${esc(d.invoice_no)}: ${rs(d.dispatch_value)} (${esc(amountInWords(d.dispatch_value))})</div>
    ${d.remarks ? `<h3>Remarks</h3><table><tr><td>${esc(d.remarks)}</td></tr></table>` : ''}
    ${sign([['Dispatched by', d.created_by_name], ['Driver', d.driver_name], ['Received by (name, sign, date)', d.received_by]])}
    <div class="foot">Computer generated delivery challan</div>`;
}

/* ---------- Proof of delivery: goes with the driver, the distributor fills and signs it. d = GET /sales/dispatches/:id ---------- */
const POD_ROWS = [['GOOD', 'Stocks were received in good condition'], ['SHORT', 'Bundles received short'], ['DAMAGED', 'Bundles received in damaged condition'],
  ['', 'Product has not come'], ['INTERCHANGED', 'Product received interchanged']];
export function podHtml(d) {
  const done = d.status === 'DELIVERED';
  const tick = (on) => `<span class="box">${on ? '&#10003;' : ''}</span>`;
  const bag = d.lines.every((l) => bundles(l) !== null) ? sum(d.lines.map((l) => ({ b: bundles(l) })), 'b') : null;
  return `${head('PROOF OF DELIVERY', [['Invoice No', d.invoice_no], ['Invoice Date', d.invoice_date], ['Challan No', d.dispatch_no]], d.status === 'CANCELLED')}
    ${grid([
      ['Billed / shipped to', `${esc(d.customer_name)}<br><span class="muted">${esc(d.delivery_address || '')}</span>`], ['Invoice value', rs(d.invoice_total)],
      ['No. of packets', n(d.total_qty)], ['Total bundles', bag === null ? '' : n2(bag)],
      ['Vehicle no', esc(d.vehicle_no || '')], ['Transport by', esc(MODE[d.transport_mode] || d.transport_mode)],
      ['e-Way Bill', esc(d.eway_no || '')], ['LR / docket no', esc(d.lr_no || '')],
    ])}
    <h3>To be filled by the driver</h3>
    <table class="pod"><tr><td class="l">Driver name</td><td class="v">${esc([d.driver_name, d.driver_mobile].filter(Boolean).join(' · '))}</td><td class="l">Driver 2 name</td><td class="v"></td></tr>
      <tr><td colspan="2">Driver allowed to count articles during delivery</td><td colspan="2">${tick(false)}Yes &nbsp;&nbsp;&nbsp; ${tick(false)}No</td></tr>
      <tr><td colspan="2">Driver allowed to cross check articles at distributor warehouse</td><td colspan="2">${tick(false)}Yes &nbsp;&nbsp;&nbsp; ${tick(false)}No</td></tr></table>
    <h3>To be filled by the distributor</h3>
    <table class="pod">${POD_ROWS.map(([k, t], i) => `<tr><td style="width:50%">${tick(done && !!k && d.pod_condition === k)}${esc(t)}</td>${i === 0 ? `<td rowspan="${POD_ROWS.length}"><span class="muted">Remarks</span><br>${esc(done ? d.remarks || '' : '')}</td>` : ''}</tr>`).join('')}
      <tr><td>Packets received: <b>${done && d.received_qty !== null ? n(d.received_qty) : '............'}</b> out of <b>${n(d.total_qty)}</b></td><td>Date &amp; time: <b>${done ? esc(String(d.delivered_at || '').slice(0, 16)) : ''}</b></td></tr>
      <tr><td>Received by: <b>${esc(done ? d.received_by || '' : '')}</b></td><td>Mobile no:</td></tr></table>
    <table class="pod" style="margin-top:12px"><tr><td class="tall" style="width:50%"><b>Gate out security seal</b></td><td class="tall"><b>Distributor seal &amp; signature of receiver</b></td></tr>
      <tr><td>Out time: &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp; In time:</td><td></td></tr></table>`;
}

export async function printOrder(d) { return printHtml(`Order-${d.order_no}`, orderHtml(d, await getCompany())); }
export async function printPod(d) { return printHtml(`POD-${d.dispatch_no}`, podHtml(d)); }
export async function printInvoice(d) { return printHtml(`Invoice-${d.invoice_no}`, invoiceHtml(d, await getCompany())); }
export async function printCreditNote(d) { return printHtml(`CreditNote-${d.credit_note_no}`, creditNoteHtml(d, await getCompany())); }
export async function printChallan(d) { return printHtml(`Challan-${d.dispatch_no}`, challanHtml(d, await getCompany())); }
