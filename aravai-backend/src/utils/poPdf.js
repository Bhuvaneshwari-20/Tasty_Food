// Purchase order PDF in the KR Tasty Foods "RM Purchase Order" format (Office Copy / Supplier Copy)
const PDFDocument = require('pdfkit');
const fs = require('fs');
const path = require('path');

const num = (n) => Number(n || 0).toFixed(2);
const day = (d) => {
  if (!d) return '';
  if (d instanceof Date) return d.toLocaleDateString('en-GB');
  return String(d).slice(0, 10).split('-').reverse().join('/');
};
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]} ${ONES[n % 10]}`.trim());
function words(n) {
  const parts = [];
  if (n >= 1e7) { parts.push(`${words(Math.floor(n / 1e7))} Crore`); n %= 1e7; }
  [[1e5, 'Lakh'], [1e3, 'Thousand'], [100, 'Hundred']].forEach(([v, name]) => { if (n >= v) { parts.push(`${two(Math.floor(n / v))} ${name}`); n %= v; } });
  if (n) parts.push(two(n));
  return parts.join(' ');
}
const inWords = (amount) => {
  const paise = Math.round(Number(amount || 0) * 100);
  const rest = paise % 100;
  return `${words(Math.floor(paise / 100)) || 'Zero'}${rest ? ` and ${two(rest)} Paise` : ''} Only`;
};

// x, width, heading, alignment
const COLS = [[30, 28, 'S.No', 'center'], [58, 188, 'Particulars', 'left'], [246, 46, 'Qty', 'right'], [292, 34, 'Units', 'left'], [326, 52, 'Rate', 'right'],
  [378, 34, 'Dis-1%', 'right'], [412, 34, 'Dis-2%', 'right'], [446, 36, 'GST %', 'right'], [482, 83, 'Amount(Rs.)', 'right']];

function page(doc, { p, lines }, c, label, preparedBy) {
  const B = 'Helvetica-Bold';
  const R = 'Helvetica';
  const text = (s, x, y, o = {}, font = R, size = 10) => doc.font(font).fontSize(size).text(String(s), x, y, { lineBreak: !!o.width, ...o });
  const box = (x, y, w, h) => doc.rect(x, y, w, h).lineWidth(0.8).stroke('#000');

  const logo = path.join(process.cwd(), 'uploads', 'kr-logo.png');
  if (fs.existsSync(logo)) doc.image(logo, 500, 28, { width: 60 });
  text(c.name.toUpperCase(), 30, 34, { width: 535, align: 'center' }, B, 15);
  text(c.address || '', 30, 53, { width: 535, align: 'center' });
  text([c.gstin && `GSTIN : ${c.gstin}`, c.phone && `Phone No : ${c.phone}`].filter(Boolean).join(' '), 30, 66, { width: 535, align: 'center' });
  text('RM Purchase Order', 30, 90, { width: 535, align: 'center', underline: true }, B, 12);

  text(`Order No. : ${p.po_number}`, 55, 112, {}, B);
  text(`Ref No.   :   ${p.indent_no || ''}`, 55, 125);
  text(`Date :  ${day(p.po_date)}`, 440, 112);

  text('To  :', 35, 146);
  text(p.vendor_name, 65, 159, {}, B);
  doc.font(R).fontSize(10).text([p.vendor_address, p.vendor_city].filter(Boolean).join('\n'), 65, 172, { width: 260 });
  const y0 = Math.max(doc.y + 8, 208);
  box(430, 160, 100, 24);
  text(label, 430, 167, { width: 100, align: 'center' }, B, 11);
  text(`Phone No  :   Mobile No  : ${p.vendor_mobile || ''}`, 65, y0);
  text(`GSTIN  : ${p.vendor_gst || ''}`, 65, y0 + 13);
  text('Our Ref. PI No  :', 340, y0 + 26);
  text('Sir', 55, y0 + 38);
  const subject = p.subject || `Purchase of ${lines.map((l) => l.material_description).join(', ')}`;
  doc.font(B).fontSize(10).text(`Sub : ${subject}`, 85, y0 + 55, { width: 470 });
  text('Warm greetings, We pleased to place order for the following items for our Company.', 85, doc.y + 3);

  let y = doc.y + 18;
  const head = () => {
    COLS.forEach(([x, w, h]) => { box(x, y, w, 18); text(h, x, y + 5, { width: w, align: 'center' }, B, 8); });
    y += 18;
  };
  head();
  lines.forEach((l, i) => {
    const cells = [i + 1, `${l.material_description}${l.specification ? `\n${l.specification}` : ''}`, Number(l.ordered_qty), l.unit || '', num(l.rate),
      Number(l.discount_percent) ? Number(l.discount_percent) : '', '', Number(l.gst_percent) ? Number(l.gst_percent) : '', num(l.line_total)];
    doc.font(R).fontSize(9);
    const h = Math.max(28, doc.heightOfString(String(cells[1]), { width: 180 }) + 12);
    if (y + h > 760) { doc.addPage(); y = 40; head(); }
    COLS.forEach(([x, w, , align], k) => { box(x, y, w, h); text(cells[k], x + 3, y + 7, { width: w - 6, align }, R, 9); });
    y += h;
  });
  if (y > 540) { doc.addPage(); y = 40; }

  doc.font(R).fontSize(8).text(`P.O Value in words Rs. : ${inWords(p.total_amount)}`, 35, y + 4, { width: 280 });
  const sum = lines.reduce((a, l) => a + Number(l.line_total || 0), 0);
  [['Total', sum, true], ['Additional Discount', 0], ['Other Charge', p.additional_charges], ['Freight Charge', p.freight_amount], ['P.F Charge', 0], ['Total Order Value', p.total_amount, true]]
    .forEach(([name, v, bold]) => {
      box(326, y, 239, 14);
      text(`${name} :`, 326, y + 3, { width: 150, align: 'right' }, bold ? B : R, 9);
      text(num(v), 482, y + 3, { width: 80, align: 'right' }, bold ? B : R, 9);
      y += 14;
    });

  y += 10;
  text('Terms & Conditions :', 35, y, {}, B);
  y += 15;
  const terms = [p.standard_terms, p.additional_terms].filter(Boolean).join('\n').split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  terms.forEach((t, i) => { doc.font(R).fontSize(10).text(`${i + 1}  ${t}`, 50, y, { width: 500 }); y = doc.y + 2; });
  if (y > 640) { doc.addPage(); y = 40; }

  box(80, y + 10, 440, 24);
  text('Note : Your product and services shall not harm the environmental aspects during the usage in our campus', 85, y + 18, { width: 430, align: 'center' }, R, 8.5);
  text(`Delivery Date : ${day(p.delivery_date)}`, 35, y + 48);
  text('Proprietor', 35, y + 108);
  const now = new Date();
  text(`${now.toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata' })}    ${now.toLocaleTimeString('en-US', { timeZone: 'Asia/Kolkata' })}`, 80, 790, {}, R, 8);
  text(`Prepared By : ${preparedBy}`, 260, 790, {}, R, 9);
  text('Page No : 1', 490, 790, {}, R, 9);
}

function purchaseOrderPdf(d, company = {}, copies = ['Supplier Copy'], preparedBy = '') {
  return new Promise((resolve, reject) => {
    // bottom margin 0 so the footer near the page end does not start a new page
    const doc = new PDFDocument({ size: 'A4', margins: { top: 30, left: 30, right: 30, bottom: 0 }, autoFirstPage: false });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    copies.forEach((label) => { doc.addPage(); page(doc, d, company, label, preparedBy); });
    doc.end();
  });
}

module.exports = { purchaseOrderPdf, supplierCopy: (d, company) => purchaseOrderPdf(d, company) };
