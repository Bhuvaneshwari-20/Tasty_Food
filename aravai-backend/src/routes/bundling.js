const router = require('express').Router();
const c = require('../controllers/bundlingController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/lookups', authorize('bundling', 'view'), c.lookups);                 // must stay above '/:id'
router.get('/bundle-sizes', authorize('bundling', 'view'), c.bundleSizes);        // must stay above '/:id'
router.put('/bundle-sizes/:rateId', authorize('bundling', 'create'), c.setBundleSize);
router.get('/', authorize('bundling', 'view'), c.list);
router.get('/batches', authorize('bundling', 'view'), c.batches);   // must stay above '/:id'
router.post('/bundle-sizes/new', authorize('bundling', 'create'), c.addBundleSizes);
router.get('/:id', authorize('bundling', 'view'), c.get);
router.get('/:id/bags', authorize('bundling', 'view'), c.bags);
router.post('/', authorize('bundling', 'create'), c.create);
module.exports = router;

// register next to the packing routes:  app.use('/api/bundling', require('./routes/bundling'));
