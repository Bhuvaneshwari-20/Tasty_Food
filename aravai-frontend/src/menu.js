import { ICON } from './icons';

// Every module the app knows. `screen` = where it opens (no screen = coming soon). Icons come from icons.js.
const M = (module, label, screen) => ({ module, label, screen, icon: ICON[module] });
export const MENU = [
  M('material', 'Material Master', 'MaterialList'),
  M('vendor', 'Vendor Master', 'VendorList'),
  // Purchase: Indent -> Quotation (optional) -> Purchase Order -> GRN -> Vendor Payment
  M('indent', 'Indent', 'IndentList'),
  M('quotation', 'Quotation', 'QuotationList'),
  M('purchase_order', 'Purchase Order', 'PurchaseOrderList'),
  M('grn', 'Goods Receipt (GRN)', 'GrnList'),
  M('quality_check', 'Quality Check', 'QualityCheck'),
  M('raw_lab_test', 'Raw Material Lab Test', 'RawLabTestList'),
  M('vendor_payment', 'Vendor Payment', 'PaymentList'),
  M('purchase_report', 'Purchase Reports', 'PurchaseReport'),   // follows the GRN right (AuthContext FOLLOWS)
  M('stock', 'Material Stock', 'StockList'),
  M('product', 'Product & MRP', 'ProductList'),
  M('mesh', 'Mesh Size', 'MeshList'),
  M('terms', 'Terms & Conditions', 'TermsList'),

  M('recipe', 'Recipe Management', 'RecipeList'),
  M('filtering', 'Filtering', 'FilteringList'),
  M('prebatch', 'Pre Sensory Process', 'PreBatchList'),          // before Batching (screens/production/PreBatchScreen.js)
  M('lab_approvals', 'Lab Approvals', 'LabApprovals'),            // approval queue of every lab test (screens/lab/LabApprovalsScreen.js)
  M('moisture_test', 'Moisture Test', 'MoistureTestList'), 
  M('batching', 'Batching', 'BatchList'),
  M('roasting', 'Roasting', 'RoastingList'),
  M('grinding', 'Grinding', 'GrindingList'),
  M('blending', 'Blending', 'BlendingList'),
  M('machine', 'Machines', 'MachineList'),
  M('packing', 'Packing', 'PackingList'),
  M('direct_packing', 'Direct Packing', 'DirectPacking'),      // purchased, lab-approved material packed straight into Finished Goods (screens/production/DirectPackingScreen.js)
  M('bundling', 'Bundling', 'BundlingList'),
  M('job_work', 'Semiya Process', 'JobWorkHub'),
  M('asafoetida_process', 'Asafoetida Process', 'AsafoetidaProcess'),   // follows the job_work right

  M('factory_dashboard', 'Factory Dashboard', 'FactoryDashboard'),   // follows the Business Report right
  M('finished_goods', 'Finished Goods', 'FinishedGoods'),
  M('lab_config', 'Lab Test Configuration', 'LabConfigList'),
  M('post_grinding_lab_test', 'Post Sensory Process', 'PostGrindingLabTestList'),   // samples + tests after Blending, before Lab Testing & QC / Packing (follows the lab_test right)
  M('lab_test', 'Lab Testing & QC', 'LabTestList'),

  M('tracking', 'Batch Tracking', 'TrackingList'),
  M('process_loss', 'Process Yield & Loss', 'ProcessLossList'),
  // Sales: Customer -> Sales Order -> (stock?) Invoice | (short) Product Preparation -> Purchase Indent -> Receipt
  M('sales_dashboard', 'Sales Dashboard', 'SalesDashboard'),          // follows the Invoices view right
  M('customer', 'Customers', 'CustomerList'),
  M('sales_order', 'Sales Orders', 'SalesOrderList'),
  M('production_request', 'Product Preparation', 'ProductionRequestList'),
  M('sales_invoice', 'Invoices', 'InvoiceList'),
  M('sales_dispatch', 'Dispatch', 'DispatchList'),
  M('order_dispatch', 'Sales Reports', 'OrderDispatchReport'),   // tabs: Orders & Dispatch | Customer sales (+ B2B / B2C / free pcs)
  M('order_tracking', 'Order Tracking', 'OrderTrackingList'),         // follows the Sales Orders right (AuthContext FOLLOWS)

  M('sales_return', 'Sales Return', 'ReturnList'),                   // customer returns against an invoice (GST credit note)
  // Stall: company takes finished goods for a stall -> record sales + payments -> unsold packets come back to Finished Goods (Stall Return)
  M('stall_dashboard', 'Stall Dashboard', 'StallDashboard'),          // follows the Stalls right
  { ...M('stall', 'Stalls', 'StallList'), params: { tab: 'stalls' } },
  { ...M('stall_payments', 'Stall Payments', 'StallList'), params: { tab: 'payments' }, sub: true },   // second page of the StallList screen (no route of its own)
  M('stall_returns', 'Stall Return', 'StallReturnList'),      // packets brought back from stalls (follows the Stalls right)
  M('stall_reports', 'Stall Reports', 'StallReports'),               // follows the Stalls right

  M('customer_receipt', 'Customer Receipts', 'ReceiptList'),
  M('stock_flow', 'Stock Flow', 'StockFlowReport'),                   // follows the Business Report right
  M('profit_report', 'Business Report', 'BusinessReport'),
    // follows the Business Report right
  
  M('users', 'Users & Access', 'AccountList'),
];

// Not listed in the sidebar / mobile menu. The screen, route and permissions still work (final approval is now inside Post Sensory Process).
// kept as screens / rights (links, notifications, User & Access) but not shown in the sidebar:
//   lab_approvals = approvals are done inside each lab test screen;  lab_config = tests are chosen in Material Master / Recipe
export const HIDDEN_FROM_MENU = ['lab_test', 'lab_approvals', 'lab_config', 'direct_packing'];   // direct_packing opens from the Packing screen

// Order = the business flow: set up -> buy -> make -> sell -> watch -> manage people

// Order = the business flow: set up -> buy -> make -> sell -> watch -> manage people
export const GROUPS = [
  {
    title: 'Masters',
    icon: 'database-outline',
    color: '#A8670A',
    modules: [
      'material',
      'recipe',
      'product',
      'vendor',
      'machine',
      'lab_config',
      'terms'
    ]
  },
  {
    title: 'Purchase',
    icon: 'cart-outline',
    color: '#2459C9',
modules: ['indent', 'quotation', 'purchase_order', 'grn', 'quality_check', 'raw_lab_test', 'vendor_payment', 'purchase_report']
  },
  {
    title: 'Production',
    icon: 'factory',
    color: '#B8261A',
    modules: [
      'prebatch',
      'lab_approvals',
      'qc',
      'batching',
      'moisture_test',
      'filtering',
      'roasting',
      'grinding',
      'blending',
      'post_grinding_lab_test',
      'lab_test',
      'packing',
      'direct_packing',
      'bundling',
      'finished_goods'
    ]
  },
  {
    title: 'Semiya & Asafoetida',
    icon: 'package-variant-closed',
    color: '#0E7490',
    modules: [
      'job_work',
      'asafoetida_process'
    ]
  },
  {
    title: 'Sales',
    icon: 'storefront-outline',
    color: '#0F7B63',
    modules: [
      'sales_dashboard',
      'customer',
      'sales_order',
      'production_request',
      'sales_invoice',
      'sales_dispatch',
      // 'sales_return',
      'order_tracking',
      'order_dispatch',
      'customer_receipt'

    ]
  },
  {
    title: 'Stall',
    icon: 'store-outline',
    color: '#C2410C',
    modules: [
      'stall_dashboard',
      'stall',
      'stall_payments',
      'stall_returns',
      'stall_reports'
    ]
  },
  {
    title: 'Stock & Reports',
    icon: 'chart-box-outline',
    color: '#6D4FA3',
    modules: [
      'factory_dashboard',
      'stock',
      'tracking',
      'process_loss',
      'profit_report',
      'stock_flow',
      'wastage',
      'reports'
    ]
  },
  {
    title: 'Admin',
    icon: 'shield-account-outline',
    color: '#4A433D',
    modules: ['users']
  }
];


// screen name -> { item, group }  (detail / edit screens map to their list's module: IndentDetail -> Indent)
// longest matching prefix wins (ProductionRequestDetail is Product Preparation, not Product & MRP)
// tab = route.params.tab: two menu entries can share one screen (Stalls / Stall Payments)
export const whereIs = (screen = '', tab) => {
  let item = null;
  let best = 0;
  MENU.forEach((m) => {
    if (!m.screen || m.sub) return;
    const base = m.screen.replace('List', '');
    if ((screen === m.screen || screen.startsWith(base)) && base.length > best) { item = m; best = base.length; }
  });
  item = MENU.find((m) => m.sub && m.screen === screen && m.params.tab === tab) || item;
  const group = item && GROUPS.find((g) => g.modules.includes(item.module));
  return { item, group };
};

// ---- Role-based visibility (three levels) ----
// Super Admin -> every group (its own job is the Admin group: creating Admin accounts).
// Admin -> Masters + Purchase + Sales + Stall + Stock & Reports + the Admin group (Users & Access: staff, roles, rights, approvals).
// Everyone else (User level) -> Production + Purchase + Sales.
// Staff roles count as "User level"; their per-module permissions still decide which modules they actually see.
// People with their own access (Admin > Users & Access) are not limited by groups (see AuthContext.can).
export const ROLE_GROUPS = {
  'Super Admin': null,                              // null = all groups
  Admin: null,
};
export const USER_GROUPS = ['Production', 'Purchase', 'Sales', 'Stall'];

export const groupsForRole = (role) => {
  const allowed = role in ROLE_GROUPS ? ROLE_GROUPS[role] : USER_GROUPS;
  return allowed === null ? GROUPS : GROUPS.filter((g) => allowed.includes(g.title));
};

// Is this module inside a group the role may see?
export const roleCanSee = (role, module) => groupsForRole(role).some((g) => g.modules.includes(module));