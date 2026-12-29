// Every screen / process a Super Admin can give to a person, grouped the way the menu is.
//   actions : the rights that mean something for that module (only these are shown as switches)
//   needs   : other modules whose screens it reads from (dropdowns, lists). Giving the module also gives VIEW of these.
//   labels  : what a right means for that module, in plain words
//   also    : read-only screens that come with VIEW of the module
// Super Admin always has everything. "users" (account management) is Super Admin only and is not listed.
const V = 'view', C = 'create', E = 'edit', D = 'delete', P = 'approve', R = 'reject';
const ACTIONS = [V, C, E, D, P, R];
const ACTION_LABEL = { view: 'View', create: 'Add', edit: 'Edit', delete: 'Delete', approve: 'Approve', reject: 'Reject' };
// Lab test modules: one per test stage, each with its own Enter / Edit / Approve / Reject rights (utils/labModules.js maps a test to its module).
const LAB = (module, label, extra = {}) => ({ module, label, actions: [V, C, E, P, R], needs: ['material', 'product'],
  labels: { create: 'Enter test / submit for approval', edit: 'Correct a saved test, retest', approve: 'Approve this test', reject: 'Reject this test (reason required)' }, ...extra });

const GROUPS = [
  { key: 'masters', title: 'Masters', icon: 'database', modules: [
    { module: 'material', label: 'Material Master', actions: [V, C, E, D], also: 'Material Overview' },
    { module: 'recipe', label: 'Recipe Management', actions: [V, C, E, D], needs: ['material', 'product'] },
    { module: 'product', label: 'Product & MRP', actions: [V, C, E, D], needs: ['gram'] },
    { module: 'vendor', label: 'Vendor Master', actions: [V, C, E], needs: ['material'] },
    { module: 'machine', label: 'Machines', actions: [V, C, E, D] },
    { module: 'gram', label: 'Grams (pack sizes)', actions: [V, C, D] },
    { module: 'mesh', label: 'Mesh Size', actions: [V, C, D] },
        { module: 'terms', label: 'Terms & Conditions', actions: [V, C, E, D] },
    { module: 'lab_config', label: 'Lab Test Configuration', actions: [V, C, E], needs: ['material', 'product'] },
  ] },
  { key: 'purchase', title: 'Purchase', icon: 'cart', modules: [
    { module: 'indent', label: 'Indent', actions: [V, C, E, P], needs: ['material'], labels: { edit: 'Edit / cancel / close', approve: 'Approve / reject indent' } },
    { module: 'quotation', label: 'Quotation', actions: [V, C, E, P], needs: ['vendor', 'material'], labels: { edit: 'Edit / cancel', approve: 'Approve quotation (choose vendor)' } },
    { module: 'purchase_order', label: 'Purchase Order', actions: [V, C, E, P],needs: ['vendor', 'material', 'terms'], labels: { edit: 'Edit / cancel / close', approve: 'Approve / reject PO' } },
    { module: 'grn', label: 'Goods Receipt (GRN)', actions: [V, C, E], needs: ['material'], labels: { edit: 'Cancel GRN' } },
    { module: 'quality_check', label: 'Quality Check', actions: [V, C, P], labels: { create: 'Inspect and submit for approval', approve: 'Quality Check Approval (approve / reject)' } },
    { module: 'vendor_payment', label: 'Vendor Payment', actions: [V, C, E], needs: ['vendor'], labels: { edit: 'Cancel payment' } },
  ] },
  { key: 'production', title: 'Production', icon: 'factory', modules: [
    { module: 'prebatch', label: 'Pre Sensory Process (plans)', actions: [V, C, E], needs: ['material', 'product', 'recipe'], labels: { create: 'Create plan, take sample', edit: 'Change lots / cancel plan' } },
    { module: 'direct_packing', label: 'Direct Packing', actions: [V, C, E], needs: ['material', 'product'], labels: { create: 'Pack approved purchased material into Finished Goods', edit: 'Choose which materials can be packed directly' } },
    { module: 'batching', label: 'Batching', actions: [V, C, E, D, P], needs: ['material', 'product', 'recipe', 'gram'], also: 'Batch Tracking, Process Yield & Loss',
      labels: { delete: 'Delete batch (stock goes back)', approve: 'Hold / resume batch, approve weight photos, change roasting pairs' } },
    { module: 'filtering', label: 'Filtering', actions: [V, C] },
    { module: 'roasting', label: 'Roasting', actions: [V, C, E], needs: ['machine', 'filtering'] },
    { module: 'grinding', label: 'Grinding', actions: [V, C], needs: ['machine'] },
    { module: 'blending', label: 'Blending', actions: [V, C], needs: ['machine', 'recipe'] },
    { module: 'packing', label: 'Packing', actions: [V, C], needs: ['product', 'gram', 'machine'] },
    { module: 'job_work', label: 'Semiya & Asafoetida', actions: [V, C], needs: ['material', 'vendor', 'product'], labels: { create: 'Seal printing, send to vendor, receive goods' } },
    { module: 'lab_test', label: 'Lab Testing', actions: [V, C, E], needs: ['material', 'product'], also: 'Test history',
      labels: { create: 'Create test request / record results', edit: 'Retest / hold' } },
    { module: 'qc', label: 'QC Approval', actions: [V, P], needs: ['lab_test'], labels: { approve: 'Approve / reject tested quantity (QC)' } },
    { module: 'weighing_review', label: 'Weighing Review (all weighing photos)', actions: [V] },
  ] },
  { key: 'lab', title: 'Lab Tests & Approvals', icon: 'flask-outline', modules: [
    LAB('lab_raw', 'Raw Material Lab Test'),
    LAB('lab_pre_cooking', 'Pre-Sensory Cooking'),
    LAB('lab_pre_moisture', 'Pre-Sensory Moisture'),
    LAB('lab_post_batch_moisture', 'Post-Batch Moisture'),
    LAB('lab_post_sensory', 'Post-Sensory (Cooking after blending)'),
    LAB('lab_post_sensory_moisture', 'Post-Sensory Moisture (after blending)'),
    LAB('lab_after_blend', 'After-Blending Tests (Sieve, Bulk Density, Colour, Heat, Curcumin, Piperine)'),
  ] },
  { key: 'sales', title: 'Sales', icon: 'storefront-outline', modules: [
    { module: 'customer', label: 'Customers', actions: [V, C, E] },
    { module: 'sales_order', label: 'Sales Orders', actions: [V, C, E, P], labels: { edit: 'Edit / cancel / close', approve: 'Accept / reject order' } },
    { module: 'production_request', label: 'Product Preparation', actions: [V, C, E], labels: { edit: 'Edit / cancel, raise indent' } },
    { module: 'sales_invoice', label: 'Invoices', actions: [V, C, E], labels: { edit: 'Cancel invoice' } },
    { module: 'customer_receipt', label: 'Customer Receipts', actions: [V, C, E], labels: { edit: 'Cancel receipt' } },
    { module: 'sales_return', label: 'Sales Returns (credit notes)', actions: [V, C, E], needs: ['sales_invoice'], labels: { edit: 'Settle / cancel return' } },
    { module: 'sales_dispatch', label: 'Dispatch (delivery challan)', actions: [V, C, E], needs: ['sales_invoice'], labels: { edit: 'Mark delivered / cancel' } },
    { module: 'finished_goods', label: 'Finished Goods', actions: [V, C], labels: { create: 'Add opening stock' } },
  ] },
  { key: 'stall', title: 'Stall', icon: 'store-outline', modules: [
    { module: 'stall', label: 'Stalls', actions: [V, C, E, D], labels: { create: 'New stall', edit: 'Edit stall', delete: 'Cancel stall (stock goes back)' } },
    { module: 'stall_issue', label: 'Stall: issue stock', actions: [V, C], needs: ['stall'] },
    { module: 'stall_sales', label: 'Stall: sales and payments', actions: [V, C], needs: ['stall'] },
    { module: 'stall_return', label: 'Stall: return', actions: [V, C], needs: ['stall'] },
    { module: 'stall_close', label: 'Stall: close', actions: [V, C], needs: ['stall'] },
    { module: 'stall_report', label: 'Stall: reports', actions: [V], needs: ['stall'] },
  ] },
  { key: 'payments', title: 'Payment Approvals', icon: 'cash-check', modules: [
    ...[1, 2, 3].map((n) => ({ module: `vendor_pay_a${n}`, label: `Vendor payment - Approval ${n}`, actions: [V, P], needs: ['vendor_payment'], labels: { approve: `Give / reject approval ${n}` } })),
    ...[1, 2, 3].map((n) => ({ module: `stall_pay_a${n}`, label: `Stall payment - Approval ${n}`, actions: [V, P], needs: ['stall'], labels: { approve: `Give / reject approval ${n}` } })),
  ] },
  { key: 'reports', title: 'Stock & Reports', icon: 'chart-box', modules: [
    { module: 'stock', label: 'Material Stock', actions: [V, C, E], needs: ['material'], labels: { create: 'Receipt / issue', edit: 'Stock correction' } },
    { module: 'profit_report', label: 'Business Report (Profit / Loss)', actions: [V] },
    { module: 'wastage', label: 'Wastage & Fill Report', actions: [V] },
  ] },
];

const MODULES = GROUPS.flatMap((g) => g.modules.map((m) => ({ ...m, group: g.key, needs: m.needs || [], labels: m.labels || {} })));
const BY_MODULE = Object.fromEntries(MODULES.map((m) => [m.module, m]));
const APPROVALS = MODULES.filter((m) => m.actions.includes(P)).map((m) => ({ module: m.module, label: m.label, text: m.labels.approve || 'Approve' }));
const LAB_MODULES = MODULES.filter((m) => m.group === 'lab').map((m) => m.module);

// {module: {view, create, ...}} from anything the UI sends. Unknown modules / actions are dropped,
// any right gives VIEW, and VIEW of the modules it needs is added.
function clean(input) {
  const out = {};
  const src = input && typeof input === 'object' ? input : {};
  for (const m of MODULES) {
    const p = src[m.module];
    if (!p || typeof p !== 'object') continue;
    const row = {};
    for (const a of m.actions) row[a] = !!(p[a] === true || p[a] === 1 || p[a] === '1' || p[a] === 'true');
    if (m.actions.some((a) => row[a])) { row.view = true; out[m.module] = row; }
  }
  for (const mod of Object.keys(out)) {
    for (const need of BY_MODULE[mod].needs) {
      if (!out[need]) out[need] = { view: true };
      else out[need].view = true;
    }
  }
  return out;
}

module.exports = { ACTIONS, ACTION_LABEL, GROUPS, MODULES, BY_MODULE, APPROVALS, LAB_MODULES, clean };
