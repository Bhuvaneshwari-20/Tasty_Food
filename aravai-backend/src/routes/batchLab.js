// /api/v1/batch-lab - post-batching lab sample + status. Results: PUT /lab-tests/:id/results. Approval: POST /prebatch/tests/:id/approve (qc right).
const router = require('express').Router();
const c = require('../controllers/batchLabController');
const { authenticate, authorizeAny } = require('../middleware/auth');

router.use(authenticate);
router.get('/batch/:batchId', authorizeAny(['lab_test', 'batching', 'qc', 'lab_post_batch_moisture'], 'view'), c.status);
router.post('/details/:detailId/sample', authorizeAny(['lab_test', 'batching', 'lab_post_batch_moisture'], 'create'), c.sample);
module.exports = router;