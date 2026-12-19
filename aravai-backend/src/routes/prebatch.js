// /api/v1/prebatch  -  pre-batching lab testing. Permission modules: prebatch (plan), lab_test (results, existing /lab-tests routes), qc ('approve' = lab approver)
const router = require('express').Router();
const c = require('../controllers/prebatchController');
const { authenticate, authorize ,authorizeAny  } = require('../middleware/auth');
const approvals = require('../controllers/labApprovalController');   // Approve / Reject: right of the test's own module (Cooking or Moisture), checked in the service

router.use(authenticate);
router.get('/lots', authorize('prebatch', 'view'), c.lots);
router.post('/allocations/:allocId/sample', authorizeAny(['prebatch', 'lab_test', 'lab_pre_cooking', 'lab_pre_moisture'], 'create'), c.sample);
router.get('/:id/samples', authorizeAny(['prebatch', 'lab_pre_cooking', 'lab_pre_moisture'], 'view'), c.samples);
router.put('/items/:itemId/allocations', authorize('prebatch', 'edit'), c.reallocate);
router.post('/tests/:id/approve', approvals.approve);   // old URL kept for older app builds
router.post('/tests/:id/reject', approvals.reject);
router.get('/', authorizeAny(['prebatch', 'lab_pre_cooking', 'lab_pre_moisture'], 'view'), c.list);
router.post('/', authorize('prebatch', 'create'), c.create);
router.get('/required-materials', authorize('prebatch', 'view'), c.requiredMaterials);
router.get('/:id', authorizeAny(['prebatch', 'lab_pre_cooking', 'lab_pre_moisture'], 'view'), c.get);
router.post('/:id/cancel', authorize('prebatch', 'edit'), c.cancel);
module.exports = router;