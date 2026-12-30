// /api/v1/stalls  -  stock issued to a stall, stall sales, stall return, close / cancel, summary report
// The existing rights are view / create / edit / delete / approve per module, so each stall action is its own permission module:
//   stall         view, create (new stall), edit (edit header), delete (cancel stall)
//   stall_issue   create = issue finished goods to a stall        stall_sales  create = record stall sales
//   stall_return  create = return unsold packets                  stall_close  create = close a stall
//   stall_report  view   = stall summary report
const router = require('express').Router();
const c = require('../controllers/stallController');
const { authenticate, authorize, authorizeAny } = require('../middleware/auth');

router.use(authenticate);
// report first: '/reports/summary' must not be read as '/:id'
router.get('/reports/summary', authorize('stall_report', 'view'), c.summary);

// stall return list: before '/:id' so 'returns' is not read as an id
router.get('/returns/list', authorize('stall', 'view'), c.listReturns);

// money received from stalls + approval 1 / 2 / 3 (the service checks the right of that level); before '/:id' as well
const PAY_APPROVE = ['stall_pay_a1', 'stall_pay_a2', 'stall_pay_a3'];
router.get('/payments/list', authorizeAny(['stall', ...PAY_APPROVE], 'view'), c.listPayments);
router.patch('/payments/:id/approval', authorizeAny(PAY_APPROVE, 'approve'), c.decidePayment);

router.get('/', authorize('stall', 'view'), c.list);
router.post('/', authorize('stall', 'create'), c.create);
router.get('/:id', authorize('stall', 'view'), c.get);
router.put('/:id', authorize('stall', 'edit'), c.update);

router.post('/:id/issue', authorize('stall_issue', 'create'), c.issue);
router.put('/:id/issues/:issueId', authorize('stall', 'edit'), c.editIssue);              // correct the packets of one issue
router.put('/:id/sales/:entryId/discount', authorize('stall', 'edit'), c.setDiscount);   // give / change the discount of one sales entry
router.post('/:id/sales', authorize('stall_sales', 'create'), c.sales);
router.post('/:id/payments', authorize('stall_sales', 'create'), c.addPayment);   // money received (uses the stall_sales right)
router.post('/:id/return', authorize('stall_return', 'create'), c.returnStock);
router.post('/:id/close', authorize('stall_close', 'create'), c.close);
router.post('/:id/cancel', authorize('stall', 'delete'), c.cancel);

module.exports = router;