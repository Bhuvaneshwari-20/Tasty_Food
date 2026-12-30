// Shared bits of the Sales screens:
//   Customer -> Sales Order -> (stock?) Invoice  |  (short) Production Request -> (ingredients short) Purchase Indent
//   -> Customer Receipt.  Finished Goods stock and the Business Report.
import { useCallback, useEffect, useState } from 'react';
import api, { getToken } from './api';
import { API_URL } from './config';
import { buildImageForm, uploadCfg } from './weighing';

// status -> label + Badge tone, per document
export const SALES_STATUS = {
  order: {
    PENDING: ['Waiting to accept', 'warn'], ACCEPTED: ['Accepted', 'green'], PARTIALLY_DELIVERED: ['Partly delivered', 'warn'],
    DELIVERED: ['Delivered', 'ok'], CLOSED: ['Closed (short)', 'grey'], REJECTED: ['Rejected', 'danger'], CANCELLED: ['Cancelled', 'grey'],
  },
  // production request stage (worked out by the server)
  stage: {
    NO_RECIPE: ['Recipe qty missing', 'danger'], SHORT: ['Ingredients short', 'danger'], WAITING_MATERIAL: ['Waiting for purchase', 'warn'],
    READY: ['Ready to start', 'green'], IN_PRODUCTION: ['In production', 'primary'], COMPLETED: ['Completed', 'ok'], CANCELLED: ['Cancelled', 'grey'],
  },
  // stock check of an open order (list)
  stock: { IN_STOCK: ['In stock', 'ok'], TO_BUNDLE: ['In stock, to bundle', 'warn'], PART: ['Part in stock', 'warn'], SHORT: ['Not in stock', 'danger'], NONE: ['', 'grey'] },
  payment: { UNPAID: ['Unpaid', 'danger'], PARTIALLY_PAID: ['Partly paid', 'warn'], PAID: ['Paid', 'ok'] },
  posted: { POSTED: ['Posted', 'ok'], CANCELLED: ['Cancelled', 'grey'] },
  // sales return (credit note)
  resolution: { REFUND: ['Refund', 'warn'], REPLACEMENT: ['Replacement', 'info'], CREDIT: ['Credit to account', 'primary'] },
  settlement: { PENDING: ['To settle', 'warn'], COMPLETED: ['Settled', 'ok'] },
  condition: { RESALEABLE: ['Resaleable', 'ok'], DAMAGED: ['Damaged', 'danger'] },
  // dispatch / delivery challan, and the delivery status of an invoice
  dispatch: { DISPATCHED: ['In transit', 'info'], DELIVERED: ['Delivered', 'ok'], CANCELLED: ['Cancelled', 'grey'] },
  delivery: { PENDING: ['Not sent', 'warn'], PARTIAL: ['Part sent', 'warn'], IN_TRANSIT: ['In transit', 'info'], DELIVERED: ['Delivered', 'ok'] },
  procurement: { AVAILABLE: ['In stock', 'ok'], SHORTAGE_PENDING: ['Short - no indent', 'danger'], INDENT_RAISED: ['Indent raised', 'warn'] },
};
export const salesStatusOf = (doc, s) => {
  const x = (SALES_STATUS[doc] || {})[s];
  return { label: x ? x[0] : String(s || '').replace(/_/g, ' '), tone: x ? x[1] : 'grey' };
};

export const TAX_TYPES = [
  { value: 'INTRA', label: 'Same state (CGST + SGST)' }, { value: 'INTER', label: 'Other state (IGST)' },
];
export const taxLabel = (t) => (TAX_TYPES.find((x) => x.value === t) || {}).label || t;

// rate before GST that gives the MRP after GST (default selling rate)
export const rateFromMrp = (mrp, gst) => Math.round((Number(mrp || 0) / (1 + Number(gst || 0) / 100)) * 100) / 100;
export const packLabel = (p) => `${p.product_name} · ${p.packing_size_label}`;
// a selling rate can have 4 decimals (2.9394): never show it rounded to 2
export const rateText = (n) => `₹ ${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
// "(Free)" = an older document where the free packets are a line of their own; now they are on the paid line (free_qty)
export const lineName = (l) => `${l.product_name} · ${l.packing_size_label}${l.is_free ? ' (Free)' : ''}`;

/* ---------- bags ----------  stock and quantities are always packets; bags are only another way to read / type them */
const round2 = (n) => Math.round(Number(n || 0) * 100) / 100;
const nf = (n) => Number(n || 0).toLocaleString('en-IN');
// 900 packets, 400 per bag -> "2 bags + 100 pkts"
export const bagText = (qty, pcs) => {
  const q = Number(qty || 0);
  if (!(pcs > 0)) return `${nf(q)} pkts`;
  const b = Math.floor(q / pcs); const o = q % pcs;
  const bags = `${nf(b)} bag${b === 1 ? '' : 's'}`;
  return b && o ? `${bags} + ${nf(o)} pkts` : b ? bags : `${nf(o)} pkts`;
};
export const kgOf = (qty, grams) => Math.round(Number(qty || 0) * Number(grams || 0)) / 1000;
export const FREE_VALUE_DEFAULT = 10;   // Rs per bag of free packets; the server's value comes with /sales/lookups
export const defaultFreeValue = (free, pcs, perBag = FREE_VALUE_DEFAULT) => (pcs > 0 && free > 0 ? round2((perBag * free) / pcs) : 0);
// same maths as the server (utils/salesCommon.js priceSaleLine) - only used to preview while typing
export function priceSaleLine({ qty, bagRate, pcs, rate, disc = 0, gst = 0, freeValue = 0 }) {
  const gross = pcs > 0 && bagRate !== null && bagRate !== undefined ? round2((qty * Number(bagRate)) / pcs) : round2(qty * Number(rate || 0));
  const discount = round2(gross * (Number(disc || 0) / 100));
  const taxable = round2(gross - discount + Number(freeValue || 0));
  const tax = round2(taxable * (Number(gst || 0) / 100));
  return { gross, discount, taxable, gst: tax, total: round2(taxable + tax) };
}
export const pricePart = (l, qty, freeValue) => priceSaleLine({ qty, freeValue, bagRate: l.bag_rate, pcs: l.pcs_per_bag, rate: l.rate, disc: l.disc_percent, gst: l.gst_percent });
export const freeValuePart = (l, free, leftQty, leftValue) => (free <= 0 ? 0 : free >= leftQty ? round2(leftValue) : Math.min(round2((Number(l.free_value) * free) / l.free_qty), round2(leftValue)));
// "₹ 2,000.00 / bag" or, for a line without a bag size, "₹ 2.9394"
export const lineRate = (l) => `${l.bag_rate !== null && l.bag_rate !== undefined ? `${rateText(l.bag_rate)} / bag` : rateText(l.rate)}${l.disc_percent ? ` -${l.disc_percent}%` : ''}`;
// "2 bags + 100 pkts" of the paid packets of a saved line
export const paidText = (l) => bagText(l.quantity, l.pcs_per_bag);

/* ---------- e-Way Bill + proof of delivery ---------- */
export const POD_CONDITIONS = [
  { value: 'GOOD', label: 'Good condition' }, { value: 'SHORT', label: 'Received short' },
  { value: 'DAMAGED', label: 'Received damaged' }, { value: 'INTERCHANGED', label: 'Product interchanged' },
];
export const conditionLabel = (c) => (POD_CONDITIONS.find((x) => x.value === c) || {}).label || null;
// same rules as the server: number, date and valid until go together. required = the e-Way Bill form itself
export const ewayErrors = (f, required) => {
  const e = {};
  if (!f.eway_no) { if (required) e.eway_no = 'Enter the number'; return e; }
  if (!/^[0-9]{12}$/.test(f.eway_no)) e.eway_no = '12 digits';
  if (!f.eway_date) e.eway_date = 'Enter the date';
  if (!f.eway_valid_until) e.eway_valid_until = 'Enter the date';
  else if (f.eway_date && f.eway_valid_until < f.eway_date) e.eway_valid_until = 'Before the e-Way Bill date';
  return e;
};
// kind = 'eway' | 'pod'
export async function uploadDispatchPhoto(id, kind, uri) {
  return (await api.post(`/sales/dispatches/${id}/photo/${kind}`, await buildImageForm(uri), uploadCfg)).data.data;
}
// v changes after each upload, so a replaced photo is loaded again
export const dispatchPhotoUri = (id, kind, v = 0) => `${API_URL}/sales/dispatches/${id}/photo/${kind}/file?v=${v}&token=${encodeURIComponent(getToken() || '')}`;

export const kgText = (n) => `${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 3 })} kg`;
export const pktText = (n) => `${Number(n || 0).toLocaleString('en-IN')} pkt`;

export const CUSTOMER_TYPES = [
  { value: 'CUSTOMER', label: 'Customer' }, { value: 'RETAIL', label: 'Retail' }, { value: 'WHOLESALE', label: 'Wholesale' },
  { value: 'DISTRIBUTOR', label: 'Distributor' }, { value: 'AGENCY', label: 'Agency' },
];
export const customerTypeLabel = (t) => (CUSTOMER_TYPES.find((x) => x.value === t) || {}).label || t || 'Customer';

export const TRANSPORT_MODES = [
  { value: 'OWN_VEHICLE', label: 'Own vehicle', icon: 'truck-outline' }, { value: 'TRANSPORT', label: 'Transport / lorry', icon: 'truck-cargo-container' },
  { value: 'COURIER', label: 'Courier', icon: 'package-variant-closed' }, { value: 'CUSTOMER_PICKUP', label: 'Customer pickup', icon: 'account-arrow-left-outline' },
];
export const transportLabel = (m) => (TRANSPORT_MODES.find((x) => x.value === m) || {}).label || m;

export const RETURN_REASONS = ['Damaged / torn pack', 'Expired / near expiry', 'Quality complaint', 'Wrong item supplied', 'Excess stock returned', 'Other'];
export const RESOLUTIONS = [
  { value: 'CREDIT', label: 'Credit to account', icon: 'account-cash-outline' }, { value: 'REFUND', label: 'Refund money', icon: 'cash-refund' },
  { value: 'REPLACEMENT', label: 'Replace packets', icon: 'swap-horizontal' },
];

// GST state code (first 2 digits of a GSTIN) -> state name (same list as the server)
export const GST_STATES = {
  '01': 'Jammu & Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand',
  '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh', '10': 'Bihar', '11': 'Sikkim',
  '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya',
  '18': 'Assam', '19': 'West Bengal', '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh',
  '24': 'Gujarat', '26': 'Dadra & Nagar Haveli and Daman & Diu', '27': 'Maharashtra', '29': 'Karnataka', '30': 'Goa',
  '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman & Nicobar',
  '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
};

// API error that the user may override (credit limit): { message, canOverride } or null
export const creditLimitError = (e) => {
  const d = e?.response?.data;
  return d && d.code === 'CREDIT_LIMIT' ? { message: d.message, canOverride: !!(d.details && d.details.can_override) } : null;
};

// Dropdown data (customers / pack sizes with stock / products). Refreshed each time a form opens.
let cache = null;
let pending = null;
// free packet offer: is the rule running on this order date? (no dates = always)
export const ruleOn = (rule, date) => !!rule && !(rule.valid_from && date < rule.valid_from) && !(rule.valid_to && date > rule.valid_to);
export const dmy = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('-') : '');
export function useSalesLookups(enabled = true) {
  const [data, setData] = useState(cache);
  const [error, setError] = useState('');
  const load = useCallback(async (force) => {
    if (cache && !force) { setData(cache); return; }
    try {
      pending = pending || api.get('/sales/lookups').then((r) => r.data.data);
      cache = await pending;
      setData(cache); setError('');
    } catch (e) { setError(e.response?.data?.message || e.message); } finally { pending = null; }
  }, []);
  useEffect(() => { if (enabled) load(true); }, [enabled, load]);
  return { data, error, reload: () => load(true) };
}
