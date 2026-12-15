// Dropdown data for the purchase screens. Purchase / store staff usually have no Material / Vendor / Machine master rights,
// so these lists come from here (any purchase right is enough) instead of the master endpoints.
const { pool } = require('../config/db');
const P = require('../utils/purchaseCommon');
const AppError = require('../utils/AppError');
const { fyStart, fyLabel } = require('../utils/numbering');

async function lookups() {
  const [materials] = await pool.query(
    `SELECT m.id, m.material_code, m.material_name, m.unit, m.current_stock, c.category_name
       FROM materials m LEFT JOIN material_categories c ON c.id = m.category_id WHERE m.is_active = 1 ORDER BY m.material_name`);
  const [vendors] = await pool.query(
    `SELECT id, vendor_code, vendor_name, contact_person, mobile, email, city, gst_number, payment_terms, address
       FROM vendors WHERE status = 'ACTIVE' ORDER BY vendor_name`);
  const [vm] = await pool.query('SELECT vendor_id, material_id FROM vendor_materials');
  const [machines] = await pool.query('SELECT id, machine_code, machine_name, machine_type FROM machine_master ORDER BY machine_name');
  const [units] = await pool.query('SELECT unit_name FROM material_units ORDER BY unit_name');
  return {
    materials: materials.map((m) => ({ ...m, current_stock: Number(m.current_stock) })),
    // material_ids = what the vendor supplies (Vendor Master); the quotation form lists matching vendors first
    vendors: vendors.map((x) => ({ ...x, material_ids: vm.filter((r) => r.vendor_id === x.id).map((r) => r.material_id) })),
    machines, units: units.map((u) => u.unit_name),
    indent_types: P.INDENT_TYPES, payment_types: P.PAYMENT_TYPES, payment_modes: P.PAYMENT_MODES,
  };
}

// Numbers for the KPI chips of the purchase screens
async function summary() {
  const [[ind]] = await pool.query(
    `SELECT SUM(status = 'PENDING') AS pending, SUM(status IN ('APPROVED','QUOTATION_RECEIVED','PARTIALLY_ORDERED')) AS to_order FROM indent_master`);
  const [[qt]] = await pool.query("SELECT SUM(status = 'SUBMITTED') AS pending FROM quotation_master");
  const [[po]] = await pool.query(
    `SELECT SUM(status = 'PENDING_APPROVAL') AS pending, SUM(status IN ('APPROVED','ISSUED','PARTIALLY_RECEIVED')) AS to_receive FROM purchase_order_master`);
  const [[pay]] = await pool.query(
    `SELECT COALESCE(SUM(GREATEST(
              (CASE WHEN p.status = 'CLOSED'
                    THEN COALESCE(g.v, 0) + p.additional_charges + p.freight_amount
                    ELSE p.total_amount END) - COALESCE(vp.paid, 0), 0)), 0) AS outstanding
       FROM purchase_order_master p
       LEFT JOIN (SELECT po_id, SUM(grn_value) AS v FROM grn_master WHERE status = 'POSTED' GROUP BY po_id) g ON g.po_id = p.id
       LEFT JOIN (SELECT po_id, SUM(amount) AS paid FROM vendor_payments WHERE status = 'POSTED' GROUP BY po_id) vp ON vp.po_id = p.id
      WHERE p.status IN (?)`, [P.PO_PAYABLE]);
  const n = (x) => Number(x || 0);
  return {
    indents_pending_approval: n(ind.pending), indents_to_order: n(ind.to_order),
    quotations_pending_approval: n(qt.pending),
    orders_pending_approval: n(po.pending), orders_to_receive: n(po.to_receive),
    outstanding_payable: P.r2(pay.outstanding),
  };
}

// Read-only preview of the next document number (the real number is given on save, so it is only "approx.")
const SERIES = { indent: 'INDENT', quotation: 'QUOTATION', po: 'PO', purchase_order: 'PO', grn: 'GRN', payment: 'VPAY', vendor_payment: 'VPAY' };
async function nextNo(seriesRaw) {
  const key = String(seriesRaw || '').trim();
  const code = SERIES[key.toLowerCase()] || (Object.values(SERIES).includes(key.toUpperCase()) ? key.toUpperCase() : null);
  if (!code) throw new AppError(`Unknown number series ${key}. Use one of ${[...new Set(Object.keys(SERIES))].join(', ')}`);
  const [[s]] = await pool.query('SELECT prefix, year_scope, last_number, pad_length FROM document_sequences WHERE series_code = ?', [code]);
  if (!s) throw new AppError(`Number series ${code} is not set up`, 404);
   const year = fyStart();
  const next = s.year_scope !== null && s.year_scope !== year ? 1 : s.last_number + 1;
  const n = String(next).padStart(s.pad_length, '0');
  return { series: code, next_no: s.year_scope !== null ? `${s.prefix}${year}-${n}` : `${s.prefix}${n}`, approx: true };
}

module.exports = { lookups, summary, nextNo };
