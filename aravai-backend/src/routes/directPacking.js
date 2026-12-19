// /api/v1/direct-packing  (User & Access > Production > Direct Packing)
//   View = history + eligible lots, Add = pack, Edit = choose which materials may be packed directly
const router = require('express').Router();
const c = require('../controllers/directPackController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/config', authorize('direct_packing', 'view'), c.config);
router.put('/config/:materialId', authorize('direct_packing', 'edit'), c.setConfig);
router.get('/eligible/:materialId', authorize('direct_packing', 'view'), c.eligible);
router.get('/', authorize('direct_packing', 'view'), c.list);
router.get('/:id', authorize('direct_packing', 'view'), c.get);
router.post('/', authorize('direct_packing', 'create'), c.create);
module.exports = router;
