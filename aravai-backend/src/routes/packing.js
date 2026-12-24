const router = require('express').Router();
const c = require('../controllers/packingController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/lookups', authorize('packing', 'view'), c.lookups);
router.get('/queue', authorize('packing', 'view'), c.queue);                      // must stay above '/:id'
router.post('/batches/:id/close', authorize('packing', 'create'), c.closeBatch);
router.post('/batches/:id/remaining', authorize('packing', 'create'), c.setAside);   // keep kg as remaining masala before packing
router.post('/batches/:id/remaining/:looseId/put-back', authorize('packing', 'create'), c.putBack);   // undo a wrong entry
router.get('/', authorize('packing', 'view'), c.list);
router.get('/pack-sizes', authorize('machine', 'view'), c.packSizes);   // must stay above '/:id'
router.get('/:id', authorize('packing', 'view'), c.get);
router.post('/', authorize('packing', 'create'), c.create);
module.exports = router;