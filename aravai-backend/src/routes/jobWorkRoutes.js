const router = require('express').Router();
const svc = require('../services/jobWorkService');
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
module.exports = router;
