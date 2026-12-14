const router = require('express').Router();
const c = require('../controllers/accountController');
const { authenticate } = require('../middleware/auth');
const allowRoles = require('../middleware/allowRoles');
const { SUPER, ADMIN } = require('../utils/roles');

// Super Admin: only creates / manages Admin accounts (list, create, edit, activate / deactivate).
// Admin: manages all staff - accounts, roles, rights and approvals.   Nobody else.
router.use(authenticate, allowRoles(SUPER, ADMIN));
const adminOnly = allowRoles(ADMIN);   // roles / rights / approvals are Admin work; accountService checks it again
router.get('/', c.list);
router.get('/summary', c.summary);
router.get('/roles', c.roles);
router.get('/approvals', adminOnly, c.approvals);
router.get('/catalog', adminOnly, c.catalog);
router.post('/roles', adminOnly, c.createRole);
router.put('/roles/:id', adminOnly, c.updateRole);
router.delete('/roles/:id', adminOnly, c.deleteRole);
router.post('/', c.create);
router.get('/:id', c.getOne);          // must stay after /summary /roles /approvals /catalog
router.delete('/:id', c.remove);
router.put('/:id', c.update);
router.patch('/:id/active', c.setActive);
router.patch('/:id/permission', adminOnly, c.setPermission);
module.exports = router;