const router = require('express').Router();
const c = require('../controllers/labSampleController');
const { authenticate, authorize } = require('../middleware/auth');
router.use(authenticate);
router.get('/', authorize('lab_test', 'view'), c.list);
router.post('/', authorize('lab_test', 'create'), c.create);
router.post('/:id/moisture', authorize('lab_test', 'create'), c.moisture);
router.get('/sieve-defaults', authorize('lab_test', 'view'), c.sieveDefaults);   // must stay above '/:id' routes
router.post('/:id/tests/:type', authorize('lab_test', 'create'), c.measure);
router.post('/tests/:id/approve', authorize('lab_test', 'create'), c.approve);
router.post('/tests/:id/reject', authorize('lab_test', 'create'), c.reject);
module.exports = router;