const router = require('express').Router();
const c = require('../controllers/termsController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/', authorize('terms', 'view'), c.list);
router.post('/', authorize('terms', 'create'), c.create);
router.put('/:id', authorize('terms', 'edit'), c.update);
router.delete('/:id', authorize('terms', 'delete'), c.remove);
module.exports = router;