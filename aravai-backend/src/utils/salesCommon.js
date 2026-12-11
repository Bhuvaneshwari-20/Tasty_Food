// Shared rules of the Sales module (Customer / Sales Order / Production Request / Invoice / Receipt).
const P = require('./purchaseCommon');

const { r2, r3, EPS, priceLine, enumOf, cleanLines } = P;
const r4 = (n) => Math.round(Number(n || 0) * 10000) / 10000;

const TAX_TYPES = ['INTRA', 'INTER']; // INTRA = same state (CGST + SGST), INTER = other state (IGST)
const PAYMENT_MODES = P.PAYMENT_MODES;

// order can be invoiced / produced for in these states
const ORDER_OPEN = ['ACCEPTED', 'PARTIALLY_DELIVERED'];

// GST split of an invoice. Round off = to the nearest rupee.
function invoiceTotals(lines, taxType) {
  const sub = r2(lines.reduce((s, l) => s + l.taxable, 0));
  const gst = r2(lines.reduce((s, l) => s + l.gst, 0));
  const cgst = taxType === 'INTRA' ? r2(gst / 2) : 0;
  const sgst = taxType === 'INTRA' ? r2(gst - cgst) : 0;
  const igst = taxType === 'INTER' ? gst : 0;
  const exact = r2(sub + gst);
  const total = Math.round(exact);
  return { sub_total: sub, gst_total: gst, cgst, sgst, igst, round_off: r2(total - exact), total_amount: total };
}

// kg of one pack size (weight_grams / 1000)
const packKg = (grams) => Number(grams || 0) / 1000;

// stock of a GRAM material is kept in grams; recipe quantities are in kg
const UNIT_FACTOR = { KG: 1, GRAM: 1000 };
const unitFactor = (unit) => UNIT_FACTOR[String(unit || '').toUpperCase()] || 1;

/* ---------- sales returns (credit notes) ---------- */
// REFUND / CREDIT credit notes lower what the customer owes and the net sales; REPLACEMENT is settled with new packs, so money does not change.
const CN_MONEY = ['REFUND', 'CREDIT'];
const CN_MONEY_SQL = "('REFUND','CREDIT')";
// money credited on one invoice by posted credit notes: use with an invoice alias, e.g. creditedSql('i')
// What lowers the balance: a CREDIT note always; a REFUND note only until the refund is paid (money handed back = the customer is square again).
// Net sales still count every REFUND / CREDIT note (CN_MONEY_SQL).
const cnBalanceSql = (cn = 'cn') => `(${cn}.resolution = 'CREDIT' OR (${cn}.resolution = 'REFUND' AND ${cn}.settlement_status = 'PENDING'))`;
const creditedSql = (inv) => `COALESCE((SELECT SUM(cn.total_amount) FROM sales_credit_notes cn
   WHERE cn.invoice_id = ${inv}.id AND cn.status = 'POSTED' AND ${cnBalanceSql('cn')}), 0)`;

/* ---------- customers ---------- */
const CUSTOMER_TYPES = ['CUSTOMER', 'AGENCY', 'WHOLESALE', 'DISTRIBUTOR', 'RETAIL'];
// GST state code (first 2 digits of a GSTIN) -> state name
const GST_STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};
const stateFromGstin = (g) => (g && g.length >= 2 ? GST_STATES[g.slice(0, 2)] || null : null);
// state code for a printed invoice: from the GSTIN, else from the state name
const stateCode = (gstin, state) => {
  if (gstin && GST_STATES[gstin.slice(0, 2)]) return gstin.slice(0, 2);
  const s = String(state || '').trim().toLowerCase();
  const hit = Object.entries(GST_STATES).find(([, n]) => n.toLowerCase() === s);
  return hit ? hit[0] : null;
};
const panFromGstin = (g) => (g && g.length >= 12 ? g.slice(2, 12) : null);

// HSN-wise tax summary of an invoice / credit note (printouts). lines: [{ hsn_code, gst_percent, taxable_amount, gst_amount }]
function hsnSummary(lines, taxType) {
  const m = new Map();
  lines.forEach((l) => {
    const k = `${l.hsn_code || '-'}|${Number(l.gst_percent)}`;
    const x = m.get(k) || { hsn_code: l.hsn_code || '-', gst_percent: Number(l.gst_percent), taxable: 0, gst: 0 };
    x.taxable = r2(x.taxable + Number(l.taxable_amount)); x.gst = r2(x.gst + Number(l.gst_amount));
    m.set(k, x);
  });
  return [...m.values()].map((x) => ({ ...x, cgst: taxType === 'INTER' ? 0 : r2(x.gst / 2), sgst: taxType === 'INTER' ? 0 : r2(x.gst - r2(x.gst / 2)), igst: taxType === 'INTER' ? x.gst : 0 }));
}

module.exports = {
  r2, r3, r4, EPS, priceLine, enumOf, cleanLines, TAX_TYPES, PAYMENT_MODES, ORDER_OPEN, invoiceTotals, packKg, unitFactor,
  CN_MONEY, CN_MONEY_SQL, cnBalanceSql, creditedSql, CUSTOMER_TYPES, GST_STATES, stateFromGstin, stateCode, panFromGstin, hsnSummary,
};
