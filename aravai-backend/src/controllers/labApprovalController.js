const svc = require('../services/labApprovalService');
const wrap = require('../utils/asyncWrap');

// the permission of each test is checked inside the service (per test module), the route only needs a login
exports.queue = wrap((req) => svc.queue(req.user, req.query));
exports.rights = wrap((req) => svc.myRights(req.user));
exports.detail = wrap((req) => svc.detail(req.user, req.params.id));
exports.submit = wrap((req) => svc.submit(req.user, req.params.id, req.ip));
exports.approve = wrap((req) => svc.approve(req.user, req.params.id, req.body || {}, req.ip));
exports.reject = wrap((req) => svc.reject(req.user, req.params.id, req.body || {}, req.ip));
