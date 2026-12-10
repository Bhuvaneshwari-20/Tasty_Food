const svc = require('../services/accountService');
const wrap = require('../utils/asyncWrap');

exports.list = wrap((req) => svc.list(req.user));
exports.summary = wrap((req) => svc.summary(req.user));
exports.roles = wrap((req) => svc.roles(req.user));
exports.getOne = wrap((req) => svc.getOne(req.user, req.params.id));
exports.remove = wrap((req) => svc.remove(req.user, req.params.id, req.ip));
exports.create = wrap((req) => svc.create(req.user, req.body, req.ip), 201);
exports.update = wrap((req) => svc.update(req.user, req.params.id, req.body, req.ip));
exports.setActive = wrap((req) => svc.setActive(req.user, req.params.id, req.body.is_active, req.ip));
exports.setPermission = wrap((req) => svc.setPermission(req.user, req.params.id, req.body, req.ip));
exports.approvals = wrap((req) => svc.approvals(req.user));
exports.catalog = wrap((req) => svc.catalog(req.user));
exports.createRole = wrap((req) => svc.createRole(req.user, req.body, req.ip), 201);
exports.updateRole = wrap((req) => svc.updateRole(req.user, req.params.id, req.body, req.ip));
exports.deleteRole = wrap((req) => svc.deleteRole(req.user, req.params.id, req.ip));