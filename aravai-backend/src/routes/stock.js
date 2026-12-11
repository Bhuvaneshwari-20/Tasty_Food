const router = require('express').Router();
const c = require('../controllers/stockController');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/low-stock', authorize('stock', 'view'), c.lowStock);
router.get('/card/:materialId', authorize('stock', 'view'), c.card);
router.get('/purchase-history', authorize('stock', 'view'), c.purchaseHistory); // date-wise purchases: ?material_id&vendor_id&from_date&to_date&page&limit
router.post('/receipts', authorize('stock', 'create'), c.receipt);
router.get('/receipts/latest/:materialId', authorize('stock', 'view'), c.latestReceipt); // latest receipt of a material (to edit it)
router.put('/receipts/:id', authorize('stock', 'edit'), c.updateReceipt);
router.post('/issues', authorize('stock', 'create'), c.issue);
router.post('/adjustments', authorize('stock', 'edit'), c.adjustment);
module.exports = router;