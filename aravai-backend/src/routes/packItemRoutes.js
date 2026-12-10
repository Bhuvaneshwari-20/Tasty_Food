const router = require('express').Router();
const c = require('../controllers/packItemController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/', authorize('pack_material', 'view'), c.list);
router.post('/', authorize('pack_material', 'create'), c.create);
router.post('/receive', authorize('pack_material', 'create'), c.receive);
router.get('/:id/history', authorize('pack_material', 'view'), c.history);
module.exports = router;