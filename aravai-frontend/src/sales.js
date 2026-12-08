// Shared bits of the Sales screens:
//   Customer -> Sales Order -> (stock?) Invoice  |  (short) Production Request -> (ingredients short) Purchase Indent
//   -> Customer Receipt.  Finished Goods stock and the Business Report.
import { useCallback, useEffect, useState } from 'react';
import api from './api';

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
  stock: { IN_STOCK: ['In stock', 'ok'], PART: ['Part in stock', 'warn'], SHORT: ['Not in stock', 'danger'], NONE: ['', 'grey'] },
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
