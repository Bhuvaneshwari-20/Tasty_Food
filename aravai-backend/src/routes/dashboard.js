const router = require('express').Router();
const c = require('../controllers/dashboardController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/today', authorize('batching', 'view'), c.today);
router.get('/today/:type', authorize('batching', 'view'), c.todayList);

router.get('/main', authorize('profit_report', 'view'), c.main);
module.exports = router;