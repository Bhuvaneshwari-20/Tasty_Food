// /api/v1/lab-approvals - one approval queue for every lab test stage. Rights per test module (User & Access > Lab Tests & Approvals):
// Submit = Create, Approve = Approve, Reject = Reject. Checked in services/labApprovalService.js for every request.
const router = require('express').Router();
const c = require('../controllers/labApprovalController');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/', c.queue);
router.get('/rights', c.rights);
router.get('/:id', c.detail);
router.post('/:id/submit', c.submit);
router.post('/:id/approve', c.approve);
router.post('/:id/reject', c.reject);
module.exports = router;
