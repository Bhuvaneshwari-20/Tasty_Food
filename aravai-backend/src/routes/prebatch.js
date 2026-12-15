// /api/v1/prebatch  -  pre-batching lab testing. Permission modules: prebatch (plan), lab_test (results, existing /lab-tests routes), qc ('approve' = lab approver)
const router = require('express').Router();
const c = require('../controllers/prebatchController');
const { authenticate, authorize ,authorizeAny  } = require('../middleware/auth');

router.use(authenticate);
router.get('/lots', authorize('prebatch', 'view'), c.lots);
router.post('/allocations/:allocId/sample', authorizeAny(['prebatch', 'lab_test'], 'create'), c.sample);
router.get('/:id/samples', authorize('prebatch', 'view'), c.samples);
router.put('/items/:itemId/allocations', authorize('prebatch', 'edit'), c.reallocate);
router.post('/tests/:testId/approve', authorize('qc', 'approve'), c.approve);
router.post('/tests/:testId/reject', authorize('qc', 'approve'), c.reject);
router.post('/lots/:lotId/invalidate', authorize('qc', 'approve'), c.invalidate);
router.get('/', authorize('prebatch', 'view'), c.list);
router.post('/', authorize('prebatch', 'create'), c.create);
router.get('/required-materials', authorize('prebatch', 'view'), c.requiredMaterials);
router.get('/:id', authorize('prebatch', 'view'), c.get);
router.post('/:id/cancel', authorize('prebatch', 'edit'), c.cancel);
module.exports = router;