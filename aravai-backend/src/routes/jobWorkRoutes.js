const router = require('express').Router();
const svc = require('../services/jobWorkService');
const proc = require('../services/jobWorkProcessService');
const wrap = require('../utils/asyncWrap');
const { authenticate, authorize } = require('../middleware/auth');

// Packing & Job Work: seal printing -> send to vendor -> receive goods (permission module: job_work)
router.use(authenticate);
router.get('/lookups', authorize('job_work', 'view'), wrap(() => svc.lookups()));
router.get('/seals', authorize('job_work', 'view'), wrap(() => svc.sealList()));
router.post('/seals', authorize('job_work', 'create'), wrap((req) => svc.sealCreate(req.body, req.user.id, req.ip), 201));
router.get('/issues', authorize('job_work', 'view'), wrap(() => svc.issueList()));
router.post('/issues', authorize('job_work', 'create'), wrap((req) => svc.issueCreate(req.body, req.user.id, req.ip), 201));
router.get('/receipts', authorize('job_work', 'view'), wrap(() => svc.receiptList()));
router.post('/receipts', authorize('job_work', 'create'), wrap((req) => svc.receiptCreate(req.body, req.user.id, req.ip), 201));
router.get('/tracking', authorize('job_work', 'view'), wrap(() => svc.tracking()));
router.get('/payments', authorize('job_work', 'view'), wrap(() => svc.paymentList()));
router.post('/payments', authorize('job_work', 'create'), wrap((req) => svc.paymentCreate(req.body, req.user.id, req.ip), 201));

// Semiya: covers -> send to vendor -> receive filled packets -> Finished Goods (separate from Asafoetida)
router.get('/semiya/lookups', authorize('job_work', 'view'), wrap(() => proc.semiyaLookups()));
router.get('/semiya/covers', authorize('job_work', 'view'), wrap(() => proc.coverList()));
router.post('/semiya/covers/inward', authorize('job_work', 'create'), wrap((req) => proc.coverInward(req.body, req.user.id, req.ip), 201));
router.get('/semiya/issues', authorize('job_work', 'view'), wrap(() => proc.issueList()));
router.post('/semiya/issues', authorize('job_work', 'create'), wrap((req) => proc.issueCreate(req.body, req.user.id, req.ip), 201));
router.get('/semiya/receipts', authorize('job_work', 'view'), wrap(() => proc.receiptList()));
router.post('/semiya/receipts', authorize('job_work', 'create'), wrap((req) => proc.receiptCreate(req.body, req.user.id, req.ip), 201));
router.get('/semiya/balances', authorize('job_work', 'view'), wrap(() => proc.balances()));
router.get('/semiya/finished-goods', authorize('job_work', 'view'), wrap(() => proc.semiyaFinishedGoods()));

router.get('/semiya/link-lookups', authorize('job_work', 'view'), wrap(() => proc.semiyaLinkLookups()));
router.post('/semiya/materials', authorize('job_work', 'create'), wrap((req) => proc.semiyaLinkSave(req.body, req.user.id, req.ip), 201));

// Asafoetida: stock comes from Purchase (GRN) -> our label -> Finished Goods
router.get('/asafoetida/lookups', authorize('job_work', 'view'), wrap(() => proc.asaLookups()));
router.post('/asafoetida/materials', authorize('job_work', 'create'), wrap((req) => proc.asaLinkSave(req.body, req.user.id, req.ip), 201));
router.get('/asafoetida/receipts', authorize('job_work', 'view'), wrap(() => proc.asaReceiptList()));
router.post('/asafoetida/receipts/:id/labels', authorize('job_work', 'create'), wrap((req) => proc.asaLabelCreate(req.params.id, req.body, req.user.id, req.ip), 201));
router.get('/asafoetida/finished-goods', authorize('job_work', 'view'), wrap(() => proc.asaFinishedGoods()));
module.exports = router;