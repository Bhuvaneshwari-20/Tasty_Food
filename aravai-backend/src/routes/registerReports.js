const router = require('express').Router();
const c = require('../controllers/registerReportController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
const RIGHTS = { batching: 'batching', prebatch: 'prebatch', sales: 'sales_invoice', stall: 'stall', purchase: 'purchase_order' };
Object.entries(RIGHTS).forEach(([type, mod]) => router.get(`/${type}`, authorize(mod, 'view'), c.get(type)));
module.exports = router;
