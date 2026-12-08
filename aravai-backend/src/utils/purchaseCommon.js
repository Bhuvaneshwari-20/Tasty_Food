// Shared rules of the Purchase module (Indent / Quotation / PO / GRN / Vendor Payment).
const AppError = require('./AppError');
const v = require('./validate');

const r2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const r3 = (n) => Math.round(Number(n || 0) * 1000) / 1000;
const EPS = 0.0005;

const INDENT_TYPES = ['RAW_MATERIAL', 'MACHINE', 'OTHER'];
const PAYMENT_TYPES = ['ADVANCE', 'PARTIAL', 'FINAL'];
const PAYMENT_MODES = ['CASH', 'BANK_TRANSFER', 'CHEQUE', 'UPI', 'OTHER'];

// Indent can be quoted / ordered in these states
const INDENT_OPEN = ['APPROVED', 'QUOTATION_RECEIVED', 'PARTIALLY_ORDERED'];
// A PO in these states holds its quantity against the indent (REJECTED / CANCELLED release it, CLOSED keeps only what was accepted)
const PO_LIVE = ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED'];
// GRN and payments are allowed only after approval
const PO_RECEIVABLE = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED'];
const PO_PAYABLE = ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'COMPLETED', 'CLOSED'];

/**
 * One priced line (quotation or PO):
 *   gross = qty x rate,  discount = gross x disc%,  taxable = gross - discount,  gst = taxable x gst%,  total = taxable + gst
 */
function priceLine(qty, rate, discPercent, gstPercent) {
  const gross = r2(qty * rate);
  const discount = r2(gross * (discPercent / 100));
  const taxable = r2(gross - discount);
  const gst = r2(taxable * (gstPercent / 100));
  return { gross, discount, taxable, gst, total: r2(taxable + gst) };
}

// Header totals from priced lines + charges
function totals(lines, charges = 0, freight = 0) {
  const sub = r2(lines.reduce((s, l) => s + l.taxable, 0));
  const gst = r2(lines.reduce((s, l) => s + l.gst, 0));
  return { sub_total: sub, gst_total: gst, total_amount: r2(sub + gst + charges + freight) };
}

// Validates the money fields that every priced line has
function cleanPriceFields(l, label) {
  const rate = v.num(l.rate, `${label}: rate`, { max: 999999999, decimals: 2 });
  if (rate <= 0) throw new AppError(`${label}: rate must be greater than 0`);
  const disc = v.num(l.disc_percent ?? l.discount_percent, `${label}: discount %`, { max: 100, decimals: 2 });
  const gst = v.num(l.gst_percent, `${label}: GST %`, { max: 100, decimals: 2 });
  return { rate, disc, gst };
}

const cleanLines = (raw, what = 'item') => {
  if (!Array.isArray(raw) || !raw.length) throw new AppError(`Add at least one ${what}`);
  if (raw.length > 200) throw new AppError(`At most 200 ${what}s are allowed`);
  return raw;
};

const enumOf = (val, list, label, fallback) => {
  const s = v.clean(val);
  if (!s) {
    if (fallback !== undefined) return fallback;
    throw new AppError(`${label} is required`);
  }
  const u = s.toUpperCase();
  if (!list.includes(u)) throw new AppError(`${label} must be one of ${list.join(', ')}`);
  return u;
};

module.exports = {
  r2, r3, EPS, INDENT_TYPES, PAYMENT_TYPES, PAYMENT_MODES, INDENT_OPEN, PO_LIVE, PO_RECEIVABLE, PO_PAYABLE,
  priceLine, totals, cleanPriceFields, cleanLines, enumOf,
};
