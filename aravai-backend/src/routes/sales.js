// /api/v1/sales  -  Customer -> Sales Order -> (stock?) Invoice | (short) Production Request -> (ingredients short) Indent
//                    -> Customer Receipt, Finished Goods, Business Report
// Permission modules: customer, sales_order ('approve' = accept / reject, credit limit override), production_request, sales_invoice, customer_receipt,
//                     finished_goods, profit_report, sales_return (credit notes), sales_dispatch (delivery challans)
const router = require('express').Router();
const c = require('../controllers/salesController');
const { authenticate, authorize, authorizeAny } = require('../middleware/auth');
const finishedGoods = require('../services/finishedGoodsService');
const multer = require('multer');
const { authenticateImage } = require('../middleware/weighingAuth');
const AppError = require('../utils/AppError');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
const takeImage = (req, res, next) => upload.single('image')(req, res, (err) => {
  if (!err) return next();
  next(err.code === 'LIMIT_FILE_SIZE' ? new AppError('The photo is too large (max 10 MB)') : new AppError('Could not read the uploaded photo'));
});

const ANY = ['customer', 'sales_order', 'production_request', 'sales_invoice', 'customer_receipt', 'sales_return', 'sales_dispatch'];

// before router.use(authenticate): <Image> cannot send headers, so this one GET also accepts ?token=
router.get('/dispatches/:id/photo/:kind/file', authenticateImage, authorize('sales_dispatch', 'view'), c.dispatch.photoFile);

router.use(authenticate);
router.get('/lookups', authorizeAny(ANY, 'view'), c.lookups);
router.get('/summary', authorizeAny(ANY, 'view'), c.summary);
router.get('/dashboard', authorizeAny(['sales_invoice', 'sales_order', 'profit_report'], 'view'), c.dashboard);
router.get('/report', authorize('profit_report', 'view'), c.report);
router.get('/report/stock-flow', authorize('profit_report', 'view'), c.stockFlow);
router.get('/report/order-dispatch', authorizeAny(['sales_order', 'sales_dispatch', 'profit_report'], 'view'), c.orderDispatch);
router.get('/report/customer-sales', authorizeAny(['sales_order', 'sales_invoice', 'profit_report'], 'view'), c.customerSales);
// free pcs rules: seen by everyone who may see orders, changed by the people who may accept orders
router.get('/free-rules', authorize('sales_order', 'view'), c.freeRules.list);
router.put('/free-rules', authorize('sales_order', 'approve'), c.freeRules.save);
// what the accepted orders still need of a product (shown in Batching)
router.get('/batch-need', authorizeAny(['batching', 'production_request', 'sales_order'], 'view'), c.batchNeed);

// Customer
router.get('/customers', authorizeAny(['customer', 'customer_receipt'], 'view'), c.customer.list);
router.post('/customers', authorize('customer', 'create'), c.customer.create);
router.get('/customers/:id', authorize('customer', 'view'), c.customer.get);
router.get('/customers/:id/dues', authorizeAny(['customer', 'customer_receipt'], 'view'), c.customer.dues);
router.put('/customers/:id', authorize('customer', 'edit'), c.customer.update);

// Sales order
router.get('/orders', authorize('sales_order', 'view'), c.order.list);
router.post('/orders', authorize('sales_order', 'create'), c.order.create);
router.get('/orders/:id', authorize('sales_order', 'view'), c.order.get);
router.put('/orders/:id', authorize('sales_order', 'edit'), c.order.update);
router.patch('/orders/:id/decision', authorize('sales_order', 'approve'), c.order.decide);
router.patch('/orders/:id/cancel', authorize('sales_order', 'edit'), c.order.cancel);
router.patch('/orders/:id/close', authorize('sales_order', 'edit'), c.order.close);

// Order tracking (read-only: follows the Sales Order view right)
router.get('/order-tracking', authorize('sales_order', 'view'), c.orderTracking.list);
router.get('/order-tracking/:id', authorize('sales_order', 'view'), c.orderTracking.get);

// Production request (product preparation)
router.get('/production', authorize('production_request', 'view'), c.production.list);
router.get('/production/open', authorizeAny(['production_request', 'batching'], 'view'), c.production.openForProduct);
router.post('/production', authorize('production_request', 'create'), c.production.create);
router.get('/production/:id', authorize('production_request', 'view'), c.production.get);
router.put('/production/:id', authorize('production_request', 'edit'), c.production.update);
router.patch('/production/:id/cancel', authorize('production_request', 'edit'), c.production.cancel);
router.post('/production/:id/indent', authorize('production_request', 'create'), c.production.raiseIndent);
router.get('/production/:id/readiness', authorizeAny(['production_request', 'batching'], 'view'), c.production.readiness);

// Invoice
router.get('/invoices', authorize('sales_invoice', 'view'), c.invoice.list);
router.get('/invoices/next-no', authorize('sales_invoice', 'create'), c.invoice.nextNo);
router.post('/invoices', authorize('sales_invoice', 'create'), c.invoice.create);
router.get('/invoices/:id', authorize('sales_invoice', 'view'), c.invoice.get);
router.patch('/invoices/:id/cancel', authorize('sales_invoice', 'edit'), c.invoice.cancel);

// Customer receipt
router.get('/receipts', authorize('customer_receipt', 'view'), c.receipt.list);
router.post('/receipts', authorize('customer_receipt', 'create'), c.receipt.create);
router.get('/receipts/:id', authorize('customer_receipt', 'view'), c.receipt.get);
router.patch('/receipts/:id/cancel', authorize('customer_receipt', 'edit'), c.receipt.cancel);

// Finished goods
router.get('/finished-goods', authorizeAny(['finished_goods', 'sales_order', 'production_request'], 'view'), c.fg.list);
router.get('/finished-goods/:rateId/ledger', authorizeAny(['finished_goods', 'sales_order'], 'view'), c.fg.ledger);
router.post('/finished-goods/opening', authorize('finished_goods', 'create'), c.fg.opening);
router.delete('/finished-goods/opening/:id', authorize('finished_goods', 'create'), async (req, res, next) => {
  try { res.json({ success: true, data: await finishedGoods.deleteOpening(req.params.id, req.user.id, req.ip) }); }
  catch (e) { next(e); }
});
// packing -> finished goods: posts any packing entry that is not in stock yet (called every time the Finished Goods screen opens)
router.post('/finished-goods/sync-packing', authorizeAny(['finished_goods', 'sales_order', 'production_request'], 'view'), async (req, res, next) => {
  try { res.json({ success: true, data: await finishedGoods.syncPacking(req.user.id) }); }
  catch (e) { next(e); }
});

// Remaining masala (kg): opening stock, give to canteen, mark paid, stock card
router.post('/finished-goods/loose/opening', authorize('finished_goods', 'create'), async (req, res, next) => {
  try {
    const data = await finishedGoods.addLooseOpening(req.body, req.user.id, req.ip);
    res.status(201).json({ success: true, data });
  } catch (e) { next(e); }
});

router.post('/finished-goods/loose/:id/sell', authorize('finished_goods', 'create'), async (req, res, next) => {
  try {
    const data = await finishedGoods.sellLoose(req.params.id, req.body, req.user.id, req.ip);
    res.status(201).json({ success: true, data });
  } catch (e) { next(e); }
});

router.post('/finished-goods/loose-sales/:id/paid', authorize('finished_goods', 'create'), async (req, res, next) => {
  try {
    const data = await finishedGoods.markLoosePaid(req.params.id, req.user.id, req.ip);
    res.json({ success: true, data });
  } catch (e) { next(e); }
});

router.get('/finished-goods/loose/:id/ledger', authorizeAny(['finished_goods', 'sales_order'], 'view'), async (req, res, next) => {
  try { res.json({ success: true, data: await finishedGoods.looseLedger(req.params.id) }); }
  catch (e) { next(e); }
});

// Sales return (GST credit note)
router.get('/returns/invoices', authorize('sales_return', 'view'), c.returns.invoices);
router.get('/returns', authorize('sales_return', 'view'), c.returns.list);
router.post('/returns', authorize('sales_return', 'create'), c.returns.create);
router.get('/returns/:id', authorize('sales_return', 'view'), c.returns.get);
router.patch('/returns/:id/settle', authorize('sales_return', 'edit'), c.returns.settle);
router.patch('/returns/:id/cancel', authorize('sales_return', 'edit'), c.returns.cancel);

// Dispatch / delivery challan
router.get('/dispatches/pending-invoices', authorize('sales_dispatch', 'view'), c.dispatch.pending);
router.get('/dispatches', authorize('sales_dispatch', 'view'), c.dispatch.list);
router.post('/dispatches', authorize('sales_dispatch', 'create'), c.dispatch.create);
router.get('/dispatches/:id', authorize('sales_dispatch', 'view'), c.dispatch.get);
router.patch('/dispatches/:id/status', authorize('sales_dispatch', 'edit'), c.dispatch.status);
router.patch('/dispatches/:id/receive', authorize('sales_dispatch', 'edit'), c.dispatch.receive);       // received product: date + time (photo kind = receive)
router.patch('/dispatches/:id/eway', authorize('sales_dispatch', 'edit'), c.dispatch.eway);                  // e-Way Bill number, date, valid until
router.post('/dispatches/:id/photo/:kind', authorize('sales_dispatch', 'edit'), takeImage, c.dispatch.photo);   // kind = eway | pod (signed copy)

module.exports = router;
