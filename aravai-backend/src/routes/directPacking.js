// /api/v1/direct-packing  (User & Access > Production > Direct Packing)
//   View = history + eligible lots, Add = pack
const router = require('express').Router();
const c = require('../controllers/directPackController');
const { authenticate, authorize } = require('../middleware/auth');
const AppError = require('../utils/AppError');

router.use(authenticate);
router.get('/config', authorize('direct_packing', 'view'), c.config);
router.get('/eligible/:materialId', authorize('direct_packing', 'view'), c.eligible);
router.get('/', authorize('direct_packing', 'view'), c.list);
router.get('/:id', authorize('direct_packing', 'view'), c.get);
// router.post('/', authorize('direct_packing', 'create'), c.create);
router.post('/', (req, res) => res.status(410).json({ success: false, message: 'Direct Packing is removed. Use Batching, then New Packing' }));
module.exports = router;