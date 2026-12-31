// Vendor e-mails of the Purchase module:
//   sendQuotationAward(id) : "your quotation is approved" with the awarded lines (is_chosen, or all lines when none is chosen)
//   sendPurchaseOrder(id)  : the purchase order itself (same content as the printed PO)
// Neither function throws for a mail problem: the result is saved on the document (emailed_at / email_status) and returned,
// so an approval never fails because of e-mail. Call them after the transaction has committed.
const { pool } = require('../config/db');
const AppError = require('../utils/AppError');
const v = require('../utils/validate');
const { sendMail } = require('../utils/mailer');
const { company } = require('../utils/company');

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const money = (n) => (Math.round((Number(n) || 0) * 100) / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (n) => Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 });
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

const TH = 'style="background:#7A1212;color:#ffffff;padding:7px 9px;font-size:12px;text-align:left"';
const THR = 'style="background:#7A1212;color:#ffffff;padding:7px 9px;font-size:12px;text-align:right"';
const TD = 'style="border-bottom:1px solid #e5ddd3;padding:7px 9px;font-size:13px"';
const TDR = 'style="border-bottom:1px solid #e5ddd3;padding:7px 9px;font-size:13px;text-align:right"';

function companyBlock() {
  const c = company();
  return `<p style="margin:16px 0 0;color:#333;font-size:13px;line-height:19px">Regards,<br>Purchase Department<br><b>${esc(c.name)}</b>`
    + `${c.address ? `<br>${esc(c.address)}` : ''}${c.phone ? `<br>Phone: ${esc(c.phone)}` : ''}${c.email ? `<br>${esc(c.email)}` : ''}`
    + `${c.gstin ? `<br>GSTIN: ${esc(c.gstin)}` : ''}</p>`;
}

const recipient = (name, email) => {
  const to = String(email || '').trim();
  if (!to) throw new Error(`${name} has no email address in Vendor Master`);
  if (!EMAIL_RE.test(to)) throw new Error(`${name} has an invalid email address (${to})`);
  return to;
};

/* ------------------------------------------------------------- quotation */
async function loadQuotation(id) {
  const [[q]] = await pool.query(
    `SELECT q.*, i.indent_no, vn.vendor_name, vn.email AS vendor_email, DATE_FORMAT(q.approved_at, '%d-%m-%Y') AS approved_on
       FROM quotation_master q JOIN indent_master i ON i.id = q.indent_id JOIN vendors vn ON vn.id = q.vendor_id WHERE q.id = ?`, [id]);
  if (!q) throw new AppError('Quotation not found', 404);
  const [lines] = await pool.query('SELECT * FROM quotation_details WHERE quotation_id = ? ORDER BY id', [id]);
  const chosen = lines.filter((l) => l.is_chosen);
  return { q, lines: chosen.length ? chosen : lines, partial: chosen.length > 0 && chosen.length < lines.length };
}

function quotationHtml({ q, lines, partial }, kind = 'award') {
  const sub = lines.reduce((s, l) => s + Number(l.line_amount) - Number(l.disc_amount), 0);
  const gst = lines.reduce((s, l) => s + Number(l.gst_amount), 0);
  const charges = Number(q.additional_charges) || 0;
  const total = sub + gst + charges;
  const rows = lines.map((l) => `<tr><td ${TD}>${esc(l.material_description)}</td><td ${TDR}>${qty(l.quantity)} ${esc(l.unit || '')}</td>`
    + `<td ${TDR}>${money(l.rate)}</td><td ${TDR}>${Number(l.disc_percent) ? `${Number(l.disc_percent)}%` : '-'}</td>`
    + `<td ${TDR}>${Number(l.gst_percent)}%</td><td ${TDR}>${money(l.line_total)}</td></tr>`).join('');
  const delivery = q.delivery_days ? `within ${Number(q.delivery_days)} day(s) of the purchase order` : (q.delivery_period || '');
  const c = company();
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222;max-width:680px">
    <p>Dear ${esc(q.vendor_name)},</p>
    <p>${kind === 'verify'
      ? `Thank you for your quotation against our indent <b>${esc(q.indent_no)}</b>. We have recorded it as shown below. Please check the details and reply to this e-mail only if anything is incorrect.`
      : `We are pleased to inform you that your quotation against our indent <b>${esc(q.indent_no)}</b> has been <b>approved</b>${q.approved_on ? ` on ${esc(q.approved_on)}` : ''}${partial ? ' for the items listed below' : ''}.`}</p>    <p style="margin:0 0 12px">Our quotation ref: <b>${esc(q.quotation_no)}</b>${q.vendor_ref_no ? `<br>Your ref: <b>${esc(q.vendor_ref_no)}</b>` : ''}</p>
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #e5ddd3">
      <tr><th ${TH}>Item</th><th ${THR}>Qty</th><th ${THR}>Rate</th><th ${THR}>Disc</th><th ${THR}>GST</th><th ${THR}>Amount</th></tr>
      ${rows}
      <tr><td ${TD} colspan="5" align="right">Taxable value</td><td ${TDR}>${money(sub)}</td></tr>
      <tr><td ${TD} colspan="5" align="right">GST</td><td ${TDR}>${money(gst)}</td></tr>
      ${charges ? `<tr><td ${TD} colspan="5" align="right">Other charges${q.charges_note ? ` (${esc(q.charges_note)})` : ''}</td><td ${TDR}>${money(charges)}</td></tr>` : ''}
      <tr><td ${TD} colspan="5" align="right"><b>Total</b></td><td ${TDR}><b>${money(total)}</b></td></tr>
    </table>
    <p style="margin-top:14px">${delivery ? `Delivery: <b>${esc(delivery)}</b><br>` : ''}${q.payment_terms ? `Payment terms: <b>${esc(q.payment_terms)}</b>` : ''}</p>
      ${kind === 'verify'
      ? '<p>This is an acknowledgement only, not an order. Please do not dispatch any material. We will inform you after the quotations are reviewed.</p>'
      : '<p><b>A formal purchase order will be sent shortly.</b> Please do not dispatch the material until you receive the purchase order.</p>'}
    ${companyBlock()}
  </div>`;
  return { subject: kind === 'verify' ? `Quotation ${q.quotation_no} received, please verify - ${c.name}` : `Quotation ${q.quotation_no} approved - ${c.name}`, html };
}

async function saveQuotationStatus(id, sent, status) {
  await pool.query(`UPDATE quotation_master SET email_status = ?${sent ? ', emailed_at = NOW()' : ''} WHERE id = ?`, [status.slice(0, 255), id]);
}

/**
 * Mails the award to the vendor of an APPROVED quotation. Never throws.
 * force = false: a quotation that was already e-mailed is not mailed again.
 */
async function sendQuotationAward(idRaw, { force = true } = {}) {
  let status; let sent = false; let id = null; let vendor = '';
  try {
    id = v.toId(idRaw, 'quotation id');
    const d = await loadQuotation(id);
    vendor = d.q.vendor_name;
    if (d.q.status !== 'APPROVED') throw new Error(`quotation is ${String(d.q.status).toLowerCase()}, only an approved quotation is mailed`);
    if (!force && d.q.emailed_at) return { quotation_id: id, vendor_name: vendor, sent: false, skipped: true, message: d.q.email_status || 'Already sent' };
    const to = recipient(d.q.vendor_name, d.q.vendor_email);
    const { subject, html } = quotationHtml(d);
    await sendMail({ to, subject, html });
    sent = true; status = `Sent to ${to}`;
  } catch (e) {
    status = `Not sent: ${e.message}`;
    console.error('Quotation vendor email:', e.message);
  }
  if (id) { try { await saveQuotationStatus(id, sent, status); } catch (e) { console.error('Quotation email status:', e.message); } }
  return { quotation_id: id, vendor_name: vendor, sent, message: status.slice(0, 255) };
}

/* ------------------------------------------------------- purchase order */
async function loadPo(id) {
  const [[p]] = await pool.query(
    `SELECT p.*, i.indent_no, q.quotation_no, vn.vendor_name, vn.email AS vendor_email, vn.address AS vendor_address, vn.city AS vendor_city,
            vn.gst_number AS vendor_gst, vn.mobile AS vendor_mobile
       FROM purchase_order_master p JOIN indent_master i ON i.id = p.indent_id JOIN vendors vn ON vn.id = p.vendor_id
       LEFT JOIN quotation_master q ON q.id = p.quotation_id WHERE p.id = ?`, [id]);
  if (!p) throw new AppError('Purchase order not found', 404);
  const [lines] = await pool.query('SELECT * FROM purchase_order_details WHERE po_id = ? ORDER BY id', [id]);
  return { p, lines };
}

// numbered terms: preset terms (standard_terms) + free text (additional_terms), one per real line break
const termsOf = (p) => [p.standard_terms, p.additional_terms].filter(Boolean).join('\n').split(/\r?\n/).map((x) => x.trim()).filter(Boolean);

function poHtml({ p, lines }) {
  const c = company();
  const rows = lines.map((l, i) => {
    const taxable = Number(l.gross_amount) - Number(l.discount_amount);
    return `<tr><td ${TD}>${i + 1}. ${esc(l.material_description)}</td><td ${TDR}>${qty(l.ordered_qty)} ${esc(l.unit || '')}</td><td ${TDR}>${money(l.rate)}</td>`
      + `<td ${TDR}>${Number(l.discount_percent) ? `${Number(l.discount_percent)}%` : '-'}</td><td ${TDR}>${money(taxable)}</td>`
      + `<td ${TDR}>${Number(l.gst_percent)}%</td><td ${TDR}>${money(l.gst_amount)}</td><td ${TDR}>${money(l.line_total)}</td></tr>`;
  }).join('');
  const terms = termsOf(p);
  const html = `
  <div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;color:#222;max-width:760px">
    <p>Dear ${esc(p.vendor_name)},</p>
    <p>Please find below our purchase order <b>${esc(p.po_number)}</b> dated <b>${esc(String(p.po_date).slice(0, 10))}</b>. Kindly supply the following items as per the terms below and quote the PO number on your invoice.</p>
    <table cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;border:1px solid #e5ddd3">
      <tr><th ${TH}>Item</th><th ${THR}>Qty</th><th ${THR}>Rate</th><th ${THR}>Disc</th><th ${THR}>Taxable</th><th ${THR}>GST %</th><th ${THR}>GST</th><th ${THR}>Total</th></tr>
      ${rows}
      <tr><td ${TD} colspan="7" align="right">Taxable value</td><td ${TDR}>${money(p.sub_total)}</td></tr>
      <tr><td ${TD} colspan="7" align="right">GST</td><td ${TDR}>${money(p.gst_total)}</td></tr>
      ${Number(p.freight_amount) ? `<tr><td ${TD} colspan="7" align="right">Freight</td><td ${TDR}>${money(p.freight_amount)}</td></tr>` : ''}
      ${Number(p.additional_charges) ? `<tr><td ${TD} colspan="7" align="right">Other charges</td><td ${TDR}>${money(p.additional_charges)}</td></tr>` : ''}
      <tr><td ${TD} colspan="7" align="right"><b>PO total</b></td><td ${TDR}><b>${money(p.total_amount)}</b></td></tr>
    </table>
    <p style="margin-top:14px">
      ${p.delivery_date ? `Expected delivery: <b>${esc(String(p.delivery_date).slice(0, 10))}</b><br>` : ''}
      ${p.delivery_address ? `Deliver to: <b>${esc(p.delivery_address)}</b><br>` : ''}
      ${p.payment_terms ? `Payment terms: <b>${esc(p.payment_terms)}</b>${p.payment_days != null ? ` (${Number(p.payment_days)} days)` : ''}<br>` : ''}
      Indent: ${esc(p.indent_no)}${p.quotation_no ? ` &middot; Quotation: ${esc(p.quotation_no)}` : ''}
    </p>
    ${terms.length ? `<p style="margin-bottom:4px"><b>Terms &amp; conditions</b></p><ol style="margin-top:0;padding-left:20px">${terms.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>` : ''}
    ${companyBlock()}
  </div>`;
  return { subject: `Purchase Order ${p.po_number} - ${c.name}`, html };
}

const PO_SENDABLE = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED'];

// Mails an approved PO to its vendor. Throws only for "PO not found / not approved" (checked before anything is sent).
async function sendPurchaseOrder(idRaw) {
  const id = v.toId(idRaw, 'purchase order id');
  const d = await loadPo(id);
  if (!PO_SENDABLE.includes(d.p.status)) throw new AppError(`PO ${d.p.po_number} is ${d.p.status.toLowerCase().replace(/_/g, ' ')}. Only an approved PO can be e-mailed`, 409);
  let status; let sent = false;
  try {
    const to = recipient(d.p.vendor_name, d.p.vendor_email);
    const { subject, html } = poHtml(d);
      await sendMail({ to, subject, html, attachments: [{ filename: `${d.p.po_number}_Supplier_Copy.pdf`, content: await require('../utils/poPdf').supplierCopy(d, company()) }] });
    sent = true; status = `Sent to ${to}`;
  } catch (e) {
    status = `Not sent: ${e.message}`;
    console.error('PO vendor email:', e.message);
  }
  await pool.query(`UPDATE purchase_order_master SET email_status = ?${sent ? ', emailed_at = NOW()' : ''} WHERE id = ?`, [status.slice(0, 255), id]);
  return { po_id: id, vendor_name: d.p.vendor_name, sent, message: status.slice(0, 255) };
}

// Mails the vendor a copy of the quotation we entered, so he can check it. Never throws, saves nothing.
async function sendQuotationReceived(idRaw) {
  let status; let sent = false; let id = null; let vendor = '';
  try {
    id = v.toId(idRaw, 'quotation id');
    const d = await loadQuotation(id);
    vendor = d.q.vendor_name;
    const to = recipient(d.q.vendor_name, d.q.vendor_email);
    const { subject, html } = quotationHtml(d, 'verify');
    await sendMail({ to, subject, html });
    sent = true; status = `Verification sent to ${to}`;
  } catch (e) {
    status = `Not sent: ${e.message}`;
    console.error('Quotation verification email:', e.message);
  }
  return { quotation_id: id, vendor_name: vendor, sent, message: status.slice(0, 255) };
}
module.exports = { sendQuotationAward, sendQuotationReceived, sendPurchaseOrder, quotationHtml, poHtml };
module.exports.loadPo = loadPo;