const router = require('express').Router();
const c = require('../controllers/labSampleController');
const { authenticate, authorize } = require('../middleware/auth');
router.use(authenticate);
router.get('/', authorize('lab_test', 'view'), c.list);
router.post('/', authorize('lab_test', 'create'), c.create);
router.get('/sieve-defaults', authorize('lab_test', 'view'), c.sieveDefaults);   // must stay above '/:id' routes
router.get('/sources', authorize('lab_test', 'view'), c.sources);
router.post('/:id/moisture', authorize('lab_test', 'create'), c.moisture);
router.post('/:id/tests/:type', authorize('lab_test', 'create'), c.measure);

router.get('/:id/required', authorize('lab_test', 'view'), c.required);
router.get('/:id/tests', authorize('lab_test', 'view'), c.tests);
router.post('/tests/:id/approve', authorize('qc', 'approve'), c.approve);   // only QC approvers
router.post('/tests/:id/reject', authorize('qc', 'approve'), c.reject);

module.exports = router;