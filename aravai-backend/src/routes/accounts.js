const router = require('express').Router();
const c = require('../controllers/accountController');
const { authenticate } = require('../middleware/auth');
const allowRoles = require('../middleware/allowRoles');
const { SUPER, ADMIN } = require('../utils/roles');

// Super Admin manages everyone. Admin manages staff. Nobody else.
router.use(authenticate, allowRoles(SUPER, ADMIN));
router.get('/', c.list);
router.get('/summary', c.summary);
router.get('/roles', c.roles);
router.get('/approvals', c.approvals);
router.get('/catalog', c.catalog);
router.post('/roles', c.createRole);
router.put('/roles/:id', c.updateRole);
router.delete('/roles/:id', c.deleteRole);
router.post('/', c.create);
router.get('/:id', c.getOne);          // must stay after /summary /roles /approvals /catalog
router.delete('/:id', c.remove);
router.put('/:id', c.update);
router.patch('/:id/active', c.setActive);
router.patch('/:id/permission', c.setPermission);
module.exports = router;