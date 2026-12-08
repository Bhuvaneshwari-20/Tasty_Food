// Print pages for the Blending and Packing records (web). Builds a clean A4 page and prints it from a hidden frame.
import { durationRows } from './durationInfo';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const n = (v) => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('en-IN', { maximumFractionDigits: 3 }));
const kg = (v) => (v === null || v === undefined || v === '' ? '—' : `${n(v)} kg`);
const money = (v) => (v === null || v === undefined || v === '' ? '—' : `₹${n(v)}`);
const when = (t) => (t ? esc(String(t).slice(0, 16)) : '—');
const status = (s) => esc(String(s || '').replace('_', ' '));

const CSS = `
  @page { size: A4; margin: 14mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { font-family: Arial, Helvetica, sans-serif; color: #1c1410; font-size: 12px; margin: 0; }
  .head { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 3px solid #7a1212; padding-bottom: 8px; margin-bottom: 14px; }
  .co { font-size: 20px; font-weight: 900; letter-spacing: 1px; color: #7a1212; }
  .co small { display: block; font-size: 11px; font-weight: 600; letter-spacing: 0; color: #6b5d55; }
  .doc { text-align: right; } .doc b { font-size: 16px; letter-spacing: 1px; } .doc div { color: #6b5d55; margin-top: 2px; }
  h3 { font-size: 11px; letter-spacing: 1.4px; color: #6b5d55; margin: 14px 0 5px; text-transform: uppercase; }
  table { width: 100%; border-collapse: collapse; }
  td, th { border: 1px solid #cfc3b8; padding: 5px 8px; text-align: left; vertical-align: top; }
  th { background: #f5ece3; font-size: 11px; }
  td.l { background: #faf5ef; color: #6b5d55; font-weight: 600; width: 22%; }
  td.v { font-weight: 700; width: 28%; }
  .r { text-align: right; } .tot td { background: #fff3e0; font-weight: 800; }
  .ok { color: #1b7a3a; } .warn { color: #b45309; }
  .sign { display: flex; gap: 24px; margin-top: 46px; }
  .sign div { flex: 1; border-top: 1px solid #1c1410; padding-top: 5px; text-align: center; font-size: 11px; color: #6b5d55; }
  .sign b { display: block; color: #1c1410; font-size: 12px; min-height: 15px; }
  .foot { margin-top: 18px; font-size: 10px; color: #8a7d74; text-align: center; }
`;

const header = (title, ref) => `
  <div class="head">
    <div class="co">ARAVAI MASALA<small>Manufacturing</small></div>
    <div class="doc"><b>${esc(title)}</b><div>Batch ${esc(ref)}</div><div>Printed ${esc(new Date().toLocaleString('en-IN'))}</div></div>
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
    <table><tr><th>Total packets</th><th>Accepted packets</th><th>Rejected packets</th></tr>
    <tr><td><b>${n(d.total_bag_count)}</b></td><td class="ok"><b>${n(d.accepted_bag_count)}</b></td><td class="warn"><b>${n(d.rejected_bag_count)}</b></td></tr></table>
    <h3>Weight</h3>
    ${grid([
      ['Pack size (per packet)', d.bag_size_grams ? `${n(d.bag_size_grams)} g` : '—'], ['Packed (packets × pack size)', kg(d.total_packing_weight)],
      ['Overall packet weight (entered)', kg(d.overall_weight_kg)], ['Accepted weight', kg(d.accepted_weight)],
      ['Rejected weight', kg(d.rejected_weight)],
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
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>${CSS}</style></head><body>${bodyHtml}</body></html>`;
  const frame = document.createElement('iframe');
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frame);
  const w = frame.contentWindow;
  w.document.open(); w.document.write(html); w.document.close();
  const go = () => { try { w.focus(); w.print(); } finally { setTimeout(() => frame.remove(), 1500); } };
  if (w.document.readyState === 'complete') setTimeout(go, 150); else frame.onload = () => setTimeout(go, 150);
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
export function poHtml(d, co = {}) {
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
    <div class="head">
      <div class="co">${esc(coName.toUpperCase())}<small>${esc([co.address, co.phone && `Ph ${co.phone}`, co.email].filter(Boolean).join(' · '))}</small>${co.gstin ? `<small>GSTIN: ${esc(co.gstin)}</small>` : ''}</div>
      <div class="doc"><b>PURCHASE ORDER</b><div>${esc(d.po_number)} · ${esc(d.po_date)}</div><div>Status: ${status(d.status).toLowerCase()}</div></div>
    </div>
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
export const printPurchaseOrder = (d, co) => printHtml(`PO-${d.po_number}`, poHtml(d, co));
// several POs in one print job, one per page
export const printPurchaseOrders = (list, co, title = 'Purchase-Orders') => printHtml(title,
  list.map((d, i) => `<div style="${i < list.length - 1 ? 'page-break-after:always' : ''}">${poHtml(d, co)}</div>`).join(''));