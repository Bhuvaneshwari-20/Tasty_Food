// Print pages for the Blending and Packing records (web). Builds a clean A4 page and prints it from a hidden frame.
import { durationRows } from './durationInfo';
import api from './api';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }));
const kg = (v) => (v === null || v === undefined || v === '' ? '—' : `${n(v)} kg`);
const money = (v) => (v === null || v === undefined || v === '' ? '—' : `₹${n(v)}`);
const when = (t) => (t ? esc(String(t).slice(0, 16)) : '—');
const status = (s) => esc(String(s || '').replace('_', ' '));
// label/value table: two pairs per row (label | value | label | value). Values are already escaped/HTML by the caller.
const grid = (pairs) => {
  const rows = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const [k1, v1] = pairs[i];
    const [k2, v2] = pairs[i + 1] || ['', ''];
    rows.push(`<tr><td class="l">${esc(k1)}</td><td class="v">${v1 ?? ''}</td><td class="l">${esc(k2)}</td><td class="v">${v2 ?? ''}</td></tr>`);
  }
  return `<table>${rows.join('')}</table>`;
};
// One template for every PDF: bordered page, letterhead, underlined title, details box, table, signature boxes.
const CSS = `
  @page { size: A4; margin: 8mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #111; font-size: 12px; margin: 0; }
  .sheet { border: 1.5px solid #111; min-height: 278mm; display: flex; flex-direction: column; padding: 0 3mm 3mm; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
  .lh { margin: 0 -3mm; padding: 8px; text-align: center; border-bottom: 1.5px solid #111; }
  .brand { display: flex; justify-content: center; align-items: center; gap: 18px; }
 
  .brand b { display: block; font-size: 32px; font-weight: 900; color: #6e0b0b; line-height: 1.1; white-space: nowrap; }
  .brand span { display: block; font-size: 13px; font-weight: 600; letter-spacing: 3.5px; color: #555; }
  .addr { font-size: 12px; margin-top: 4px; }
  .title { margin: 0 -3mm; padding: 8px; text-align: center; font-size: 20px; font-weight: 800; text-decoration: underline; border-bottom: 1.5px solid #111; }
  .meta { display: flex; margin: 0 -3mm 12px; border-bottom: 1.5px solid #111; }
  .meta > div { flex: 1; } .meta > div + div { border-left: 1.5px solid #111; }
  .meta p { display: flex; margin: 0; padding: 4px 12px; border-top: 1px solid #555; } .meta p:first-child { border-top: 0; }
  .meta span { width: 45%; } .meta b:before { content: ':'; margin-right: 12px; }
  h3 { font-size: 12px; margin: 12px 0 5px; }
  table { width: 100%; border-collapse: collapse; }
  thead { display: table-header-group; } tr { break-inside: avoid; }
  td, th { border: 1px solid #222; padding: 5px 8px; text-align: left; vertical-align: top; }
  th { background: #e9e9e9; font-size: 11px; }
  td.l { background: #f4f4f4; font-weight: 600; width: 22%; } td.v { font-weight: 700; width: 28%; }
  .r { text-align: right; } .tot td { background: #f4f4f4; font-weight: 800; }
  .ok { color: #1b7a3a; } .warn { color: #b45309; }
  .strip { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px; margin: 18px -3mm 0; padding: 8px 12px; border-top: 1.5px solid #111; border-bottom: 1.5px solid #111; font-weight: 800; }
  .sign { display: flex; margin-top: auto; padding-top: 30px; break-inside: avoid; }
  .sign div { flex: 1; border: 1px solid #222; border-left-width: 0; padding: 8px; text-align: center; font-size: 11px; }
  .sign div:first-child { border-left-width: 1px; }
  .sign b { display: block; font-size: 12px; } .sign i { display: block; font-style: normal; font-weight: 700; margin: 26px 10px 4px; min-height: 17px; border-bottom: 1.5px dotted #222; }
  .foot { margin-top: 6px; font-size: 9px; color: #666; text-align: center; }
`;

// company block (GET /meta/company, i.e. COMPANY_* in the backend .env), cached for the session
let companyCache = null;
export async function getCompany() {
  if (companyCache) return companyCache;
  try { companyCache = (await api.get('/meta/company')).data.data; } catch (e) { return { name: 'Aravai Masala' }; }
  return companyCache;
}

const LETTERHEAD = '<!--letterhead-->';
const letterhead = (c) => `<div class="lh">
  <div class="brand"><div class="name"><b>${esc((c.name || 'Aravai Masala').toUpperCase())}</b><span>SPICES &amp; FOOD PRODUCTS</span></div></div>
  <div class="addr">${[esc(c.address || 'Karur, Tamil Nadu – India.'), c.phone && `Phone : ${esc(c.phone)}`].filter(Boolean).join(' &nbsp;|&nbsp; ')}</div>
  ${[c.gstin && `GSTIN ${c.gstin}`, c.state && `State ${c.state}${c.state_code ? ` (${c.state_code})` : ''}`, c.email].filter(Boolean).length
    ? `<div class="addr">${[c.gstin && `GSTIN ${c.gstin}`, c.state && `State ${c.state}${c.state_code ? ` (${c.state_code})` : ''}`, c.email].filter(Boolean).map(esc).join(' &nbsp;|&nbsp; ')}</div>` : ''}
</div>`;

const metaCol = (rows) => `<div>${rows.map(([k, v]) => `<p><span>${esc(k)}</span><b>${esc(v)}</b></p>`).join('')}</div>`;
// letterhead + title + details box. left / right are [label, value] rows.
export const docHead = (title, left = [], right = []) => `${LETTERHEAD}<div class="title">${esc(title)}</div>
  <div class="meta">${metaCol(left)}${right.length ? metaCol(right) : ''}</div>`;

export const generated = () => {
  const d = new Date(); const p = (x) => String(x).padStart(2, '0');
  return [['Generated Date', `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`], ['Generated Time', d.toLocaleTimeString('en-US')]];
};
// MAT/2026/0001 ... (running number kept in this browser)
export const reportNo = (title) => {
  const code = String(title).replace(/[^a-z]/gi, '').slice(0, 3).toUpperCase() || 'REP';
  const year = new Date().getFullYear(); const key = `report.no.${code}.${year}`;
  let next = 1;
  try { next = Number(window.localStorage.getItem(key) || 0) + 1; window.localStorage.setItem(key, String(next)); } catch (e) { /* storage blocked */ }
  return `${code}/${year}/${String(next).padStart(4, '0')}`;
};

export const sign = (names) => `<div class="sign">${names.map(([role, who]) => `<div><b>${esc(role)}</b><i>${esc(who || '')}</i>(Name &amp; Designation)</div>`).join('')}</div>`;

const header = (title, ref) => docHead(title, [['Batch No', ref]], generated());
const remarks = (r) => (r ? `<h3>Remarks</h3><table><tr><td>${esc(r)}</td></tr></table>` : '');

export function blendingHtml(d) {
  const first = (d.ingredients || [])[0] || {};
  const lines = (d.ingredients || []).map((l, i) => `
    <tr><td>${i + 1}</td><td>${esc(l.material_code ? `${l.material_code} · ${l.ingredient_name}` : l.ingredient_name)}</td>
    <td class="r">${n(l.ingredient_weight)} kg</td><td class="r">${Number(l.percent).toFixed(2)}%</td></tr>`).join('');
  return `${header('BLENDING RECORD', d.batch_no)}
    <h3>Blending run</h3>
    ${grid([
      ['Batch', esc(d.batch_no)], ['Product', esc(d.product_name)],
      ['Recipe', esc(`${d.recipe_no} (v${d.version_no})`)], ['Machine', esc(`${d.machine_code} · ${d.machine_name}`)],
      ['Started', when(d.start_time)], ['Ended', when(d.end_time)],
      ['Mixing duration', d.mixing_duration_min ? `${n(d.mixing_duration_min)} min` : '—'], ['Status', status(d.status)],
    ])}
    <h3>Duration</h3>
    ${grid(durationRows(d).map(([k, v]) => [k, esc(v)]))}
    <h3>Ingredients (mixing %)</h3>
    <table><tr><th style="width:30px">#</th><th>Material</th><th class="r" style="width:110px">Weight</th><th class="r" style="width:80px">Mix %</th></tr>
    ${lines}
    <tr class="tot"><td></td><td>Total</td><td class="r">${n(d.total_input_weight)} kg</td><td class="r">100.00%</td></tr></table>
    <h3>Weight</h3>
    ${grid([
      ['Total ingredients (input)', kg(d.total_input_weight)], ['Blended weight (output)', `<span class="ok">${kg(d.output_weight)}</span>`],
      ['Wastage', `<span class="warn">${kg(d.wastage_weight || 0)} (${Number(d.loss_percent).toFixed(2)}%)</span>`], ['Initial weight (at batching)', Number(d.batching_kg) > 0 ? kg(d.batching_kg) : '—'],
    ])}
    ${remarks(d.remarks)}
    ${sign([['Done by', first.done_by_name || d.operator_name], ['Checked by', first.checked_by_name], ['Production in-charge', '']])}
    <div class="foot">Computer generated record</div>`;
}

export function packingHtml(d) {
  return `${header('PACKING RECORD', d.batch_no)}
    <h3>Packing run</h3>
    ${grid([
      ['Batch', esc(d.batch_no)], ['Product', esc(d.product_name)],
      ['Pack size', esc(`${d.sku_code} · ${d.packing_size_label}`)], ['Date', esc(d.packing_date)],
      ['Machine', esc(`${d.machine_code} · ${d.machine_name}`)], ['Operator', esc(d.operator_name)],
      ['Status', status(d.status)], ['Use by date', esc(d.use_by_date || '—')],
      ['Packing code', esc(d.packing_code || '—')], ['', ''],
    ])}
    <h3>Packets</h3>
    <table><tr><th>Total packets packed</th></tr>
    <tr><td><b>${n(d.total_bag_count)}</b></td></tr></table>
            <h3>Weight</h3>
    ${grid([
      ['Pack size (per packet)', d.bag_size_grams ? `${n(d.bag_size_grams)} g` : '—'], ['Packed (packets × pack size)', kg(d.total_packing_weight)],
    ])}
    <h3>Price (at the time of packing)</h3>
    ${grid([
      ['MRP per packet', money(d.mrp_snapshot)], ['Packet rate', money(d.bag_rate_snapshot)],
    ])}
    <h3>Machine counters</h3>
    ${grid([['Auger count', n(d.auger_count)], ['Puller count', n(d.puller_count)], ['Production count', n(d.production_count)], ['', '']])}
    <h3>Batch weight</h3>
    ${grid([
      ['Initial weight (at batching)', Number(d.batching_kg) > 0 ? kg(d.batching_kg) : '—'], ['Output after blending', kg(d.batch_output_kg)],
      [`Packed so far (${n(d.batch_runs)} ${Number(d.batch_runs) === 1 ? 'entry' : 'entries'})`, kg(d.batch_packed_kg)],
      ['Left to pack', kg(Math.max(Number(d.batch_output_kg) - Number(d.batch_packed_kg), 0))],
    ])}
    ${remarks(d.remarks)}
    ${sign([['Packed by', d.operator_name], ['Checked by', ''], ['Production in-charge', '']])}
    <div class="foot">Computer generated record</div>`;
}

// Prints from a hidden frame (no popup window, so browsers do not block it). Web only: returns false elsewhere.
export function printHtml(title, bodyHtml) {
  if (typeof document === 'undefined') return false;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  getCompany().then((co) => {
    const body = bodyHtml.startsWith('<!--sheets-->') ? bodyHtml : `<div class="sheet">${bodyHtml}</div>`;
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${body.split(LETTERHEAD).join(letterhead(co))}</body></html>`;
    const w = frame.contentWindow;
    w.document.open(); w.document.write(html); w.document.close();
    const go = () => { try { w.focus(); w.print(); } finally { setTimeout(() => frame.remove(), 1500); } };
    if (w.document.readyState === 'complete') setTimeout(go, 300); else frame.onload = () => setTimeout(go, 300);
  });
  return true;
}

// sales documents (invoice, credit note, delivery challan) are printed by src/salesPrint.js
const rs = (v) => `₹${Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const printBlending = (d) => printHtml(`Blending-${d.batch_no}`, blendingHtml(d));

// one saved Filtering / Roasting / Grinding session ("View details" popup on the process boards)
export function processHtml(d, label) {
  const temp = (v) => (v === null || v === undefined || v === '' ? '—' : `${n(v)} °C`);
  const extra = d.process_type === 'ROASTING'
    ? `<h3>Temperature</h3>${grid([['Temp before', temp(d.temp_before)], ['STD temp', temp(d.std_temp)], ['Temp after', temp(d.temp_after)], ['Code no', esc(d.code_no || '—')]])}`
    : d.process_type === 'GRINDING'
      ? `<h3>Grinding</h3>${grid([['Mesh size', esc(d.mesh_size ?? '—')], ['Sieved', esc(d.sieved || '—')]])}`
      : '';
  return `${header(`${String(label).toUpperCase()} RECORD`, d.batch_no)}
    <h3>${esc(label)} run</h3>
    ${grid([
      ['Batch', esc(d.batch_no)], ['Product', esc(d.product_name)],
      ['Material', esc(d.material_name)], ['Machine', esc(`${d.machine_code} · ${d.machine_name}`)],
      ['Started', when(d.start_time)], ['Expected completion', when(d.expected_end)],
      ['Ended', when(d.actual_end)], ['Status', status(d.status)],
      ...((d.group_names || []).length ? [['Processed together with', esc(d.group_names.join(', '))]] : []),
    ])}
    <h3>Duration</h3>
    ${grid(durationRows(d).map(([k, v]) => [k, esc(v)]))}
    <h3>Weight</h3>
    ${grid([
      ['I/P weight', kg(d.input_weight)], ['O/P weight', `<span class="ok">${kg(d.output_weight)}</span>`],
      ['Wastage', d.wastage_weight == null ? '—' : `<span class="warn">${kg(d.wastage_weight)} (${Number(d.loss_percent).toFixed(2)}%)</span>`],
    ])}
    ${extra}
    ${remarks(d.remarks)}
    ${sign([['Started by', d.started_by_name], ['Completed by', d.completed_by_name], ['Production in-charge', '']])}
    <div class="foot">Computer generated record</div>`;
}
export const printProcess = (d, label) => printHtml(`${label}-${d.batch_no}-${d.material_name}`, processHtml(d, label));
export const printPacking = (d) => printHtml(`Packing-${d.batch_no}-${d.sku_code}`, packingHtml(d));

// ---------------------------------------------------------------- Purchase order (purchase module)
// d = GET /purchase/orders/:id ; co = GET /meta/company. Terms = preset terms (standard_terms) + free text (additional_terms), split on real line breaks.
const PO_OK = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CLOSED'];
export function poHtml(d, co = {}, copy = '') {
  const coName = co.name || 'Aravai Masala';
  const terms = [d.standard_terms, d.additional_terms].filter(Boolean).join('\n').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);
  const rows = (d.lines || []).map((l, i) => {
    const taxable = Number(l.gross_amount || 0) - Number(l.discount_amount || 0);
    return `<tr><td>${i + 1}</td><td>${esc(l.material_description)}${l.specification ? `<br><small>${esc(l.specification)}</small>` : ''}</td>
      <td class="r">${n(l.ordered_qty)} ${esc(l.unit || '')}</td><td class="r">${rs(l.rate)}</td><td class="r">${Number(l.discount_percent) ? `${n(l.discount_percent)}%` : ''}</td>
      <td class="r">${rs(taxable)}</td><td class="r">${n(l.gst_percent)}%</td><td class="r">${rs(l.gst_amount)}</td><td class="r">${rs(l.line_total)}</td></tr>`;
  }).join('');
  const draft = !PO_OK.includes(d.status);
  return `
      ${copy ? `<div style="text-align:right;font-weight:900;margin-bottom:4px">${copy}</div>` : ''}
    ${docHead('PURCHASE ORDER', [['PO No', d.po_number], ['PO Date', d.po_date]], [['Status', String(d.status || '').replace('_', ' ')], ...generated()])}
    ${draft ? `<div style="border:2px solid #b45309;color:#b45309;font-weight:900;text-align:center;padding:6px;margin-bottom:10px;letter-spacing:1px">DRAFT – NOT APPROVED${['CANCELLED', 'REJECTED'].includes(d.status) ? ` (${status(d.status)})` : ''}</div>` : ''}
    ${grid([
      ['Vendor', `${esc(d.vendor_name)}${d.vendor_code ? ` (${esc(d.vendor_code)})` : ''}<br>${esc([d.vendor_address, d.vendor_city, d.vendor_state, d.vendor_pin].filter(Boolean).join(', '))}`],
      ['Vendor GSTIN / phone', esc([d.vendor_gst, d.vendor_mobile].filter(Boolean).join(' · ') || '—')],
      ['Indent', esc(d.indent_no)], ['Quotation', esc(d.quotation_no || 'Direct PO')],
      ['Expected delivery', esc(d.delivery_date || '—')], ['Deliver to', esc(d.delivery_address || '—')],
      ['Payment terms', esc([d.payment_terms, d.payment_days != null && `${d.payment_days} days`].filter(Boolean).join(' · ') || '—')],
      ['Advance', Number(d.advance_amount) ? rs(d.advance_amount) : '—'],
    ])}
    ${d.subject ? `<h3>Subject</h3><table><tr><td>${esc(d.subject)}</td></tr></table>` : ''}
    <h3>Items</h3>
    <table><tr><th>#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc%</th><th class="r">Taxable</th><th class="r">GST%</th><th class="r">GST</th><th class="r">Total</th></tr>${rows}</table>
    <table style="width:45%;margin-left:55%;margin-top:10px">
      <tr><td class="l">Taxable value</td><td class="r">${rs(d.sub_total)}</td></tr>
      <tr><td class="l">GST</td><td class="r">${rs(d.gst_total)}</td></tr>
      ${Number(d.freight_amount) ? `<tr><td class="l">Freight</td><td class="r">${rs(d.freight_amount)}</td></tr>` : ''}
      ${Number(d.additional_charges) ? `<tr><td class="l">Other charges</td><td class="r">${rs(d.additional_charges)}</td></tr>` : ''}
      <tr class="tot"><td>PO total</td><td class="r">${rs(d.total_amount)}</td></tr>
    </table>
    ${terms.length ? `<h3>Terms &amp; conditions</h3><table><tr><td><ol style="margin:0;padding-left:18px">${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></td></tr></table>` : ''}
    ${remarks(d.notes)}
    ${sign([['Prepared by', d.created_by_name], ['Approved by', d.approved_by_name], [`For ${coName.toUpperCase()}`, '']])}
    <div class="foot">Computer generated purchase order</div>`;
}
export const printPurchaseOrder = (d, co) => printHtml(`PO-${d.po_number}`,
  `<!--sheets--><div class="sheet" style="page-break-after:always">${poHtml(d, co, 'OFFICE COPY')}</div><div class="sheet">${poHtml(d, co, 'SUPPLIER COPY')}</div>`);
// several POs in one print job, one per page
export const printPurchaseOrders = (list, co, title = 'Purchase-Orders') => printHtml(title,
  `<!--sheets-->${list.map((d, i) => `<div class="sheet" style="${i < list.length - 1 ? 'page-break-after:always' : ''}">${poHtml(d, co)}</div>`).join('')}`);

  	 export function indentHtml(d, co = {}) {
  const rows = (d.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.material_description)}${l.specification ? `<br><small>${esc(l.specification)}</small>` : ''}</td>
    <td class="r">${n(l.required_qty)} ${esc(l.material_units || '')}</td><td>${esc(l.required_delivery_date || '—')}</td></tr>`).join('');
  return `<div class="head"><div class="co">${esc((co.name || 'Aravai Masala').toUpperCase())}</div>
    <div class="doc"><b>INDENT</b><div>${esc(d.indent_no)} · ${esc(d.indent_date)}</div><div>Status: ${status(d.status).toLowerCase()}</div></div></div>
    ${grid([['Requested by', esc(d.requested_by_name || d.requester_name || '—')], ['Purpose', esc(d.purpose || '—')]])}
    <h3>Items</h3><table><tr><th>#</th><th>Item</th><th class="r">Qty</th><th>Required date</th></tr>${rows}</table>
    ${sign([['Requested by', d.requested_by_name], ['Approved by', d.approved_by_name]])}`;
}
export const printIndent = (d, co) => printHtml(`Indent-${d.indent_no}`, indentHtml(d, co));

export function quotationHtml(q, co = {}) {
  const rows = (q.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.material_description)}</td><td class="r">${n(l.quantity)} ${esc(l.unit || '')}</td>
    <td class="r">${rs(l.rate)}</td><td class="r">${n(l.disc_percent)}%</td><td class="r">${n(l.gst_percent)}%</td><td class="r">${rs(l.line_total)}</td></tr>`).join('');
  return `<div class="head"><div class="co">${esc((co.name || 'Aravai Masala').toUpperCase())}</div>
    <div class="doc"><b>QUOTATION</b><div>${esc(q.quotation_no)} · ${esc(q.quotation_date)}</div><div>Indent ${esc(q.indent_no)}</div></div></div>
    ${grid([['Vendor', esc(q.vendor_name)], ['Valid till', esc(q.valid_until || '—')]])}
    <h3>Items</h3><table><tr><th>#</th><th>Item</th><th class="r">Qty</th><th class="r">Rate</th><th class="r">Disc</th><th class="r">GST</th><th class="r">Total</th></tr>${rows}</table>
    <table style="width:45%;margin-left:55%;margin-top:10px"><tr><td class="l">Taxable value</td><td class="r">${rs(q.sub_total)}</td></tr>
    <tr><td class="l">GST</td><td class="r">${rs(q.gst_total)}</td></tr><tr class="tot"><td>Total</td><td class="r">${rs(q.total_amount)}</td></tr></table>`;
}
// all vendors of one quotation, one per page
export const printQuotations = (list, co, title = 'Quotation') => printHtml(title,
  list.map((q, i) => `<div style="${i < list.length - 1 ? 'page-break-after:always' : ''}">${quotationHtml(q, co)}</div>`).join(''));

  export function grnHtml(g, co = {}) {
  const rows = (g.lines || []).map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.material_description)}</td><td class="r">${n(l.ordered_qty)} ${esc(l.unit || '')}</td>
    <td class="r">${n(l.received_qty)}</td><td class="r">${n(l.accepted_qty)}</td><td class="r">${n(l.rejected_qty)}</td>
    <td class="r">${rs(l.unit_cost)}</td><td class="r">${rs(l.line_value)}</td></tr>`).join('');
  return `<div class="head"><div class="co">${esc((co.name || 'Aravai Masala').toUpperCase())}</div>
    <div class="doc"><b>GOODS RECEIPT NOTE</b><div>${esc(g.grn_no)} · ${esc(g.grn_date)}</div><div>PO ${esc(g.po_number)}</div></div></div>
    ${grid([['Vendor', esc(g.vendor_name)], ['Invoice', esc(`${g.invoice_no || '—'}${g.invoice_date ? ` (${g.invoice_date})` : ''}`)], ['Challan', esc(g.challan_no || '—')], ['Vehicle', esc(g.vehicle_no || '—')]])}
    <h3>Items</h3><table><tr><th>#</th><th>Item</th><th class="r">Ordered</th><th class="r">Received</th><th class="r">Accepted</th><th class="r">Rejected</th><th class="r">Unit cost</th><th class="r">Value</th></tr>${rows}
    <tr class="tot"><td colspan="7">GRN value (accepted goods)</td><td class="r">${rs(g.grn_value)}</td></tr></table>
    ${remarks(g.remarks)}${sign([['Received by', g.received_by_name || g.created_by_name], ['Store in-charge', '']])}`;
}
export const printGrn = (g, co) => printHtml(`GRN-${g.grn_no}`, grnHtml(g, co));
