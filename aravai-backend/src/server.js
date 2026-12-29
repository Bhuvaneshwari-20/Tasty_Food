const app = require('./app');
const { pool } = require('./config/db');
const port = process.env.PORT || 4000;

// Start-up database checks: each one only ADDS what is missing, so they are safe to run on every start.
// A failure in one of these is logged, and the server still starts (that module may then not work until it is fixed).
async function ensure(label, file) {
  try { await require(file)(pool); }
   catch (e) { console.error(`WARNING: ${label} could not be set up: ${e.message}`, { code: e.code, errno: e.errno, sqlMessage: e.sqlMessage, at: String(e.stack || '').split('\n').slice(1, 3).join(' | ').trim() }); }

}

(async () => {
  await pool.query('SELECT 1'); // fail fast if DB is unreachable
  await require('./utils/ensureBatchMachineLock')(pool); // adds batch_master.weighing_machine_id / machine_locked_at if missing
  await require('./utils/ensureProcessWorkflow')(pool); // adds batch_master.process_mode + process_sessions (material cards) if missing
  await require('./utils/ensureRecipeProcessType')(pool); // adds recipe_details / batching_details.process_type + process_sessions.group_id (combined roasting) if missing
  await require('./utils/ensureBatchRoastingMode')(pool); // adds batch_master.roasting_mode (DIRECT / AFTER_FILTERING / PARALLEL) if missing
  await ensure('product packing rates', './utils/ensurePackingRates'); // creates product_packing_rates only when it is missing (Sales / Stall / Packing all join it)

  await ensure('material units table', './utils/ensureMaterialUnits'); // creates material_units (the Unit dropdown list)
  await ensure('notification tables', './utils/ensureNotifications'); // creates notifications / phone alert tables
  await ensure('batch weight photo table', './utils/ensureBatchWeightImages'); // creates batch_weight_images (weighing machine photos)
  await ensure('recipe versions', './utils/ensureRecipeVersions');
  await ensure('roasting time', './utils/ensureRoastTime');
  await ensure('roasting pairs', './utils/ensureRoastPartner');
  await ensure('roasting groups', './utils/ensureRoastGroups');
  await ensure('packing codes', './utils/ensurePackingCodes');

  await ensure('bundling', './utils/ensureBundling');
    await ensure('packing items', './utils/ensurePackingItems');

      await ensure('packing & job work', './utils/ensureJobWork'); // jw_seal / jw_issue / jw_receipt
  await ensure('job work links', './utils/ensureJobWorkLinks'); // product_master.product_type + packing_items.product_id / packing_rate_id (runs after packing items)
  await ensure('semiya & asafoetida', './utils/ensureJobWorkProcess'); // jw_issue.process / client_ref + jw_cover_inward + jw_asa_receipt + jw_asa_label (after job work)

  await ensure('Purchase module', './utils/ensurePurchase'); // Indent -> Quotation -> PO -> GRN -> Vendor payment
   await ensure('remaining (loose) masala', './utils/ensureLooseMasala'); // loose_masala + loose_masala_sales (Packing queue, Finished Goods, Sales dashboard / report read them)

  await ensure('Sales module', './utils/ensureSales'); // must run after Purchase (production requests raise indents)
    await ensure('Stall management', './utils/ensureStalls'); // stalls / stall_* tables + finished_goods_transactions.stall_id (after Sales: reads finished goods + number series)

  await ensure('payment approvals', './utils/ensurePaymentApprovals'); // vendor + stall payments: approval 1, 2, 3 (after Purchase and Stalls)
  await ensure('Lab testing', './utils/ensureLabTesting'); // lab_test_* tables + batch_master.fp_qc_status
  await ensure('lab Excel uploads', './utils/ensureLabProcessExcel'); // upload history of the Pre Sensory / Post Sensory / Moisture Excel files
  await ensure('user access tables', './utils/ensureAccess'); // users.custom_access + user_permissions
  await ensure('direct packing', './utils/ensureDirectPacking'); // direct_pack_materials, direct_packings, DPK- numbers (after stock / packing tables)
  await ensure('lab approval workflow', './utils/ensureLabApproval'); // per-test lab rights + can_reject, Submit for Approval, approval history (after access + lab tables)
  await ensure('pack cover ledger', './utils/ensureCoverLedger'); // cover_pcs_ledger + grn_details.cover_pcs + packing_details.cover_* (GRN / Packing of covers)
  await ensure('recipe lab tests', './utils/ensureRecipeLabTests'); // lab_test_requirements stage RECIPE + batch_master.lab_snapshot + Sieve reference code (after Lab testing)
  await ensure('GRN physical QC', './utils/ensureGrnQc'); // physical QC columns, lab_tests.grn_detail_id, approval history
  await ensure('data clean-up', './utils/ensureDataFixes'); // one-time fixes of rows written by older code (duplicate quotation lines)
require('./migrations/bundlingMigration')(require('./config/db').pool)
  .then(() => console.log('Bundling migration OK'))
  .catch((e) => console.error('Bundling migration failed:', e.message));

  try { console.log(`Machine QR links will open: ${require('./utils/qrToken').qrUrl('<token>')}`); } // catches a missing / localhost APP_URL at start-up
  catch (e) { console.warn(`WARNING: ${e.message}`); }
  app.listen(port, () => {
    console.log(`Aravai API running on :${port}`);
    try { require('./jobs/processAlerts').start(); } // Filtering / Roasting / Grinding "5 minutes to go" alerts (server side)
    catch (e) { console.error(`WARNING: process alert job not started: ${e.message}`); }
    try { require('./services/blendingAlertJob').startBlendingAlerts(); } // Blending alerts
    catch (e) { console.error(`WARNING: blending alert job not started: ${e.message}`); }
    try { require('./services/notificationService').startPhoneLink(); } // lets users connect their phone (Telegram) - only when TELEGRAM_BOT_TOKEN is set
    catch (e) { console.error(`WARNING: phone alerts not started: ${e.message}`); }
  });
})().catch((e) => { console.error('Startup failed:', e.message); process.exit(1); });