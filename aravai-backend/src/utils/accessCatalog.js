// Every screen / process a Super Admin can give to a person, grouped the way the menu is.
//   actions : the rights that mean something for that module (only these are shown as switches)
//   needs   : other modules whose screens it reads from (dropdowns, lists). Giving the module also gives VIEW of these.
//   labels  : what a right means for that module, in plain words
//   also    : read-only screens that come with VIEW of the module
// Super Admin always has everything. "users" (account management) is Super Admin only and is not listed.
const V = 'view', C = 'create', E = 'edit', D = 'delete', P = 'approve';
const ACTIONS = [V, C, E, D, P];
const ACTION_LABEL = { view: 'View', create: 'Add', edit: 'Edit', delete: 'Delete', approve: 'Approve' };

const GROUPS = [
  { key: 'masters', title: 'Masters', icon: 'database', modules: [
    { module: 'material', label: 'Material Master', actions: [V, C, E, D], also: 'Material Overview' },
    { module: 'recipe', label: 'Recipe Management', actions: [V, C, E, D], needs: ['material', 'product'] },
    { module: 'product', label: 'Product & MRP', actions: [V, C, E, D], needs: ['gram'] },
    { module: 'vendor', label: 'Vendor Master', actions: [V, C, E], needs: ['material'] },
    { module: 'machine', label: 'Machines', actions: [V, C, E, D] },
    { module: 'gram', label: 'Grams (pack sizes)', actions: [V, C, D] },
    { module: 'mesh', label: 'Mesh Size', actions: [V, C, D] },
    { module: 'lab_config', label: 'Lab Test Configuration', actions: [V, C, E], needs: ['material', 'product'] },
  ] },
  { key: 'purchase', title: 'Purchase', icon: 'cart', modules: [
    { module: 'indent', label: 'Indent', actions: [V, C, E, P], needs: ['material'], labels: { edit: 'Edit / cancel / close', approve: 'Approve / reject indent' } },
    { module: 'quotation', label: 'Quotation', actions: [V, C, E, P], needs: ['vendor', 'material'], labels: { edit: 'Edit / cancel', approve: 'Approve quotation (choose vendor)' } },
    { module: 'purchase_order', label: 'Purchase Order', actions: [V, C, E, P], needs: ['vendor', 'material'], labels: { edit: 'Edit / cancel / close', approve: 'Approve / reject PO' } },
    { module: 'grn', label: 'Goods Receipt (GRN)', actions: [V, C, E], needs: ['material'], labels: { edit: 'Cancel GRN' } },
    { module: 'vendor_payment', label: 'Vendor Payment', actions: [V, C, E], needs: ['vendor'], labels: { edit: 'Cancel payment' } },
  ] },
  { key: 'production', title: 'Production', icon: 'factory', modules: [
    { module: 'batching', label: 'Batching', actions: [V, C, E, D, P], needs: ['material', 'product', 'recipe', 'gram'], also: 'Batch Tracking, Process Yield & Loss',
      labels: { delete: 'Delete batch (stock goes back)', approve: 'Hold / resume batch, approve weight photos, change roasting pairs' } },
    { module: 'filtering', label: 'Filtering', actions: [V, C] },
    { module: 'roasting', label: 'Roasting', actions: [V, C, E], needs: ['machine', 'filtering'] },
    { module: 'grinding', label: 'Grinding', actions: [V, C], needs: ['machine'] },
    { module: 'blending', label: 'Blending', actions: [V, C], needs: ['machine', 'recipe'] },
    { module: 'packing', label: 'Packing', actions: [V, C], needs: ['product', 'gram', 'machine'] },

        { module: 'job_work', label: 'Packing & Job Work', actions: [V, C], needs: ['material', 'vendor', 'product'], labels: { create: 'Seal printing, send to vendor, receive goods' } },

     { module: 'prebatch', label: 'Pre-Batching Lab Test', actions: [V, C, E], needs: ['material', 'recipe', 'lab_test'],
      labels: { create: 'Create pre-batch plan', edit: 'Change stock lot / cancel plan' } },
    { module: 'lab_test', label: 'Lab Testing', actions: [V, C, E], needs: ['material', 'product'], also: 'Test history',
      labels: { create: 'Create test request / record results', edit: 'Retest / hold' } },
    { module: 'qc', label: 'QC Approval', actions: [V, P], needs: ['lab_test'], labels: { approve: 'Approve / reject tested quantity (QC)' } },
    { module: 'weighing_review', label: 'Weighing Review (all weighing photos)', actions: [V] },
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
    { module: 'stall', label: 'Stalls', actions: [V, C, E, D], labels: { create: 'Create stall', edit: 'Edit stall details', delete: 'Cancel stall (stock goes back)' } },
    { module: 'stall_issue', label: 'Stall: Issue Stock', actions: [V, C], needs: ['stall', 'finished_goods'], labels: { create: 'Issue finished goods to a stall' } },
    { module: 'stall_sales', label: 'Stall: Sales', actions: [V, C], needs: ['stall'], labels: { create: 'Record stall sales' } },
    { module: 'stall_return', label: 'Stall: Return', actions: [V, C], needs: ['stall'], labels: { create: 'Return unsold packets to stock' } },
    { module: 'stall_close', label: 'Stall: Close', actions: [V, C], needs: ['stall'], labels: { create: 'Close a stall' } },
    { module: 'stall_report', label: 'Stall Report', actions: [V], needs: ['stall'] },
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

module.exports = { ACTIONS, ACTION_LABEL, GROUPS, MODULES, BY_MODULE, APPROVALS, clean };
