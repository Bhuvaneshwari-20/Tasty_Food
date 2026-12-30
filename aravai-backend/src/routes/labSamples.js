const router = require('express').Router();
const c = require('../controllers/labSampleController');
const { authenticate, authorizeAny } = require('../middleware/auth');
const approvals = require('../controllers/labApprovalController');
// Coarse gate: any lab right. The exact right of the test's module (raw material / post-batch / after blending) is checked in the service.
const LAB = ['lab_test', 'lab_raw', 'lab_post_batch_moisture', 'lab_post_sensory', 'lab_post_sensory_moisture', 'lab_after_blend'];
const authorize = (_m, action) => authorizeAny(LAB, action);
router.use(authenticate);
router.get('/', authorize('lab_test', 'view'), c.list);
router.post('/', authorize('lab_test', 'create'), c.create);
router.get('/sieve-defaults', authorize('lab_test', 'view'), c.sieveDefaults);   // must stay above '/:id' routes
router.get('/moisture-batches', authorize('lab_test', 'view'), c.moistureBatches);               // Moisture Test page, one row per batch
router.get('/moisture-batches/:batchId', authorize('lab_test', 'view'), c.moistureBatch);            // one batch with the saved readings
router.post('/moisture-batches/:batchId/collect', authorize('lab_test', 'create'), c.collectBatch);   // samples of all the materials together
router.get('/sources', authorize('lab_test', 'view'), c.sources);
router.post('/:id/add', authorize('lab_test', 'create'), c.addPowder);   // more powder for an after-blending sample
router.post('/:id/moisture', authorize('lab_test', 'create'), c.moisture);
router.post('/:id/tests/:type', authorize('lab_test', 'create'), c.measure);

router.get('/:id/required', authorize('lab_test', 'view'), c.required);
router.get('/:id/tests', authorize('lab_test', 'view'), c.tests);
router.post('/tests/:id/approve', approvals.approve);   // right: Approve of the test's module
router.post('/tests/:id/reject', approvals.reject);     // right: Reject of the test's module (reason required)

module.exports = router;