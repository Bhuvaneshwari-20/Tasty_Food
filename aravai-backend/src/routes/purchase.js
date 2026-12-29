// /api/v1/purchase  -  Indent -> Quotation (optional) -> Purchase Order -> GRN -> Vendor Payment
// Permission modules: indent, quotation, purchase_order, grn, vendor_payment ('approve' = approve / reject).
// Fixed paths (/orders/tracker, /grns/report) are declared BEFORE the /:id routes of the same resource.
const router = require('express').Router();
const c = require('../controllers/purchaseController');
const { authenticate, authorize, authorizeAny } = require('../middleware/auth');

const ANY = ['indent', 'quotation', 'purchase_order', 'grn', 'vendor_payment'];

router.use(authenticate);
router.get('/lookups', authorizeAny(ANY, 'view'), c.lookups);
router.get('/summary', authorizeAny(ANY, 'view'), c.summary);
router.get('/next-no/:series', authorizeAny(ANY, 'view'), c.nextNo); // read-only preview ("approx.")

// Indent
router.get('/indents', authorize('indent', 'view'), c.indent.list);
router.post('/indents', authorize('indent', 'create'), c.indent.create);
router.get('/indents/:id', authorize('indent', 'view'), c.indent.get);
router.get('/indents/:id/comparison', authorizeAny(['indent', 'quotation'], 'view'), c.indent.comparison);
router.post('/indents/:id/award', authorize('quotation', 'approve'), c.indent.award);
router.put('/indents/:id', authorize('indent', 'edit'), c.indent.update);
router.patch('/indents/:id/decision', authorize('indent', 'approve'), c.indent.decide);
router.patch('/indents/:id/reedit-request', authorize('indent', 'edit'), c.indent.reEditRequest);
router.patch('/indents/:id/reedit-decision', authorize('indent', 'approve'), c.indent.reEditDecision);
router.patch('/indents/:id/cancel', authorize('indent', 'edit'), c.indent.cancel);
router.patch('/indents/:id/close', authorize('indent', 'edit'), c.indent.close);

// Quotation
router.get('/quotations', authorize('quotation', 'view'), c.quotation.list);
router.post('/quotations', authorize('quotation', 'create'), c.quotation.create);
router.get('/quotations/:id', authorize('quotation', 'view'), c.quotation.get);
router.put('/quotations/:id', authorize('quotation', 'edit'), c.quotation.update);
router.patch('/quotations/:id/decision', authorize('quotation', 'approve'), c.quotation.decide);
router.post('/quotations/:id/email', authorize('quotation', 'approve'), c.quotation.email);
router.patch('/quotations/:id/cancel', authorize('quotation', 'edit'), c.quotation.cancel);

// Purchase order
router.get('/orders', authorize('purchase_order', 'view'), c.po.list);
router.get('/orders/tracker', authorizeAny(['purchase_order', 'grn'], 'view'), c.po.tracker);
router.post('/orders', authorize('purchase_order', 'create'), c.po.create);
router.get('/orders/:id', authorize('purchase_order', 'view'), c.po.get);
router.put('/orders/:id', authorize('purchase_order', 'edit'), c.po.update);
router.patch('/orders/:id/decision', authorize('purchase_order', 'approve'), c.po.decide);
router.post('/orders/:id/email', authorize('purchase_order', 'edit'), c.po.email);
router.patch('/orders/:id/cancel', authorize('purchase_order', 'edit'), c.po.cancel);
router.patch('/orders/:id/close', authorize('purchase_order', 'edit'), c.po.close);
router.use('/purchase-docs', require('./purchaseDocs'));


// GRN
router.get('/grns', authorize('grn', 'view'), c.grn.list);
router.get('/grns/report', authorize('grn', 'view'), c.grn.report);
router.post('/grns', authorize('grn', 'create'), c.grn.create);
router.get('/grns/:id', authorize('grn', 'view'), c.grn.get);
router.patch('/grns/:id/cancel', authorize('grn', 'edit'), c.grn.cancel);

// Physical QC (Procurement) and Production Head approval
const qcSvc = require('../services/grnQcService');
const qcSend = (fn) => (req, res, next) =>
  fn(req).then((data) => res.json({ success: true, data })).catch(next);
router.get('/physical-qc', authorize('quality_check', 'view'), qcSend((req) => qcSvc.list(req.query)));
router.post('/physical-qc/:id', authorize('quality_check', 'create'), qcSend((req) => qcSvc.physical(req.params.id, req.body, req.user.id, req.ip)));
router.post('/physical-qc/:id/decision', authorize('quality_check', 'approve'), qcSend((req) => qcSvc.decide(req.params.id, req.body, req.user.id, req.ip)));

router.post('/physical-qc/:id/reject-stock', authorize('quality_check', 'approve'), qcSend((req) => qcSvc.rejectHeld(req.params.id, req.body, req.user.id, req.ip)));

// Vendor payment
router.get('/payments', authorize('vendor_payment', 'view'), c.payment.list);
router.get('/payments/vendor/:vendorId', authorize('vendor_payment', 'view'), c.payment.vendorSummary);
router.post('/payments', authorize('vendor_payment', 'create'), c.payment.create);
router.get('/payments/:id', authorize('vendor_payment', 'view'), c.payment.get);
router.patch('/payments/:id/approval', authorizeAny(['vendor_pay_a1', 'vendor_pay_a2', 'vendor_pay_a3'], 'approve'), c.payment.approval);   // approval 1 / 2 / 3; the service checks the right of that level
router.patch('/payments/:id/cancel', authorize('vendor_payment', 'edit'), c.payment.cancel);

module.exports = router;